import { ObjectId, type ClientSession, type Collection, type Db, type WithId } from "mongodb";
import { nextJobCardNumber } from "@/lib/jobCardSequence";
import { filingCollections } from "@/lib/manager-post-polish-store";
import { handoffCollection, serializeSettingCard, type SettingDocument } from "@/lib/manager-setting-store";
import { postedTotals, settingItems, type PolishCardLink, type SettingHandoff, type SettingItem } from "@/lib/manager-setting";

type PolishStore = Awaited<ReturnType<typeof filingCollections>>;

export class PolishHandoffError extends Error {}

export { postedTotals, sumWeights } from "@/lib/manager-setting";

function groupSentItems(card: WithId<SettingDocument>) {
  const groups = new Map<string, SettingItem[]>();
  if (card.deletedAt) return groups;
  for (const item of settingItems(card)) {
    if (item.postPolishCardId || !item.sentToAfterSettingPolish || !item.afterPolishWorkerId) continue;
    const group = groups.get(item.afterPolishWorkerId) ?? [];
    group.push(item);
    groups.set(item.afterPolishWorkerId, group);
  }
  return groups;
}

export async function syncPolishHandoff(
  store: PolishStore, session: ClientSession, card: WithId<SettingDocument>, actor: string, now: Date,
): Promise<PolishCardLink[]> {
  const groups = groupSentItems(card);
  const batchLinks = await syncPostedCards(store, session, card, actor, now);
  if (!groups.size && !card.polishLinks?.length) return batchLinks;
  const sourceId = card._id.toHexString();
  const existing = await store.entries.find({ "settingHandoff.sourceId": sourceId, "settingHandoff.sources": { $exists: false } }, { session }).toArray();
  const byWorker = new Map(existing.map(entry => [entry.workerId.toHexString(), entry]));
  const links: PolishCardLink[] = [...batchLinks];

  for (const record of existing) {
    if (record.deletedAt || groups.has(record.workerId.toHexString())) continue;
    if (record.values.some(row => row.received.trim())) {
      throw new PolishHandoffError(`Polish card ${record.jobCardCode} has received details. Clear those details before removing its last sent item.`);
    }
    await store.entries.updateOne({ _id: record._id }, {
      $set: { deletedAt: now, deletedBy: actor, updatedAt: now, updatedBy: actor }, $inc: { revision: 1 },
    }, { session });
  }

  for (const [workerId, items] of groups) {
    const settingHandoff: SettingHandoff = {
      sourceId, workerId: card.workerId.toHexString(), code: card.jobCardCode, ...postedTotals(items),
    };
    const record = byWorker.get(workerId);
    if (record?.manuallyDeleted) continue;
    if (record) {
      if (record.deletedAt || JSON.stringify(record.settingHandoff) !== JSON.stringify(settingHandoff) || record.karats?.[0] !== card.karats[0]) {
        await store.entries.updateOne({ _id: record._id }, {
          $set: { settingHandoff, karats: card.karats, updatedAt: now, updatedBy: actor },
          $unset: { deletedAt: "", deletedBy: "" }, $inc: { revision: 1 },
        }, { session });
      }
      links.push({ id: record._id.toHexString(), workerId, code: record.jobCardCode! });
      continue;
    }
    const numbering = await nextJobCardNumber(store.db, "post-polish", session);
    const { insertedId } = await store.entries.insertOne({
      ...numbering, settingHandoff, workerId: new ObjectId(workerId), karats: card.karats,
      values: [], date: now.toISOString().slice(0, 10), revision: 1,
      createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor,
    }, { session });
    links.push({ id: insertedId.toHexString(), workerId, code: numbering.jobCardCode });
  }
  return links;
}

/** Link assignments saved before Setting produced individual polish job cards. */
export async function linkLegacyHandoffs(store: PolishStore, workerId: string, actor: string) {
  // Most visits have no legacy cards. Use the same indexed worker lookup as the former summary.
  const { entries, index } = handoffCollection(store.db);
  await index;
  const query = {
    deletedAt: { $exists: false }, polishLinks: { $exists: false },
    items: { $elemMatch: { afterPolishWorkerId: workerId, sentToAfterSettingPolish: true } },
  };
  for await (const { _id } of entries.find(query, { projection: { _id: 1 } }).batchSize(24)) {
    await linkLegacyCard(store, entries, _id, actor);
  }
}

export function linkLegacyCard(store: PolishStore, entries: Collection<SettingDocument>, id: ObjectId, actor: string) {
  return store.client.withSession(session => session.withTransaction(async () => {
    const card = await entries.findOne({ _id: id, deletedAt: { $exists: false } }, { session });
    if (!card) return [];
    if (card.polishLinks) return card.polishLinks;
    const polishLinks = await syncPolishHandoff(store, session, card, actor, new Date());
    await entries.updateOne({ _id: id }, { $set: { polishLinks } }, { session });
    return polishLinks;
  }, { timeoutMS: 10000 }));
}

async function syncPostedCards(store: PolishStore, session: ClientSession, changed: WithId<SettingDocument>, actor: string, now: Date) {
  const links: PolishCardLink[] = [];
  const batches = await store.entries.find({ "settingHandoff.sources.sourceId": changed._id.toHexString(), deletedAt: { $exists: false } }, { session }).toArray();
  for (const batch of batches) {
    const sources = batch.settingHandoff!.sources!;
    const cards = await store.db.collection<SettingDocument>("managerGoldSettingEntries").find({
      _id: { $in: sources.map(source => new ObjectId(source.sourceId)) },
    }, { session }).toArray();
    const items = sources.flatMap(source => {
      const card = source.sourceId === changed._id.toHexString() ? changed : cards.find(card => card._id.toHexString() === source.sourceId);
      if (!card || card.deletedAt) return [];
      return settingItems(card).filter(item => source.itemIds.includes(item.itemId!) && item.sentToAfterSettingPolish && item.postPolishCardId === batch._id.toHexString());
    });
    if (items.length !== batch.settingHandoff!.itemCount && batch.values.some(row => row.received.trim())) {
      throw new PolishHandoffError("Clear the linked polish Received details before removing posted items.");
    }
    if (items.length && cards.some(card => (card._id.equals(changed._id) ? changed : card).karats[0] !== batch.karats?.[0])) {
      throw new PolishHandoffError("Posted items must retain the purity of their polish card.");
    }
    const settingHandoff = { ...batch.settingHandoff!, ...postedTotals(items) };
    if (JSON.stringify(settingHandoff) !== JSON.stringify(batch.settingHandoff)) {
      await store.entries.updateOne({ _id: batch._id }, {
        $set: { settingHandoff, updatedAt: now, updatedBy: actor, ...(!items.length && { deletedAt: now, deletedBy: actor }) },
        $inc: { revision: 1 },
      }, { session });
    }
    if (items.length) links.push({ id: batch._id.toHexString(), workerId: batch.workerId.toHexString(), code: batch.jobCardCode! });
  }
  return links;
}

/** One batched lookup per page, including legacy links, rather than one query per item. */
export async function settingCardsWithPostingStatus(cards: WithId<SettingDocument>[], db: Db, session?: ClientSession) {
  const ids = [...new Set(cards.flatMap(card => settingItems(card).flatMap(item => item.postPolishCardId ? [item.postPolishCardId] : [])))];
  const legacyIds = cards.filter(card => settingItems(card).some(item => item.sentToAfterSettingPolish && !item.postPolishCardId)).map(card => card._id.toHexString());
  const links = ids.length || legacyIds.length ? await db.collection("managerGoldPostPolishEntries").find({
    $or: [
      { _id: { $in: ids.map(id => new ObjectId(id)) } },
      { "settingHandoff.sourceId": { $in: legacyIds }, "settingHandoff.sources": { $exists: false } },
    ],
  }, { session, projection: { _id: 1, workerId: 1, deletedAt: 1, "settingHandoff.sourceId": 1 } }).toArray() : [];
  const byId = new Map(links.map(link => [link._id.toHexString(), link]));
  const byLegacy = new Map(links.map(link => [`${link.settingHandoff?.sourceId}:${link.workerId}`, link]));
  return cards.map(card => ({
    ...serializeSettingCard(card),
    repostableItemIds: settingItems(card).filter(item => {
      if (!item.sentToAfterSettingPolish) return false;
      const link = item.postPolishCardId ? byId.get(item.postPolishCardId)
        : byLegacy.get(`${card._id.toHexString()}:${item.afterPolishWorkerId}`);
      // A missing link is not evidence of deletion. Fail closed against duplicates.
      return Boolean(link?.deletedAt);
    }).map(item => item.itemId!),
  }));
}
