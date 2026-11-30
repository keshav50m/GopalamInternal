import { nextJobCardNumber } from "@/lib/jobCardSequence";
import { MongoServerError, ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { parseFilingRows, validateFilingEntry, type FilingValue } from "@/lib/manager-filing";
import { filingCollections, resolveFilingRows, serializeFilingEntry, serializeFilingField } from "@/lib/manager-pre-polish-store";

type Context = { params: Promise<{ id: string }> };
type LegacyRecord = { date?: string; givenDate?: string; receivedDate?: string; values: FilingValue[] };

class FilingSaveError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function GET(_request: NextRequest, { params }: Context) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  try {
    const { id } = await params;
    if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid worker." }, { status: 400 });
    const { fields, entries, workers } = await filingCollections();
    const worker = await workers.findOne({ _id: new ObjectId(id), stage: "polish" });
    if (!worker) return NextResponse.json({ error: "Before setting polish worker not found." }, { status: 404 });

    const [definitions, records] = await Promise.all([
      fields.find({}).sort({ createdAt: 1, _id: 1 }).toArray(),
      entries.find({ workerId: worker._id, deletedAt: { $exists: false } }).sort({ createdAt: -1, _id: -1 }).toArray(),
    ]);

    return NextResponse.json({
      worker: { id, name: worker.name, deleted: Boolean(worker.deletedAt) },
      fields: definitions.filter(field => !field.dropdownHiddenAt).map(serializeFilingField),
      hiddenFields: definitions.filter(field => field.dropdownHiddenAt).map(field => field.normalizedLabel),
      entries: records.map(serializeFilingEntry),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Unable to load worker records." }, { status: 503 });
  }
}

async function save(request: NextRequest, context: Context, editing: boolean) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;

  try {
    const { id } = await context.params;
    if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid worker." }, { status: 400 });
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "Provide a record." }, { status: 400 });
    }

    if (body.karats !== undefined && (!Array.isArray(body.karats) || body.karats.length > 2 || body.karats.some((karat: unknown) => karat !== 14 && karat !== 18))) {
      return NextResponse.json({ error: "Choose 14 Karat or 18 Karat." }, { status: 400 });
    }
    const karatUpdate = body.karats === undefined ? {} : { karats: [...new Set<number>(body.karats)] };
    const parsed = "rows" in body ? parseFilingRows(body.rows) : null;
    if (parsed && "error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const rows = parsed?.rows;
    if (!rows || rows.some(row => !["pieces", "item weight"].includes(row.fieldName.toLowerCase()))) {
      return NextResponse.json({ error: "Use only Pieces and Item weight for before-setting polish." }, { status: 400 });
    }
    for (const row of rows) row.fieldName = row.fieldName.toLowerCase() === "pieces" ? "Pieces" : "Item weight";
    if (!rows) {
      const error = validateFilingEntry(body);
      if (error) return NextResponse.json({ error }, { status: 400 });
    }
    if (editing && (typeof body.id !== "string" || !ObjectId.isValid(body.id) || !Number.isSafeInteger(body.revision) || body.revision < 1)) {
      return NextResponse.json({ error: "Invalid record revision." }, { status: 400 });
    }

    const { client, workers, fields, entries } = await filingCollections();
    const workerId = new ObjectId(id);
    const recordId = editing ? new ObjectId(body.id) : new ObjectId();
    const actor = auth.user._id!.toHexString();

    for (let attempt = 0; ; attempt++) {
      try {
        const record = await client.withSession(session => session.withTransaction(async () => {
          // Touch the worker in the same transaction so deletion and a save cannot overlap.
          const worker = await workers.updateOne(
            { _id: workerId, stage: "polish", deletedAt: { $exists: false } },
            { $inc: { filingWriteVersion: 1 } },
            { session },
          );
          if (!worker.matchedCount) {
            const exists = await workers.findOne({ _id: workerId, stage: "polish" }, { session });
            if (exists) throw new FilingSaveError("This worker has been deleted.", 409);
            throw new FilingSaveError("Before setting polish worker not found.", 404);
          }

          const now = new Date();
          let values: FilingValue[];
          let legacyDates: { date?: string; givenDate?: string; receivedDate?: string } = {};
          if (rows) {
            values = await resolveFilingRows(fields, rows, actor, now, session);
          } else {
            const legacy = body as LegacyRecord;
            const definitions = await fields.find(
              { _id: { $in: legacy.values.map(row => new ObjectId(row.fieldId)) } },
              { session },
            ).toArray();
            if (definitions.length !== legacy.values.length) {
              throw new FilingSaveError("One or more fields do not exist.", 400);
            }
            const labels = new Map(definitions.map(field => [field._id.toHexString(), field.label]));
            values = legacy.values.map(row => ({
              fieldId: row.fieldId,
              label: labels.get(row.fieldId)!,
              given: row.given.trim(),
              received: row.received.trim(),
              ...(row.givenSelected !== undefined ? { givenSelected: row.givenSelected } : {}),
              ...(row.receivedSelected !== undefined ? { receivedSelected: row.receivedSelected } : {}),
            }));
            const splitDates = "givenDate" in legacy || "receivedDate" in legacy;
            const givenDate = splitDates ? legacy.givenDate || "" : values.some(row => row.given) ? legacy.date! : "";
            const receivedDate = splitDates ? legacy.receivedDate || "" : values.some(row => row.received) ? legacy.date! : "";
            legacyDates = { date: givenDate || receivedDate, givenDate, receivedDate };
          }

          if (editing) {
            const updated = await entries.findOneAndUpdate(
              { _id: recordId, workerId, revision: body.revision, deletedAt: { $exists: false } },
              { $set: { ...legacyDates, ...karatUpdate, values, updatedAt: now, updatedBy: actor }, $inc: { revision: 1 } },
              { session, returnDocument: "after" },
            );
            if (!updated) throw new FilingSaveError("This record changed elsewhere. Reload before editing again.", 409);
            return updated;
          }

          const numbering = await nextJobCardNumber(client.db("gopalamJewels"), "pre-polish", session);
          const record = {
            ...numbering,
            _id: recordId,
            workerId,
            ...karatUpdate,
            date: legacyDates.date || now.toISOString().slice(0, 10),
            givenDate: legacyDates.givenDate ?? "",
            receivedDate: legacyDates.receivedDate ?? "",
            values,
            revision: 1,
            createdAt: now,
            updatedAt: now,
            createdBy: actor,
            updatedBy: actor,
          };
          await entries.insertOne(record, { session });
          return record;
        }, { timeoutMS: 10000 }));

        return NextResponse.json({
          ...serializeFilingEntry(record),
          fields: record.values.map(row => ({ id: row.fieldId, label: row.label })),
        }, { status: editing ? 200 : 201 });
      } catch (error) {
        // A different worker may have just created the same field. Retry with its saved definition.
        if (attempt < 2 && error instanceof MongoServerError && error.code === 11000) continue;
        throw error;
      }
    }
  } catch (error) {
    if (error instanceof FilingSaveError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: "Unable to save the worker record." }, { status: 503 });
  }
}

export const POST = (request: NextRequest, context: Context) => save(request, context, false);
export const PUT = (request: NextRequest, context: Context) => save(request, context, true);

async function changeDeleted(request: NextRequest, { params }: Context, deleted: boolean) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!ObjectId.isValid(id) || typeof body?.id !== "string" || !ObjectId.isValid(body.id) || !Number.isSafeInteger(body.revision) || body.revision < 1) {
      return NextResponse.json({ error: "Invalid job card." }, { status: 400 });
    }
    const { workers, entries } = await filingCollections();
    const workerId = new ObjectId(id);
    if (!await workers.findOne({ _id: workerId, stage: "polish", deletedAt: { $exists: false } })) {
      return NextResponse.json({ error: "Active Before setting polish worker not found." }, { status: 404 });
    }
    const record = await entries.findOneAndUpdate(
      { _id: new ObjectId(body.id), workerId, revision: body.revision, deletedAt: { $exists: !deleted } },
      deleted
        ? { $set: { deletedAt: new Date(), deletedBy: auth.user._id!.toHexString() }, $inc: { revision: 1 } }
        : { $unset: { deletedAt: "", deletedBy: "" }, $inc: { revision: 1 } },
      { returnDocument: "after" },
    );
    if (!record) return NextResponse.json({ error: "This job card changed elsewhere. Reload and try again." }, { status: 409 });
    return NextResponse.json(serializeFilingEntry(record));
  } catch {
    return NextResponse.json({ error: deleted ? "Unable to delete the job card." : "Unable to restore the job card." }, { status: 503 });
  }
}
export const DELETE = (request: NextRequest, context: Context) => changeDeleted(request, context, true);
export const PATCH = (request: NextRequest, context: Context) => changeDeleted(request, context, false);
