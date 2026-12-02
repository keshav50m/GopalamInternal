import { initializeJobCardSequence } from "@/lib/jobCardSequence";
import clientPromise from "@/lib/mongodb";
import type { WithId } from "mongodb";
import type { SettingHandoff } from "@/lib/manager-setting";
import { serializeFilingEntry, type FilingDocument } from "@/lib/manager-filing-store";

export { resolveFilingRows, serializeFilingField } from "@/lib/manager-filing-store";

type FieldDocument = {
  label: string;
  normalizedLabel: string;
  createdAt: Date;
  createdBy: string;
  dropdownHiddenAt?: Date;
};

export type PostPolishDocument = FilingDocument & { manuallyDeleted?: boolean; settingHandoff?: SettingHandoff };

export function serializePolishEntry(entry: WithId<PostPolishDocument>) {
  return { ...serializeFilingEntry(entry), settingHandoff: entry.settingHandoff };
}

let indexes: Promise<unknown> | null = null;

/** After-setting polish records use their own collections and the shared job-card format. */
export async function filingCollections() {
  const client = await clientPromise;
  const db = client.db("gopalamJewels");
  const fields = db.collection<FieldDocument>("managerGoldPostPolishFields");
  const entries = db.collection<PostPolishDocument>("managerGoldPostPolishEntries");
  const workers = db.collection("managerGoldWorkers");
  if (!indexes) {
    indexes = Promise.all([
      fields.createIndex({ normalizedLabel: 1 }, { unique: true }),
      entries.createIndex({ workerId: 1, sequenceNumber: -1 }),
      entries.createIndex({ "settingHandoff.sources.sourceId": 1 }),
      entries.createIndex({ "settingHandoff.sourceId": 1, workerId: 1 }, {
        unique: true, partialFilterExpression: { "settingHandoff.sourceId": { $type: "string" } },
      }),
    ]).then(() => initializeJobCardSequence(db, entries.collectionName, "post-polish")).catch(error => { indexes = null; throw error; });
  }
  await indexes;
  return { client, db, fields, entries, workers };
}
