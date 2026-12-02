import type { Db, ObjectId, WithId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import { prepareManagerStorage } from "@/lib/manager-storage-initialization";
import { initializeJobCardSequence } from "@/lib/jobCardSequence";
import { settingItems, type SettingCardInput, type SettingItem, type SettingSide, type PolishCardLink } from "@/lib/manager-setting";

export type SettingDocument = Omit<SettingCardInput, "items"> & {
  items?: SettingItem[];
  polishLinks?: PolishCardLink[];
  given?: SettingSide;
  received?: SettingSide;
  workerId: ObjectId;
  jobCardCode: string;
  sequenceNumber: number;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  updatedBy: string;
  deletedAt?: Date;
  deletedBy?: string;
};
const COLLECTION = "managerGoldSettingEntries";
export function handoffCollection(db: Db) {
  const entries = db.collection<SettingDocument>(COLLECTION);
  const index = prepareManagerStorage(db, "setting-handoff-index:v1", () =>
    entries.createIndex({ "items.afterPolishWorkerId": 1 }, { sparse: true }));
  return { entries, index };
}

export async function settingCollections() {
  const client = await clientPromise;
  const db = client.db("gopalamJewels");
  const entries = db.collection<SettingDocument>(COLLECTION);
  const workers = db.collection("managerGoldWorkers");
  await prepareManagerStorage(db, "setting:v1", () => Promise.all([
    handoffCollection(db).index,
    entries.createIndex({ workerId: 1, deletedAt: 1, sequenceNumber: -1 }),
    workers.createIndex({ stage: 1, deletedAt: 1, name: 1 }),
  ]).then(() => initializeJobCardSequence(db, entries.collectionName, "setting")));
  return { client, db, entries, workers };
}
export function serializeSettingCard(entry: WithId<SettingDocument>) {
  return { id: entry._id.toHexString(), jobCardCode: entry.jobCardCode, sequenceNumber: entry.sequenceNumber, items: settingItems(entry), afterPolishWorkerId: entry.afterPolishWorkerId, polishLinks: entry.polishLinks ?? [], karats: entry.karats, revision: entry.revision, createdAt: entry.createdAt.toISOString(), updatedAt: entry.updatedAt.toISOString() };
}
