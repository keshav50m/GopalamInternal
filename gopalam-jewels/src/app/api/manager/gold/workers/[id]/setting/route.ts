import { ObjectId, type UpdateFilter } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { nextJobCardNumber } from "@/lib/jobCardSequence";
import { settingCardsWithPostingStatus, PolishHandoffError, syncPolishHandoff } from "@/lib/manager-polish-handoff";
import { filingCollections as polishCollections } from "@/lib/manager-post-polish-store";
import { loadSettingPage, SettingPageError } from "@/lib/manager-setting-page";
import { commonPolishWorker, hasReceivedDetails, parseSettingCard, settingPostingItems, settingItems } from "@/lib/manager-setting";
import { settingCollections, type SettingDocument } from "@/lib/manager-setting-store";

type Context = { params: Promise<{ id: string }> };
export async function GET(request: NextRequest, { params }: Context) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const { id } = await params;
    const data = await loadSettingPage(id, auth.user._id!.toHexString(), request.nextUrl.searchParams);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof SettingPageError ? error.message : "Unable to load setting job cards." }, {
      status: error instanceof SettingPageError ? error.status : 503,
    });
  }
}
class SettingError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
async function mutate(request: NextRequest, { params }: Context, action: "create" | "edit" | "delete" | "restore" | "handoff") {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (action === "restore" && body?.operation === "handoff") action = "handoff";
    if (!ObjectId.isValid(id) || !body || typeof body !== "object") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    if (action !== "create" && (typeof body.id !== "string" || !ObjectId.isValid(body.id) || !Number.isSafeInteger(body.revision) || body.revision < 1)) return NextResponse.json({ error: "Invalid job card revision." }, { status: 400 });
    const selectWorker = action === "handoff" && body.itemIndex === undefined;
    if (action === "handoff" && (selectWorker
      ? body.destination !== null && (typeof body.destination !== "string" || !/^[a-f0-9]{24}$/.test(body.destination))
      : !Number.isInteger(body.itemIndex) || body.itemIndex < 0 || body.itemIndex >= 100 || typeof body.sent !== "boolean"
    )) return NextResponse.json({ error: "Invalid polish handoff." }, { status: 400 });
    const parsed = action === "create" || action === "edit" ? parseSettingCard(body) : null;
    if (parsed && "error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const [{ client, db, workers, entries }, polish] = await Promise.all([settingCollections(), polishCollections()]);
    if (parsed && "data" in parsed) {
      const imageIds = [...new Set(parsed.data.items.flatMap(item => item.imageId ? [item.imageId] : []))];
      if (imageIds.length && await db.collection<{ _id: string; workerId: string }>("managerSettingItemImages").countDocuments({ _id: { $in: imageIds }, workerId: id }) !== imageIds.length) return NextResponse.json({ error: "An item image is unavailable. Please upload it again." }, { status: 400 });
    }
    const workerId = new ObjectId(id);
    const actor = auth.user._id!.toHexString();
    const now = new Date();
    const record = await client.withSession(session => session.withTransaction(async () => {
      const worker = await workers.updateOne({ _id: workerId, stage: "setting", deletedAt: { $exists: false } }, { $inc: { settingWriteVersion: 1 } }, { session });
      if (!worker.matchedCount) throw new SettingError("Active setting worker not found.", 404);

      const data = parsed && "data" in parsed ? parsed.data : null;
      const selector = action === "create" ? null : {
        _id: new ObjectId(body.id), workerId, revision: body.revision, deletedAt: { $exists: action === "restore" },
      };
      const previous = selector ? await entries.findOne(selector, { session }) : null;
      if (selector && !previous) throw new SettingError("This job card changed elsewhere. Reload and try again.", 409);
      const previousItems = previous ? settingItems(previous) : [];
      if (data) {
        const previousById = new Map(settingPostingItems({ items: previousItems }).map(item => [item.itemId, item]));
        for (const item of settingPostingItems(data)) {
          const old = previousById.get(item.itemId);
          if (old?.postPolishCardId) {
            item.postPolishCardId = old.postPolishCardId;
            item.sentToAfterSettingPolish = old.sentToAfterSettingPolish;
            item.afterPolishWorkerId = old.afterPolishWorkerId;
          } else if (item.postPolishCardId) throw new SettingError("Invalid posted item link.", 400);
        }
      }
      if (data) {
        const receiptParents = new Map(previousItems.flatMap(item => (item.receipts ?? []).map(receipt => [receipt.receiptId, item.itemId] as const)));
        const oldReceipts = new Map(previousItems.flatMap(item => item.receipts ?? []).map(receipt => [receipt.receiptId, receipt]));
        const oldPosting = new Map(settingPostingItems({ items: previousItems }).map(item => [item.itemId, item]));
        for (const item of data.items) {
          if (oldReceipts.has(item.itemId!)) throw new SettingError("Keep each SKU under its original item.", 400);
          const oldItem = previousItems.find(row => row.itemId === item.itemId);
          if (hasReceivedDetails(item) || item.received.sku.count) Object.assign(item, {
            receiptCreatedAt: oldItem?.receiptCreatedAt ?? now.toISOString(),
            receiptCreatedBy: oldItem?.receiptCreatedBy ?? actor, receiptUpdatedAt: now.toISOString(), receiptUpdatedBy: actor,
          });
          if (oldItem?.postedAt) Object.assign(item, { postedAt: oldItem.postedAt, postedBy: oldItem.postedBy });
          const old = oldPosting.get(item.itemId);
          if (old?.postPolishCardId) Object.assign(item, { postPolishCardId: old.postPolishCardId, sentToAfterSettingPolish: old.sentToAfterSettingPolish, afterPolishWorkerId: old.afterPolishWorkerId });
          for (const receipt of item.receipts ?? []) {
            if (receiptParents.has(receipt.receiptId) && receiptParents.get(receipt.receiptId) !== item.itemId) throw new SettingError("Keep each SKU under its original item.", 400);
            const previousReceipt = oldReceipts.get(receipt.receiptId);
            const old = oldPosting.get(receipt.receiptId);
            if (!old?.postPolishCardId && (receipt.sentToAfterSettingPolish || receipt.postPolishCardId)) throw new SettingError("Save the SKU, then use Post to After setting polish.", 400);
            if (old?.postPolishCardId) Object.assign(receipt, { postPolishCardId: old.postPolishCardId, sentToAfterSettingPolish: old.sentToAfterSettingPolish, afterPolishWorkerId: old.afterPolishWorkerId });
            Object.assign(receipt, { ...(previousReceipt?.postedAt && { postedAt: previousReceipt.postedAt, postedBy: previousReceipt.postedBy }), createdAt: previousReceipt?.createdAt ?? now.toISOString(), createdBy: previousReceipt?.createdBy ?? actor, updatedAt: now.toISOString(), updatedBy: actor });
          }
        }
      }
      const previousDestinations = new Set(previousItems.flatMap(item => item.afterPolishWorkerId ? [item.afterPolishWorkerId] : []));
      if (previous?.afterPolishWorkerId) previousDestinations.add(previous.afterPolishWorkerId);

      const commonWorker = selectWorker ? body.destination ?? undefined
        : data ? data.afterPolishWorkerId : previous?.afterPolishWorkerId;
      let items = data?.items ?? previousItems;
      if (data || selectWorker) {
        if (commonWorker || selectWorker) items = items.map(item => ({
          ...item, given: item.given, received: item.received, sentToAfterSettingPolish: item.sentToAfterSettingPolish,
          ...(commonWorker && { afterPolishWorkerId: commonWorker }),
        }));
        if (items.some((item, index) => item.sentToAfterSettingPolish && !item.afterPolishWorkerId &&
            (selectWorker || !previousItems[index]?.sentToAfterSettingPolish || previousItems[index]?.afterPolishWorkerId))) {
          throw new SettingError("Choose an After setting polish worker for the checked items.", 400);
        }
      }
      if (action === "handoff" && !selectWorker) {
        const item = items[body.itemIndex];
        if (!item) throw new SettingError("Item not found on this job card.", 404);
        const destination = commonPolishWorker({ items, karats: previous?.karats ?? [], afterPolishWorkerId: commonWorker }) ?? item.afterPolishWorkerId;
        if (body.sent && !destination) throw new SettingError("Choose the polish worker for this job card first.", 400);
        items = items.map((row, index) => index === body.itemIndex
          ? { ...row, sentToAfterSettingPolish: body.sent, afterPolishWorkerId: destination } : row);
      }
      if (settingPostingItems({ items }).some(item => {
        const old = settingPostingItems({ items: previousItems }).find(previous => previous.itemId === item.itemId);
        return item.sentToAfterSettingPolish && !hasReceivedDetails(item) && (!old?.sentToAfterSettingPolish || hasReceivedDetails(old));
      })) {
        throw new SettingError("Received details are required for items sent to polish.", 400);
      }
      const destinations = new Set(items.flatMap(item => item.afterPolishWorkerId ? [item.afterPolishWorkerId] : []));
      if (commonWorker) destinations.add(commonWorker);
      const newDestinations = [...destinations].filter(id => !previousDestinations.has(id));
      if (action === "handoff" && !selectWorker && body.sent) {
        const destination = items[body.itemIndex].afterPolishWorkerId!;
        if (!newDestinations.includes(destination)) newDestinations.push(destination);
      }
      if (newDestinations.length && await workers.countDocuments({
        _id: { $in: newDestinations.map(id => new ObjectId(id)) }, stage: "polish", deletedAt: { $exists: false },
      }, { session }) !== newDestinations.length) throw new SettingError("Choose an active After setting polish worker.", 409);

      if (action === "create" && data) {
        const numbering = await nextJobCardNumber(db, "setting", session);
        const card = {
          ...numbering, _id: new ObjectId(), workerId, items, karats: data.karats,
          ...(commonWorker && { afterPolishWorkerId: commonWorker }),
          revision: 1, createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
        };
        const polishLinks = await syncPolishHandoff(polish, session, card, actor, now);
        await entries.insertOne({ ...card, polishLinks }, { session });
        return (await settingCardsWithPostingStatus([{ ...card, polishLinks }], db, session))[0];
      }
      if (!selector || !previous) throw new SettingError("Invalid job card.", 400);
      const card = {
        ...previous, items, karats: data?.karats ?? previous.karats, afterPolishWorkerId: commonWorker,
        deletedAt: action === "delete" ? now : undefined, revision: previous.revision + 1, updatedAt: now, updatedBy: actor,
      };
      const polishLinks = await syncPolishHandoff(polish, session, card, actor, now, { restoreSourceCard: action === "restore" });
      const update: UpdateFilter<SettingDocument> = {
        $set: { polishLinks, updatedAt: now, updatedBy: actor,
          ...(data && { karats: card.karats }),
          ...((data || selectWorker) && commonWorker ? { afterPolishWorkerId: commonWorker } : {}),
          ...(data || selectWorker || (action === "handoff" && !previous.items) ? { items } : {}),
        },
        $inc: { revision: 1 },
      };
      if (action === "handoff" && !selectWorker && previous.items) {
        update.$set![`items.${body.itemIndex}.sentToAfterSettingPolish`] = body.sent;
        const destination = items[body.itemIndex].afterPolishWorkerId;
        if (destination) update.$set![`items.${body.itemIndex}.afterPolishWorkerId`] = destination;
      }
      if (action === "delete") Object.assign(update.$set!, { deletedAt: now, deletedBy: actor });
      if (action === "restore") update.$unset = { deletedAt: "", deletedBy: "" };
      if ((data || selectWorker) && !commonWorker) update.$unset = { afterPolishWorkerId: "" };
      await entries.updateOne(selector, update, { session });
      if (action === "handoff" && !selectWorker) {
        return { revision: card.revision, updatedAt: now.toISOString(), polishLinks, destination: items[body.itemIndex].afterPolishWorkerId };
      }
      return (await settingCardsWithPostingStatus([{ ...card, polishLinks }], db, session))[0];
    }, { timeoutMS: 10000 }));
    return NextResponse.json(record, { status: action === "create" ? 201 : 200 });
  } catch (error) {
    if (error instanceof PolishHandoffError) return NextResponse.json({ error: error.message }, { status: 409 });
    return NextResponse.json({ error: error instanceof SettingError ? error.message : "Unable to update the setting job card." }, { status: error instanceof SettingError ? error.status : 503 });
  }
}
export const POST = (request: NextRequest, context: Context) => mutate(request, context, "create");
export const PUT = (request: NextRequest, context: Context) => mutate(request, context, "edit");
export const DELETE = (request: NextRequest, context: Context) => mutate(request, context, "delete");
export const PATCH = (request: NextRequest, context: Context) => mutate(request, context, "restore");
