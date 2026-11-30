import { ObjectId, type UpdateFilter } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { nextJobCardNumber } from "@/lib/jobCardSequence";
import { parseSettingCard } from "@/lib/manager-setting";
import { serializeSettingCard, settingCollections, type SettingDocument } from "@/lib/manager-setting-store";

type Context = { params: Promise<{ id: string }> };
export async function GET(_request: NextRequest, { params }: Context) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid worker." }, { status: 400 });
  try {
    const { workers, entries } = await settingCollections();
    const worker = await workers.findOne({ _id: new ObjectId(id), stage: "setting" });
    if (!worker) return NextResponse.json({ error: "Setting worker not found." }, { status: 404 });
    const cards = await entries.find({ workerId: worker._id, deletedAt: { $exists: false } }).sort({ createdAt: -1 }).toArray();
    return NextResponse.json({ worker: { id, name: worker.name, deleted: Boolean(worker.deletedAt) }, entries: cards.map(serializeSettingCard) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Unable to load setting job cards." }, { status: 503 }); }
}
class SettingError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
async function mutate(request: NextRequest, { params }: Context, action: "create" | "edit" | "delete" | "restore") {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!ObjectId.isValid(id) || !body || typeof body !== "object") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    if (action !== "create" && (typeof body.id !== "string" || !ObjectId.isValid(body.id) || !Number.isSafeInteger(body.revision) || body.revision < 1)) return NextResponse.json({ error: "Invalid job card revision." }, { status: 400 });
    const parsed = action === "create" || action === "edit" ? parseSettingCard(body) : null;
    if (parsed && "error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    const { client, db, workers, entries } = await settingCollections();
    const workerId = new ObjectId(id);
    const actor = auth.user._id!.toHexString();
    const record = await client.withSession(session => session.withTransaction(async () => {
      const worker = await workers.updateOne({ _id: workerId, stage: "setting", deletedAt: { $exists: false } }, { $inc: { settingWriteVersion: 1 } }, { session });
      if (!worker.matchedCount) throw new SettingError("Active setting worker not found.", 404);
      const now = new Date();
      const data = parsed && "data" in parsed ? parsed.data : null;
      if (action === "create" && data) {
        const numbering = await nextJobCardNumber(db, "setting", session);
        const card = { ...data, ...numbering, _id: new ObjectId(), workerId, revision: 1, createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor };
        await entries.insertOne(card, { session });
        return card;
      }
      const update: UpdateFilter<SettingDocument> = action === "edit" && data
        ? { $set: { ...data, updatedAt: now, updatedBy: actor }, $inc: { revision: 1 } }
        : action === "delete"
          ? { $set: { deletedAt: now, deletedBy: actor }, $inc: { revision: 1 } }
          : { $unset: { deletedAt: "", deletedBy: "" }, $inc: { revision: 1 } };
      const card = await entries.findOneAndUpdate({ _id: new ObjectId(body.id), workerId, revision: body.revision, deletedAt: { $exists: action === "restore" } }, update, { session, returnDocument: "after" });
      if (!card) throw new SettingError("This job card changed elsewhere. Reload and try again.", 409);
      return card;
    }));
    return NextResponse.json(serializeSettingCard(record), { status: action === "create" ? 201 : 200 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof SettingError ? error.message : "Unable to update the setting job card." }, { status: error instanceof SettingError ? error.status : 503 });
  }
}
export const POST = (request: NextRequest, context: Context) => mutate(request, context, "create");
export const PUT = (request: NextRequest, context: Context) => mutate(request, context, "edit");
export const DELETE = (request: NextRequest, context: Context) => mutate(request, context, "delete");
export const PATCH = (request: NextRequest, context: Context) => mutate(request, context, "restore");
