import { ObjectId, type ClientSession, type Collection, type WithId } from "mongodb";
import { prepareManagerStorage } from "@/lib/manager-storage-initialization";
import { initializeJobCardSequence } from "@/lib/jobCardSequence";
import clientPromise from "@/lib/mongodb";
import type { FilingEntry, FilingField, FilingRow, FilingValue } from "@/lib/manager-filing";

type FieldDocument = {
  dropdownHiddenAt?: Date;
  label: string;
  normalizedLabel: string;
  createdAt: Date;
  createdBy: string;
};

type WorkerDocument = {
  name: string;
  stage: "filing" | "polish" | "setting";
  deletedAt?: Date;
  filingWriteVersion?: number;
};

export type FilingDocument = {
  completed?: boolean;
  sequenceNumber?: number;
  jobCardCode?: string;
  karats?: number[];
  deletedAt?: Date;
  deletedBy?: string;
  workerId: ObjectId;
  date: string;
  givenDate?: string;
  receivedDate?: string;
  values: FilingValue[];
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string;
  updatedBy: string;
};

export async function filingCollections({ initialize = true } = {}) {
  const client = await clientPromise;
  const db = client.db("gopalamJewels");
  const fields = db.collection<FieldDocument>("managerGoldFilingFields");
  const entries = db.collection<FilingDocument>("managerGoldFilingEntries");
  const workers = db.collection<WorkerDocument>("managerGoldWorkers");

  if (initialize) {
    await prepareManagerStorage(db, "filing:v1", async () => {
      await Promise.all([
        fields.createIndex({ normalizedLabel: 1 }, { unique: true }),
        entries.createIndex({ workerId: 1, deletedAt: 1, createdAt: -1, _id: -1 }),
      ]);
      await initializeJobCardSequence(db, entries.collectionName, "filing");
    });
  }
  return { client, fields, entries, workers };
}

export function serializeFilingEntry(entry: WithId<FilingDocument>): FilingEntry {
  return {
    id: entry._id.toHexString(),
    completed: entry.completed ?? false,
    sequenceNumber: entry.sequenceNumber,
    jobCardCode: entry.jobCardCode,
    karats: entry.karats ?? [],
    date: entry.date,
    givenDate: entry.givenDate ?? (entry.values.some(row => row.given.trim()) ? entry.date : ""),
    receivedDate: entry.receivedDate ?? "",
    values: entry.values,
    revision: entry.revision,
    createdAt: entry.createdAt.toISOString(),
    updatedAt: entry.updatedAt.toISOString(),
  };
}

export function serializeFilingField(field: WithId<FieldDocument>): FilingField {
  return { id: field._id.toHexString(), label: field.label };
}

export async function resolveFilingRows(
  fields: Collection<FieldDocument>,
  rows: FilingRow[],
  actor: string,
  now: Date,
  session: ClientSession,
): Promise<FilingValue[]> {
  const requestedNames = new Map<string, string>();
  for (const row of rows) {
    const normalizedLabel = row.fieldName.toLowerCase();
    if (!requestedNames.has(normalizedLabel)) requestedNames.set(normalizedLabel, row.fieldName);
  }

  const existingFields = await fields.find(
    { normalizedLabel: { $in: [...requestedNames.keys()] } },
    { session },
  ).toArray();
  const definitions = new Map(existingFields.map(field => [field.normalizedLabel, field]));

  const newFields = [];
  for (const [normalizedLabel, label] of requestedNames) {
    if (definitions.has(normalizedLabel)) continue;
    const field = { _id: new ObjectId(), normalizedLabel, label, createdAt: now, createdBy: actor };
    newFields.push(field);
    definitions.set(normalizedLabel, field);
  }
  if (newFields.length) await fields.insertMany(newFields, { session });

  const values = new Map<string, FilingValue>();
  const positions = { given: 0, received: 0 };
  for (const row of rows) {
    const field = definitions.get(row.fieldName.toLowerCase())!;
    const fieldId = field._id.toHexString();
    const value = values.get(fieldId) ?? {
      fieldId,
      label: field.label,
      given: "",
      received: "",
      givenSelected: false,
      receivedSelected: false,
    };
    value[row.side] = row.value;
    value[row.side === "given" ? "givenSelected" : "receivedSelected"] = true;
    value[row.side === "given" ? "givenPosition" : "receivedPosition"] = positions[row.side]++;
    values.set(fieldId, value);
  }

  return [...values.values()];
}
