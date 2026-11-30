import type { ObjectId, WithId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import { initializeJobCardSequence } from "@/lib/jobCardSequence";
import { settingItems, type SettingCardInput, type SettingItem, type SettingSide } from "@/lib/manager-setting";

export type SettingDocument = Omit<SettingCardInput, "items"> & {
  items?: SettingItem[];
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
let indexes: Promise<unknown> | null = null;
export async function settingCollections() {
  const client = await clientPromise;
  const db = client.db("gopalamJewels");
  const entries = db.collection<SettingDocument>("managerGoldSettingEntries");
  const workers = db.collection("managerGoldWorkers");
  if (!indexes) indexes = entries.createIndex({ workerId: 1, createdAt: -1 }).then(() => initializeJobCardSequence(db, entries.collectionName, "setting")).catch(error => { indexes = null; throw error; });
  await indexes;
  return { client, db, entries, workers };
}
export function serializeSettingCard(entry: WithId<SettingDocument>) {
  return { id: entry._id.toHexString(), jobCardCode: entry.jobCardCode, sequenceNumber: entry.sequenceNumber, items: settingItems(entry), karats: entry.karats, revision: entry.revision, createdAt: entry.createdAt.toISOString(), updatedAt: entry.updatedAt.toISOString() };
}
