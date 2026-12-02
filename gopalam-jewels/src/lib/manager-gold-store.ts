import { ObjectId } from "mongodb";
import clientPromise from "@/lib/mongodb";
import type { GoldRecordInput } from "@/lib/manager-gold";
export type RecordDocument = GoldRecordInput & {
  _id?: ObjectId; revision: number; createdAt: Date; updatedAt: Date; createdBy: string; updatedBy: string;
};
export type BalanceDocument = { key: string; value: string; revision: number; updatedAt: Date; updatedBy: string };
let indexes: Promise<unknown> | null = null;
export async function goldCollections() {
  const db = (await clientPromise).db("gopalamJewels");
  const records = db.collection<RecordDocument>("managerGoldManufacturingRecords");
  const balances = db.collection<BalanceDocument>("managerGoldBalances");
  if (!indexes) indexes = Promise.all([
    records.createIndex({ updatedAt: -1 }),
    balances.createIndex({ key: 1 }, { unique: true }),
  ]).catch(error => { indexes = null; throw error; });
  await indexes;
  return { records, balances };
}
export function serializeRecord(record: RecordDocument) {
  return { id: record._id!.toHexString(), reference: record.reference, received: record.received, stages: record.stages, revision: record.revision, updatedAt: record.updatedAt.toISOString() };
}
export function cleanRecord(record: GoldRecordInput): GoldRecordInput {
  return { reference: record.reference.trim(), received: record.received.trim(), stages: record.stages.map(stage => ({ workers: stage.workers.map(entry => ({ id: entry.id, worker: entry.worker.trim(), issued: entry.issued.trim(), returned: entry.returned.trim() })) })) };
}
