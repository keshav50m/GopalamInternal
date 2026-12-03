import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { settingCollections } from "@/lib/manager-setting-store";
import { settingItems } from "@/lib/manager-setting";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  const { id } = await params;
  const body = await request.json().catch(() => null);
  if (!ObjectId.isValid(id) || !body || typeof body.id !== "string" || !ObjectId.isValid(body.id)
    || !Number.isSafeInteger(body.revision) || body.revision < 1 || typeof body.itemId !== "string" || typeof body.completed !== "boolean") {
    return NextResponse.json({ error: "Invalid completion update." }, { status: 400 });
  }
  try {
    const { client, entries, workers } = await settingCollections();
    const result = await client.withSession(session => session.withTransaction(async () => {
      const workerId = new ObjectId(id);
      const worker = await workers.updateOne({ _id: workerId, stage: "setting", deletedAt: { $exists: false } }, { $inc: { settingWriteVersion: 1 } }, { session });
      if (!worker.matchedCount) return null;
      const filter = { _id: new ObjectId(body.id), workerId, revision: body.revision, deletedAt: { $exists: false } };
      const card = await entries.findOne(filter, { session });
      if (!card) return null;
      const items = settingItems(card);
      if (!items.some(item => item.itemId === body.itemId)) return null;
      const updatedAt = new Date();
      await entries.updateOne(filter, { $set: { items: items.map(item => item.itemId === body.itemId ? { ...item, completed: body.completed } : item), updatedAt, updatedBy: auth.user!._id!.toHexString() }, $inc: { revision: 1 } }, { session });
      return { revision: card.revision + 1, updatedAt: updatedAt.toISOString() };
    }));
    return result ? NextResponse.json(result) : NextResponse.json({ error: "Job card changed or is unavailable. Reload and try again." }, { status: 409 });
  } catch {
    return NextResponse.json({ error: "Unable to save completion." }, { status: 500 });
  }
}
