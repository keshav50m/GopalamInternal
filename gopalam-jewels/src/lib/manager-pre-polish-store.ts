import { initializeJobCardSequence } from "@/lib/jobCardSequence";
import clientPromise from "@/lib/mongodb";
import type { FilingDocument } from "@/lib/manager-filing-store";

export { resolveFilingRows, serializeFilingEntry, serializeFilingField } from "@/lib/manager-filing-store";

type FieldDocument = {
  label: string;
  normalizedLabel: string;
  createdAt: Date;
  createdBy: string;
  dropdownHiddenAt?: Date;
};

let indexes: Promise<unknown> | null = null;

/** Before-setting polish records use their own collections and the shared job-card format. */
export async function filingCollections() {
  const client = await clientPromise;
  const db = client.db("gopalamJewels");
  const fields = db.collection<FieldDocument>("managerGoldPrePolishFields");
  const entries = db.collection<FilingDocument>("managerGoldPrePolishEntries");
  const workers = db.collection("managerGoldWorkers");
  if (!indexes) {
    indexes = Promise.all([
      fields.createIndex({ normalizedLabel: 1 }, { unique: true }),
      entries.createIndex({ workerId: 1, createdAt: -1, _id: -1 }),
    ]).then(() => initializeJobCardSequence(db, entries.collectionName, "pre-polish")).catch(error => { indexes = null; throw error; });
  }
  await indexes;
  return { client, fields, entries, workers };
}
