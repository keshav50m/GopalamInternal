import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { filingCollections } from "@/lib/manager-filing-store";
import { filingCollections as preCollections } from "@/lib/manager-pre-polish-store";
import { filingCollections as postCollections } from "@/lib/manager-post-polish-store";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!ObjectId.isValid(id) || !body || typeof body.id !== "string" || !ObjectId.isValid(body.id)
    || !Number.isSafeInteger(body.revision) || body.revision < 1 || typeof body.completed !== "boolean"
    || !["filing", "pre-polish", "post-polish"].includes(body.stage)) {
    return NextResponse.json({ error: "Invalid completion update." }, { status: 400 });
  }
  try {
    const store = await (body.stage === "filing" ? filingCollections() : body.stage === "pre-polish" ? preCollections() : postCollections());
    const result = await store.client.withSession(session => session.withTransaction(async () => {
      const workerId = new ObjectId(id);
      const worker = await store.workers.updateOne({ _id: workerId, stage: body.stage === "filing" ? "filing" : "polish", deletedAt: { $exists: false } }, { $inc: { filingWriteVersion: 1 } }, { session });
      if (!worker.matchedCount) return null;
      const updatedAt = new Date();
      const updated = await store.entries.updateOne({ _id: new ObjectId(body.id), workerId, revision: body.revision, deletedAt: { $exists: false } }, {
        $set: { completed: body.completed, updatedAt, updatedBy: auth.user!._id!.toHexString() }, $inc: { revision: 1 },
      }, { session });
      return updated.matchedCount ? { revision: body.revision + 1, updatedAt: updatedAt.toISOString() } : null;
    }));
    return result ? NextResponse.json(result) : NextResponse.json({ error: "Job card changed or is unavailable. Reload and try again." }, { status: 409 });
  } catch {
    return NextResponse.json({ error: "Unable to save completion." }, { status: 500 });
  }
}
