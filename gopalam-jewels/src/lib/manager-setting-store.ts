import type { Db, ObjectId, WithId } from "mongodb";
import clientPromise from "@/lib/mongodb";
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
let handoffIndex: Promise<string> | null = null;
export function handoffCollection(db: Db) {
  const entries = db.collection<SettingDocument>(COLLECTION);
  handoffIndex ??= entries.createIndex({ "items.afterPolishWorkerId": 1 }, { sparse: true }).catch(error => {
    handoffIndex = null;
    throw error;
  });
  return { entries, index: handoffIndex };
}

let indexes: Promise<unknown> | null = null;
export async function settingCollections() {
  const client = await clientPromise;
  const db = client.db("gopalamJewels");
  const { entries, index } = handoffCollection(db);
  const workers = db.collection("managerGoldWorkers");
  if (!indexes) indexes = Promise.all([index, entries.createIndex({ workerId: 1, sequenceNumber: -1 })]).then(() => initializeJobCardSequence(db, entries.collectionName, "setting")).catch(error => { indexes = null; throw error; });
  await indexes;
  return { client, db, entries, workers };
}
export function serializeSettingCard(entry: WithId<SettingDocument>) {
  return { id: entry._id.toHexString(), jobCardCode: entry.jobCardCode, sequenceNumber: entry.sequenceNumber, items: settingItems(entry), afterPolishWorkerId: entry.afterPolishWorkerId, polishLinks: entry.polishLinks ?? [], karats: entry.karats, revision: entry.revision, createdAt: entry.createdAt.toISOString(), updatedAt: entry.updatedAt.toISOString() };
}
