import { ObjectId, type AnyBulkWriteOperation, type ClientSession, type Collection, type Db, type WithId } from "mongodb";
import { nextJobCardNumber } from "@/lib/jobCardSequence";
import { filingCollections, type PostPolishDocument } from "@/lib/manager-post-polish-store";
import { handoffCollection, serializeSettingCard, type SettingDocument } from "@/lib/manager-setting-store";
import { postedTotals, settingPostingItems, SETTING_HANDOFF_CALCULATION_VERSION, type PolishCardLink, type SettingHandoff, type SettingItem } from "@/lib/manager-setting";

type PolishStore = Awaited<ReturnType<typeof filingCollections>>;

export class PolishHandoffError extends Error {}

export { postedTotals, sumWeights } from "@/lib/manager-setting";

function groupSentItems(card: WithId<SettingDocument>) {
  const groups = new Map<string, SettingItem[]>();
  if (card.deletedAt) return groups;
  for (const item of settingPostingItems(card)) {
    if (item.postPolishCardId || !item.sentToAfterSettingPolish || !item.afterPolishWorkerId) continue;
    const group = groups.get(item.afterPolishWorkerId) ?? [];
    group.push(item);
    groups.set(item.afterPolishWorkerId, group);
  }
  return groups;
}

export async function syncPolishHandoff(
  store: PolishStore, session: ClientSession, card: WithId<SettingDocument>, actor: string, now: Date,
  { restoreSourceCard = false }: { restoreSourceCard?: boolean } = {},
): Promise<PolishCardLink[]> {
  const groups = groupSentItems(card);
  const batchLinks = await syncPostedCards(store, session, card, actor, now, restoreSourceCard);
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
      sourceId, workerId: card.workerId.toHexString(), code: card.jobCardCode, ...postedTotals(items), calculationVersion: SETTING_HANDOFF_CALCULATION_VERSION,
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
  let migrated = 0;
  for await (const { _id } of entries.find(query, { projection: { _id: 1 } }).batchSize(24)) {
    await linkLegacyCard(store, entries, _id, actor);
    migrated += 1;
  }
  return migrated;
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

async function syncPostedCards(
  store: PolishStore, session: ClientSession, changed: WithId<SettingDocument>, actor: string, now: Date,
  restoreSourceCard: boolean,
) {
  const links: PolishCardLink[] = [];
  const changedId = changed._id.toHexString();
  const active = { deletedAt: { $exists: false } };
  const restoreIds = restoreSourceCard ? [...new Set(settingPostingItems(changed).flatMap(item =>
    item.sentToAfterSettingPolish && item.postPolishCardId ? [item.postPolishCardId] : [],
  ))].map(id => new ObjectId(id)) : [];
  // Auto-removal stores a zero item count. An explicit polish deletion must only be undone from polish.
  const batches = await store.entries.find({
    "settingHandoff.sources.sourceId": changedId,
    ...(restoreIds.length ? { $or: [active, {
      _id: { $in: restoreIds }, deletedAt: { $exists: true }, manuallyDeleted: { $ne: true },
      "settingHandoff.itemCount": 0,
    }] } : active),
  }, { session }).toArray();
  if (!batches.length) return links;
  const sourceIds = new Set(batches.flatMap(batch => batch.settingHandoff!.sources!.map(source => source.sourceId)));
  sourceIds.delete(changedId);
  const cards = sourceIds.size ? await store.db.collection<SettingDocument>("managerGoldSettingEntries").find({
    _id: { $in: [...sourceIds].map(id => new ObjectId(id)) },
  }, { session }).toArray() : [];
  const byId = new Map(cards.map(card => [card._id.toHexString(), card]));
  byId.set(changedId, changed);
  const updates: AnyBulkWriteOperation<PostPolishDocument>[] = [];
  for (const batch of batches) {
    const batchId = batch._id.toHexString();
    const sources = batch.settingHandoff!.sources!;
    let restoredItems = false;
    const items = sources.flatMap(source => {
      const card = byId.get(source.sourceId);
      if (!card || card.deletedAt) return [];
      const selectedIds = new Set(source.itemIds);
      const selected = settingPostingItems(card).filter(item => selectedIds.has(item.itemId!) && item.sentToAfterSettingPolish && item.postPolishCardId === batchId);
      if (source.sourceId === changedId && selected.length) restoredItems = true;
      return selected;
    });
    // Only reactivate a deleted batch if the restored card still supplies one of its original items.
    if (batch.deletedAt && !restoredItems) continue;
    if (items.length !== batch.settingHandoff!.itemCount && batch.values.some(row => row.received.trim())) {
      throw new PolishHandoffError("Clear the linked polish Received details before removing posted items.");
    }
    if (items.length && sources.some(source => { const card = byId.get(source.sourceId); return card && !card.deletedAt && card.karats[0] !== batch.karats?.[0]; })) {
      throw new PolishHandoffError("Posted items must retain the purity of their polish card.");
    }
    const settingHandoff = { ...batch.settingHandoff!, ...postedTotals(items), calculationVersion: SETTING_HANDOFF_CALCULATION_VERSION };
    if (batch.deletedAt || JSON.stringify(settingHandoff) !== JSON.stringify(batch.settingHandoff)) {
      updates.push({ updateOne: { filter: { _id: batch._id }, update: {
        $set: { settingHandoff, updatedAt: now, updatedBy: actor, ...(!items.length && { deletedAt: now, deletedBy: actor }) },
        ...(batch.deletedAt && { $unset: { deletedAt: "", deletedBy: "" } }),
        $inc: { revision: 1 },
      } } });
    }
    if (items.length) links.push({ id: batchId, workerId: batch.workerId.toHexString(), code: batch.jobCardCode! });
  }
  if (updates.length) await store.entries.bulkWrite(updates, { session });
  return links;
}

/** Read only link metadata, and skip the query entirely for never-posted items. */
export async function repostableSettingItems(cards: WithId<SettingDocument>[], db: Db, session?: ClientSession) {
  const ids = new Set<string>();
  const legacyIds = new Set<string>();
  const itemsByCard = cards.map(card => ({ card, items: settingPostingItems(card) }));
  for (const { card, items } of itemsByCard) for (const item of items) {
    if (!item.sentToAfterSettingPolish) continue;
    if (item.postPolishCardId) ids.add(item.postPolishCardId);
    else legacyIds.add(card._id.toHexString());
  }
  const links = ids.size || legacyIds.size ? await db.collection("managerGoldPostPolishEntries").find({
    $or: [
      { _id: { $in: [...ids].map(id => new ObjectId(id)) } },
      { "settingHandoff.sourceId": { $in: [...legacyIds] }, "settingHandoff.sources": { $exists: false } },
    ],
  }, { session, projection: { _id: 1, workerId: 1, deletedAt: 1, "settingHandoff.sourceId": 1 } }).toArray() : [];
  const byId = new Map(links.map(link => [link._id.toHexString(), link]));
  const byLegacy = new Map(links.map(link => [`${link.settingHandoff?.sourceId}:${link.workerId}`, link]));
  return new Map(itemsByCard.map(({ card, items }) => [card._id.toHexString(), new Set(items.flatMap((item, index) => {
    if (!item.sentToAfterSettingPolish) return [];
    const link = item.postPolishCardId ? byId.get(item.postPolishCardId)
      : byLegacy.get(`${card._id.toHexString()}:${item.afterPolishWorkerId}`);
    // A missing link is not evidence of deletion. Fail closed against duplicates.
    return link?.deletedAt ? [item.itemId ?? `legacy-${index}`] : [];
  }))]));
}

export async function settingCardsWithPostingStatus(cards: WithId<SettingDocument>[], db: Db, session?: ClientSession) {
  const status = await repostableSettingItems(cards, db, session);
  return cards.map(card => ({ ...serializeSettingCard(card), repostableItemIds: [...status.get(card._id.toHexString())!] }));
}

/** Upgrade only the displayed page's older snapshots, without scanning every worker or changing Received entries. */
export async function refreshPolishHandoffTotals(store: PolishStore, records: WithId<PostPolishDocument>[], actor: string) {
  const outdated = records.filter(record => record.settingHandoff && record.settingHandoff.calculationVersion !== SETTING_HANDOFF_CALCULATION_VERSION);
  if (!outdated.length) return records;
  const sourceIds = [...new Set(outdated.flatMap(record => {
    const handoff = record.settingHandoff!;
    return (handoff.sources ?? [handoff]).map(source => source.sourceId);
  }))];
  const cards = await store.db.collection<SettingDocument>("managerGoldSettingEntries").find({
    _id: { $in: sourceIds.map(id => new ObjectId(id)) }, deletedAt: { $exists: false },
  }).toArray();
  const byId = new Map(cards.map(card => [card._id.toHexString(), card]));
  const now = new Date();
  const updated = outdated.map(record => {
    const handoff = record.settingHandoff!;
    const items = (handoff.sources ?? [handoff]).flatMap(source => {
      const card = byId.get(source.sourceId);
      if (!card) return [];
      const selected = "itemIds" in source ? new Set(source.itemIds) : null;
      return settingPostingItems(card).filter(item => item.sentToAfterSettingPolish && (selected
        ? selected.has(item.itemId!) && item.postPolishCardId === record._id.toHexString()
        : !item.postPolishCardId && item.afterPolishWorkerId === record.workerId.toHexString()));
    });
    return { ...record, revision: record.revision + 1, updatedAt: now, updatedBy: actor,
      settingHandoff: { ...handoff, ...postedTotals(items), calculationVersion: SETTING_HANDOFF_CALCULATION_VERSION } };
  });
  const result = await store.entries.bulkWrite(updated.map(record => ({ updateOne: {
    filter: { _id: record._id, revision: record.revision - 1, deletedAt: { $exists: false } },
    update: { $set: { settingHandoff: record.settingHandoff, updatedAt: now, updatedBy: actor }, $inc: { revision: 1 } },
  } })));
  if (result.matchedCount !== updated.length) {
    // A simultaneous edit/delete wins. Read its latest result rather than returning a stale revision.
    return store.entries.find({ _id: { $in: records.map(record => record._id) }, deletedAt: { $exists: false } }).sort({ sequenceNumber: -1 }).toArray();
  }
  const refreshed = new Map(updated.map(record => [record._id.toHexString(), record]));
  return records.map(record => refreshed.get(record._id.toHexString()) ?? record);
}
