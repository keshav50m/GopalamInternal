import { cardPage, cardPageQuery } from "@/lib/manager-card-page";
import { postedTotals, linkLegacyHandoffs, refreshPolishHandoffTotals } from "@/lib/manager-polish-handoff";
import { settingItems, SETTING_HANDOFF_CALCULATION_VERSION } from "@/lib/manager-setting";
import type { SettingDocument } from "@/lib/manager-setting-store";
import { nextJobCardNumber } from "@/lib/jobCardSequence";
import { MongoServerError, ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { parseFilingRows, validateJobCardKarat } from "@/lib/manager-filing";
import { filingCollections, resolveFilingRows, serializePolishEntry } from "@/lib/manager-post-polish-store";

type Context = { params: Promise<{ id: string }> };

class FilingSaveError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function GET(request: NextRequest, { params }: Context) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;

  try {
    const { id } = await params;
    if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid worker." }, { status: 400 });
    const store = await filingCollections();
    const { entries, workers } = store;
    const worker = await workers.findOne({ _id: new ObjectId(id), stage: "polish" });
    if (!worker) return NextResponse.json({ error: "After setting polish worker not found." }, { status: 404 });

    const page = cardPageQuery(request);
    if (page.invalid) return NextResponse.json({ error: "Invalid card cursor." }, { status: 400 });
    if (!page.filter.sequenceNumber && auth.user?._id) await linkLegacyHandoffs(store, id, auth.user._id.toHexString());
    const requested = request.nextUrl.searchParams.get("card");
    const [records, linkedCard] = await Promise.all([
      entries.find({ workerId: worker._id, deletedAt: { $exists: false }, ...page.filter }).sort({ sequenceNumber: -1 }).limit(page.limit).toArray(),
      requested && ObjectId.isValid(requested)
        ? entries.findOne({ _id: new ObjectId(requested), workerId: worker._id, deletedAt: { $exists: false } }) : null,
    ]);
    const { entries: cards, nextCursor } = cardPage(records);
    if (linkedCard && !cards.some(card => card._id.equals(linkedCard._id))) cards.push(linkedCard);
    return NextResponse.json({
      worker: { id, name: worker.name, deleted: Boolean(worker.deletedAt) },
      fields: [],
      entries: (await refreshPolishHandoffTotals(store, cards, auth.user!._id!.toHexString())).map(serializePolishEntry),
      nextCursor,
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

    const karatError = validateJobCardKarat(body.karats);
    if (karatError) return NextResponse.json({ error: karatError }, { status: 400 });
    const karatUpdate = { karats: [body.karats[0] as number] };
    const emptyEdit = editing && Array.isArray(body.rows) && body.rows.length === 0;
    const parsed = emptyEdit ? { rows: [] } : parseFilingRows(body.rows);
    if (parsed && "error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const rows = parsed?.rows;
    if (!rows || rows.some(row => !["pieces", "item weight"].includes(row.fieldName.toLowerCase()))) {
      return NextResponse.json({ error: "Use only Pieces and Item weight for after-setting polish." }, { status: 400 });
    }
    for (const row of rows) row.fieldName = row.fieldName.toLowerCase() === "pieces" ? "Pieces" : "Item weight";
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
            throw new FilingSaveError("After setting polish worker not found.", 404);
          }

          const now = new Date();
          if (editing) {
            const selector = { _id: recordId, workerId, revision: body.revision, deletedAt: { $exists: false } };
            const existing = await entries.findOne(selector, { session });
            if (!existing) throw new FilingSaveError("This record changed elsewhere. Reload before editing again.", 409);
            if (existing.settingHandoff && (rows.some(row => row.side !== "received") || existing.karats?.[0] !== body.karats[0])) {
              throw new FilingSaveError("Edit Given details and purity on the linked Setting card.", 400);
            }
            if (!existing.settingHandoff && emptyEdit) throw new FilingSaveError("Enter at least one given or received field.", 400);
            const values = rows.length ? await resolveFilingRows(fields, rows, actor, now, session) : [];
            const updated = await entries.findOneAndUpdate(selector,
              { $set: { ...karatUpdate, values, updatedAt: now, updatedBy: actor }, $inc: { revision: 1 } },
              { session, returnDocument: "after" },
            );
            if (!updated) throw new FilingSaveError("This record changed elsewhere. Reload before editing again.", 409);
            return updated;
          }

          const values = await resolveFilingRows(fields, rows, actor, now, session);
          const numbering = await nextJobCardNumber(client.db("gopalamJewels"), "post-polish", session);
          const record = {
            ...numbering,
            _id: recordId,
            workerId,
            ...karatUpdate,
            date: now.toISOString().slice(0, 10),
            givenDate: "",
            receivedDate: "",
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
          ...serializePolishEntry(record),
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
    const { client, db, workers, entries } = await filingCollections();
    const workerId = new ObjectId(id);
    if (!await workers.findOne({ _id: workerId, stage: "polish", deletedAt: { $exists: false } })) {
      return NextResponse.json({ error: "Active After setting polish worker not found." }, { status: 404 });
    }
    const record = await client.withSession(session => session.withTransaction(async () => {
      const selector = { _id: new ObjectId(body.id), workerId, revision: body.revision, deletedAt: { $exists: !deleted } };
      const previous = await entries.findOne(selector, { session });
      if (!previous) return null;
      let settingHandoff = previous.settingHandoff;
      if (!deleted && settingHandoff) {
        const sources = settingHandoff.sources ?? [{
          sourceId: settingHandoff.sourceId, workerId: settingHandoff.workerId, code: settingHandoff.code,
        }];
        const sourceEntries = db.collection<SettingDocument>("managerGoldSettingEntries");
        const cards = await sourceEntries.find({
          _id: { $in: sources.map(source => new ObjectId(source.sourceId)) }, deletedAt: { $exists: false },
        }, { session }).toArray();
        const items = sources.flatMap(source => {
          const card = cards.find(card => card._id.toHexString() === source.sourceId);
          if (!card) return [];
          return settingItems(card).filter(item => item.sentToAfterSettingPolish && ("itemIds" in source
            ? source.itemIds.includes(item.itemId!) && item.postPolishCardId === body.id
            : !item.postPolishCardId && item.afterPolishWorkerId === id));
        });
        if (!items.length || items.length !== settingHandoff.itemCount) {
          throw new FilingSaveError("Some source items were removed or posted again. This older polish card cannot be restored.", 409);
        }
        if (cards.some(card => card.karats[0] !== previous.karats?.[0])) {
          throw new FilingSaveError("Source item purity changed. Post these items to a new polish card.", 409);
        }
        // Both reposting and restoring write source revisions, preventing overlap even in concurrent requests.
        for (const card of cards) await sourceEntries.updateOne({ _id: card._id }, { $inc: { revision: 1 } }, { session });
        settingHandoff = { ...settingHandoff, ...postedTotals(items), calculationVersion: SETTING_HANDOFF_CALCULATION_VERSION };
      }
      return entries.findOneAndUpdate(selector, deleted
        ? { $set: { deletedAt: new Date(), deletedBy: auth.user._id!.toHexString(), manuallyDeleted: true }, $inc: { revision: 1 } }
        : { $set: { ...(settingHandoff && { settingHandoff }), updatedAt: new Date(), updatedBy: auth.user._id!.toHexString() },
            $unset: { deletedAt: "", deletedBy: "", manuallyDeleted: "" }, $inc: { revision: 1 } },
        { returnDocument: "after", session });
    }, { timeoutMS: 10000 }));
    if (!record) return NextResponse.json({ error: "This job card changed elsewhere. Reload and try again." }, { status: 409 });
    return NextResponse.json(serializePolishEntry(record));
  } catch (error) {
    if (error instanceof FilingSaveError) return NextResponse.json({ error: error.message }, { status: error.status });
    return NextResponse.json({ error: deleted ? "Unable to delete the job card." : "Unable to restore the job card." }, { status: 503 });
  }
}
export const DELETE = (request: NextRequest, context: Context) => changeDeleted(request, context, true);
export const PATCH = (request: NextRequest, context: Context) => changeDeleted(request, context, false);
