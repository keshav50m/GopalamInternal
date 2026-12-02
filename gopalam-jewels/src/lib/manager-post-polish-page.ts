import { ObjectId } from "mongodb";
import { cardPage, cardPageQuery } from "@/lib/manager-card-page";
import { linkLegacyHandoffs, refreshPolishHandoffTotals } from "@/lib/manager-polish-handoff";
import { filingCollections, serializePolishEntry } from "@/lib/manager-post-polish-store";
import type { FilingWorkerData } from "@/lib/manager-filing";

export class PolishPageError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

/** Used directly by the authenticated server page and by pagination; no internal HTTP request. */
export async function loadPostPolishPage(id: string, actor: string, request: Request): Promise<FilingWorkerData> {
  if (!ObjectId.isValid(id)) throw new PolishPageError("Invalid worker.", 400);
  const page = cardPageQuery(request);
  if (page.invalid) throw new PolishPageError("Invalid card cursor.", 400);
  const store = await filingCollections();
  const workerId = new ObjectId(id);
  const requested = new URL(request.url).searchParams.get("card");
  async function readCards() {
    const records = await store.entries.find({ workerId, deletedAt: { $exists: false }, ...page.filter })
      .sort({ sequenceNumber: -1 }).limit(page.limit).toArray();
    const { entries: cards, nextCursor } = cardPage(records);
    const linkedCard = requested && ObjectId.isValid(requested) && !cards.some(card => card._id.equals(requested))
      ? records.find(card => card._id.equals(requested)) ??
        await store.entries.findOne({ _id: new ObjectId(requested), workerId, deletedAt: { $exists: false } })
      : null;
    if (linkedCard) cards.push(linkedCard);
    return { cards, nextCursor };
  }
  const [worker, initialCards] = await Promise.all([
    store.workers.findOne({ _id: workerId, stage: "polish" }, { projection: { name: 1, deletedAt: 1, postPolishLegacyLinked: 1 } }),
    readCards(),
  ]);
  if (!worker) throw new PolishPageError("After setting polish worker not found.", 404);
  let { cards, nextCursor } = initialCards;
  if (!page.filter.sequenceNumber && !worker.postPolishLegacyLinked) {
    const migrated = await linkLegacyHandoffs(store, id, actor);
    // New Setting writes already create their linked cards transactionally. Historical linking runs once per worker.
    await store.workers.updateOne({ _id: workerId }, { $set: { postPolishLegacyLinked: true } });
    if (migrated) ({ cards, nextCursor } = await readCards());
  }
  return {
    worker: { id, name: worker.name, deleted: Boolean(worker.deletedAt) }, fields: [],
    entries: (await refreshPolishHandoffTotals(store, cards, actor)).map(serializePolishEntry), nextCursor,
  };
}
