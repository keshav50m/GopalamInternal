import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { validateGoldRecord } from "@/lib/manager-gold";
import { cleanRecord, goldCollections, serializeRecord } from "@/lib/manager-gold-store";
export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const body = await request.json();
    const error = validateGoldRecord(body);
    if (error) return NextResponse.json({ error }, { status: 400 });
    const now = new Date();
    const record = { ...cleanRecord(body), revision: 1, createdAt: now, updatedAt: now, createdBy: auth.user._id!.toHexString(), updatedBy: auth.user._id!.toHexString() };
    const { records } = await goldCollections();
    const result = await records.insertOne(record);
    return NextResponse.json(serializeRecord({ ...record, _id: result.insertedId }), { status: 201 });
  } catch { return NextResponse.json({ error: "Unable to save this manufacturing record." }, { status: 503 }); }
}
