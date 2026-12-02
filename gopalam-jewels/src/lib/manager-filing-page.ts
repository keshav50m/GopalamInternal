import { ObjectId } from "mongodb";
import { filingCollections, serializeFilingEntry, serializeFilingField } from "@/lib/manager-filing-store";
import { filingCollections as prePolishCollections } from "@/lib/manager-pre-polish-store";
import type { FilingWorkerData } from "@/lib/manager-filing";

const PAGE_SIZE = 12;
const CARD_ORDER = { createdAt: -1, _id: -1 } as const;
type Workflow = "filing" | "pre-polish";

export class FilingPageError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function readCursor(before: string | null) {
  if (before === null) return null;
  const match = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)_([0-9a-f]{24})$/.exec(before);
  if (match) {
    const createdAt = new Date(match[1]);
    if (Number.isFinite(createdAt.getTime()) && createdAt.toISOString() === match[1]) {
      return { createdAt, id: new ObjectId(match[2]) };
    }
  }
  throw new FilingPageError("Invalid card cursor.", 400);
}

export async function loadFilingWorkerPage(
  id: string,
  workflow: Workflow,
  { before = null, includeFields = true }: { before?: string | null; includeFields?: boolean } = {},
): Promise<FilingWorkerData> {
  if (!ObjectId.isValid(id)) throw new FilingPageError("Invalid worker.", 400);
  const cursor = readCursor(before);
  const isFiling = workflow === "filing";
  const collections = isFiling ? filingCollections : prePolishCollections;
  // Prepare the history index once, including on read-only installations. The durable
  // setup marker makes subsequent cold instances skip index creation and migration.
  const store = await collections();
  const workerId = new ObjectId(id);
  const cardFilter = {
    workerId,
    deletedAt: { $exists: false },
    ...(cursor ? {
      $or: [
        { createdAt: { $lt: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
      ],
    } : {}),
  };
  const readCards = () => store.entries.find(cardFilter).sort(CARD_ORDER).limit(PAGE_SIZE + 1).toArray();
  const [worker, firstRead, definitions] = await Promise.all([
    store.workers.findOne({ _id: workerId, stage: isFiling ? "filing" : "polish" }, {
      projection: { name: 1, deletedAt: 1 },
    }),
    readCards(),
    includeFields ? store.fields.find({}, {
      projection: { label: 1, normalizedLabel: 1, dropdownHiddenAt: 1 },
    }).sort({ createdAt: 1, _id: 1 }).toArray() : [],
  ]);
  if (!worker) {
    throw new FilingPageError(isFiling ? "Filing worker not found." : "Before setting polish worker not found.", 404);
  }

  // Existing installations can display old cards before an explicit storage setup has run.
  let cards = firstRead;
  if (cards.some(card => card.sequenceNumber === undefined)) {
    await collections();
    cards = await readCards();
  }

  const entries = cards.slice(0, PAGE_SIZE);
  const oldest = entries.at(-1);
  const nextCursor = cards.length > PAGE_SIZE && oldest
    ? `${oldest.createdAt.toISOString()}_${oldest._id.toHexString()}`
    : null;

  return {
    worker: { id, name: worker.name, deleted: Boolean(worker.deletedAt) },
    fields: definitions.filter(field => !field.dropdownHiddenAt).map(serializeFilingField),
    hiddenFields: definitions.filter(field => field.dropdownHiddenAt).map(field => field.normalizedLabel),
    entries: entries.map(serializeFilingEntry),
    nextCursor,
  };
}
