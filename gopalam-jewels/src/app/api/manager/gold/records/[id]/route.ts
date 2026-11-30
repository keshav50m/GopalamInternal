import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { validateGoldRecord } from "@/lib/manager-gold";
import { cleanRecord, goldCollections, serializeRecord } from "@/lib/manager-gold-store";
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const { id } = await params;
    if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid record identifier." }, { status: 400 });
    const body = await request.json();
    const error = validateGoldRecord(body);
    if (error || !Number.isSafeInteger(body.revision) || body.revision < 1) return NextResponse.json({ error: error || "Invalid record revision." }, { status: 400 });
    const { records } = await goldCollections();
    const record = await records.findOneAndUpdate({ _id: new ObjectId(id), revision: body.revision }, { $set: { ...cleanRecord(body), updatedAt: new Date(), updatedBy: auth.user._id!.toHexString() }, $inc: { revision: 1 } }, { returnDocument: "after" });
    if (!record) return NextResponse.json({ error: "This record changed elsewhere. Reload the workspace before editing again." }, { status: 409 });
    return NextResponse.json(serializeRecord(record));
  } catch { return NextResponse.json({ error: "Unable to update this manufacturing record." }, { status: 503 }); }
}
