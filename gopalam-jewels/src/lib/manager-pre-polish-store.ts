import { prepareManagerStorage } from "@/lib/manager-storage-initialization";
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

/** Before-setting polish records use their own collections and the shared job-card format. */
export async function filingCollections({ initialize = true } = {}) {
  const client = await clientPromise;
  const db = client.db("gopalamJewels");
  const fields = db.collection<FieldDocument>("managerGoldPrePolishFields");
  const entries = db.collection<FilingDocument>("managerGoldPrePolishEntries");
  const workers = db.collection("managerGoldWorkers");
  if (initialize) {
    await prepareManagerStorage(db, "pre-polish:v1", async () => {
      await Promise.all([
        fields.createIndex({ normalizedLabel: 1 }, { unique: true }),
        entries.createIndex({ workerId: 1, deletedAt: 1, createdAt: -1, _id: -1 }),
      ]);
      await initializeJobCardSequence(db, entries.collectionName, "pre-polish");
    });
  }
  return { client, fields, entries, workers };
}
