import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { settingCollections, serializeSettingCard } from "@/lib/manager-setting-store";
import { filingCollections, type PostPolishDocument } from "@/lib/manager-post-polish-store";
import { hasReceivedDetails, settingItems, settingPostingItems, updateReceiptPosting, SETTING_HANDOFF_CALCULATION_VERSION, type PolishCardLink, type SettingPostingUpdate } from "@/lib/manager-setting";
import { postedTotals, repostableSettingItems } from "@/lib/manager-polish-handoff";
import { nextJobCardNumbers } from "@/lib/jobCardSequence";

type Selection = { id: string; revision: number; itemIds: string[] };
class PostError extends Error {}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    const selections: Selection[] = body?.selections;
    if (!ObjectId.isValid(id) || !ObjectId.isValid(body?.workerId ?? "") || !Array.isArray(selections)
      || !selections.length || selections.length > 100
      || selections.some(selection => !selection || !ObjectId.isValid(selection.id ?? "") || !Number.isSafeInteger(selection.revision)
        || !Array.isArray(selection.itemIds) || !selection.itemIds.length || selection.itemIds.length > 100
        || selection.itemIds.some(item => typeof item !== "string") || new Set(selection.itemIds).size !== selection.itemIds.length)
      || new Set(selections.map(selection => selection.id)).size !== selections.length) {
      return NextResponse.json({ error: "Choose a polish worker and received items to post." }, { status: 400 });
    }
    const [store, polish] = await Promise.all([settingCollections(), filingCollections()]);
    const { client, workers, entries } = store;
    const actor = auth.user._id!.toHexString();
    const result = await client.withSession(session => session.withTransaction(async () => {
      // Both worker writes serialize posting with worker deletion, in one round trip.
      const active = await workers.bulkWrite([
        { updateOne: { filter: { _id: new ObjectId(id), stage: "setting", deletedAt: { $exists: false } }, update: { $inc: { settingWriteVersion: 1 } } } },
        { updateOne: { filter: { _id: new ObjectId(body.workerId), stage: "polish", deletedAt: { $exists: false } }, update: { $inc: { filingWriteVersion: 1 } } } },
      ], { session });
      if (active.matchedCount !== 2) throw new PostError("Choose active Setting and polish workers.");
      const cards = await entries.find({ _id: { $in: selections.map(selection => new ObjectId(selection.id)) },
        workerId: new ObjectId(id), deletedAt: { $exists: false } }, { session }).toArray();
      const byId = new Map(cards.map(card => [card._id.toHexString(), card]));
      const postingStatus = await repostableSettingItems(cards, polish.db, session);
      const groups = new Map<number, { card: typeof cards[number]; items: ReturnType<typeof settingPostingItems> }[]>();
      for (const selection of selections) {
        const card = byId.get(selection.id);
        if (!card || card.revision !== selection.revision) throw new PostError("A selected card changed. Reload before posting.");
        card.items = settingItems(card);
        const selectedIds = new Set(selection.itemIds);
        const items = settingPostingItems(card).filter(item => selectedIds.has(item.itemId!));
        if (items.length !== selection.itemIds.length || items.some(item => (item.sentToAfterSettingPolish && !postingStatus.get(selection.id)?.has(item.itemId!)) || !hasReceivedDetails(item))) {
          throw new PostError("Select received items without an active polish card.");
        }
        const group = groups.get(card.karats[0]) ?? [];
        group.push({ card, items });
        groups.set(card.karats[0], group);
      }
      const links: PolishCardLink[] = [];
      const linksByCard = new Map<string, PolishCardLink>();
      const now = new Date();
      const numbers = await nextJobCardNumbers(polish.db, "post-polish", groups.size, session);
      const newCards: (PostPolishDocument & { _id: ObjectId })[] = [];
      for (const [karat, group] of groups) {
        const numbering = numbers[links.length];
        const _id = new ObjectId();
        const link = { id: _id.toHexString(), workerId: body.workerId as string, code: numbering.jobCardCode };
        const sources = group.map(({ card, items }) => ({
          sourceId: card._id.toHexString(), workerId: id, code: card.jobCardCode, itemIds: items.map(item => item.itemId!),
          receiptLabels: items.map(receipt => {
            const parentIndex = card.items!.findIndex(item => item.itemId === receipt.itemId || item.receipts?.some(row => row.receiptId === receipt.itemId));
            const parent = card.items![parentIndex];
            const receiptIndex = parent.itemId === receipt.itemId ? 0 : (parent.receipts?.findIndex(row => row.receiptId === receipt.itemId) ?? -1) + 1;
            return `Item ${parentIndex + 1} · SKU ${receiptIndex + 1}`;
          }),
        }));
        newCards.push({
          _id, ...numbering, workerId: new ObjectId(body.workerId), karats: [karat],
          settingHandoff: { ...sources[0], sourceId: `batch-${_id.toHexString()}`, sources,
            ...postedTotals(group.flatMap(row => row.items)), calculationVersion: SETTING_HANDOFF_CALCULATION_VERSION },
          values: [], date: now.toISOString().slice(0, 10), revision: 1,
          createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
        });
        for (const { card, items: selected } of group) {
          linksByCard.set(card._id.toHexString(), link);
          const selectedIds = new Set(selected.map(item => item.itemId));
          card.items = updateReceiptPosting(card.items!, [...selectedIds] as string[], link, { at: now.toISOString(), by: actor });
          for (const itemId of selectedIds) postingStatus.get(card._id.toHexString())?.delete(itemId!);
          card.polishLinks = [...(card.polishLinks ?? []), link];
          card.revision += 1;
          card.updatedAt = now;
        }
        links.push(link);
      }
      await polish.entries.insertMany(newCards, { session });
      const updated = await entries.bulkWrite(cards.map(card => ({ updateOne: {
        filter: { _id: card._id, revision: card.revision - 1, deletedAt: { $exists: false } },
        update: { $set: { items: card.items, polishLinks: card.polishLinks, updatedAt: now, updatedBy: actor }, $inc: { revision: 1 } },
      } })), { session });
      if (updated.matchedCount !== cards.length) throw new PostError("A selected card changed. Reload before posting.");
      if (body.compact === true) {
        const selectionById = new Map(selections.map(selection => [selection.id, selection]));
        const updates: SettingPostingUpdate[] = cards.map(card => ({
          id: card._id.toHexString(), revision: card.revision, updatedAt: now.toISOString(),
          link: linksByCard.get(card._id.toHexString())!, itemIds: selectionById.get(card._id.toHexString())!.itemIds,
          repostableItemIds: [...(postingStatus.get(card._id.toHexString()) ?? [])],
        }));
        return { updates, links };
      }
      return { entries: cards.map(card => ({ ...serializeSettingCard(card), repostableItemIds: [...(postingStatus.get(card._id.toHexString()) ?? [])] })), links };
    }, { timeoutMS: 10000 }));
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PostError ? error.message : "Unable to post the selected items." },
      { status: error instanceof PostError ? 409 : 503 });
  }
}
