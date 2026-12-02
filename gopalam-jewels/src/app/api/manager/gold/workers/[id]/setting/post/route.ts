import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { settingCollections } from "@/lib/manager-setting-store";
import { filingCollections } from "@/lib/manager-post-polish-store";
import { hasReceivedDetails, settingItems, type PolishCardLink } from "@/lib/manager-setting";
import { postedTotals, settingCardsWithPostingStatus } from "@/lib/manager-polish-handoff";
import { nextJobCardNumber } from "@/lib/jobCardSequence";

type Selection = { id: string; revision: number; itemIds: string[] };
class PostError extends Error {}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const { id } = await params;
    const body = await request.json();
    const selections: Selection[] = body.selections;
    if (!ObjectId.isValid(id) || !ObjectId.isValid(body.workerId ?? "") || !Array.isArray(selections)
      || !selections.length || selections.length > 100
      || selections.some(selection => !ObjectId.isValid(selection.id ?? "") || !Number.isSafeInteger(selection.revision)
        || !Array.isArray(selection.itemIds) || !selection.itemIds.length || selection.itemIds.length > 100
        || selection.itemIds.some(item => typeof item !== "string"))
      || new Set(selections.map(selection => selection.id)).size !== selections.length) {
      return NextResponse.json({ error: "Choose a polish worker and received items to post." }, { status: 400 });
    }
    const { client, workers, entries } = await settingCollections();
    const polish = await filingCollections();
    const actor = auth.user._id!.toHexString();
    const result = await client.withSession(session => session.withTransaction(async () => {
      const active = await workers.updateOne({ _id: new ObjectId(id), stage: "setting", deletedAt: { $exists: false } },
        { $inc: { settingWriteVersion: 1 } }, { session });
      const target = await workers.updateOne({ _id: new ObjectId(body.workerId), stage: "polish", deletedAt: { $exists: false } },
        { $inc: { filingWriteVersion: 1 } }, { session });
      if (!active.matchedCount || !target.matchedCount) throw new PostError("Choose active Setting and polish workers.");
      const cards = await entries.find({ _id: { $in: selections.map(selection => new ObjectId(selection.id)) },
        workerId: new ObjectId(id), deletedAt: { $exists: false } }, { session }).toArray();
      const postingStatus = new Map((await settingCardsWithPostingStatus(cards, polish.db, session)).map(card => [card.id, new Set(card.repostableItemIds)]));
      const groups = new Map<number, { card: typeof cards[number]; items: ReturnType<typeof settingItems> }[]>();
      for (const selection of selections) {
        const card = cards.find(card => card._id.toHexString() === selection.id);
        if (!card || card.revision !== selection.revision) throw new PostError("A selected card changed. Reload before posting.");
        const items = settingItems(card).filter(item => selection.itemIds.includes(item.itemId!));
        if (items.length !== selection.itemIds.length || items.some(item => (item.sentToAfterSettingPolish && !postingStatus.get(selection.id)?.has(item.itemId!)) || !hasReceivedDetails(item))) {
          throw new PostError("Select received items without an active polish card.");
        }
        const group = groups.get(card.karats[0]) ?? [];
        group.push({ card, items });
        groups.set(card.karats[0], group);
      }
      const links: PolishCardLink[] = [];
      const now = new Date();
      for (const [karat, group] of groups) {
        const numbering = await nextJobCardNumber(polish.db, "post-polish", session);
        const _id = new ObjectId();
        const link = { id: _id.toHexString(), workerId: body.workerId as string, code: numbering.jobCardCode };
        const sources = group.map(({ card, items }) => ({
          sourceId: card._id.toHexString(), workerId: id, code: card.jobCardCode, itemIds: items.map(item => item.itemId!),
        }));
        await polish.entries.insertOne({
          _id, ...numbering, workerId: new ObjectId(body.workerId), karats: [karat],
          settingHandoff: { ...sources[0], sourceId: `batch-${_id.toHexString()}`, sources, ...postedTotals(group.flatMap(row => row.items)) },
          values: [], date: now.toISOString().slice(0, 10), revision: 1,
          createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
        }, { session });
        for (const { card, items: selected } of group) {
          const selectedIds = new Set(selected.map(item => item.itemId));
          card.items = settingItems(card).map(item => selectedIds.has(item.itemId) ? {
            ...item, sentToAfterSettingPolish: true, afterPolishWorkerId: body.workerId, postPolishCardId: link.id,
          } : item);
          card.polishLinks = [...(card.polishLinks ?? []), link];
          card.revision += 1;
          card.updatedAt = now;
          await entries.updateOne({ _id: card._id }, {
            $set: { items: card.items, polishLinks: card.polishLinks, updatedAt: now, updatedBy: actor },
            $inc: { revision: 1 },
          }, { session });
        }
        links.push(link);
      }
      return { entries: await settingCardsWithPostingStatus(cards, polish.db, session), links };
    }, { timeoutMS: 10000 }));
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof PostError ? error.message : "Unable to post the selected items." },
      { status: error instanceof PostError ? 409 : 503 });
  }
}
