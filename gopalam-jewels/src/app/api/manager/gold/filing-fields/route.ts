import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { filingCollections } from "@/lib/manager-filing-store";
export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const body = await request.json();
    const label = typeof body?.label === "string" ? body.label.trim().replace(/\s+/g, " ") : "";
    if (!label || label.length > 80) return NextResponse.json({ error: "Enter a field name of up to 80 characters." }, { status: 400 });
    const { fields } = await filingCollections();
    const result = await fields.insertOne({ label, normalizedLabel: label.toLowerCase(), createdAt: new Date(), createdBy: auth.user._id!.toHexString() });
    return NextResponse.json({ id: result.insertedId.toHexString(), label }, { status: 201 });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return NextResponse.json({ error: "This field already exists. Reopen the worker to load the latest fields." }, { status: 409 });
    return NextResponse.json({ error: "Unable to add the field." }, { status: 503 });
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const body = await request.json().catch(() => null);
    const label = typeof body?.label === "string" ? body.label.trim().replace(/\s+/g, " ") : "";
    if (!label || label.length > 80) return NextResponse.json({ error: "Invalid field name." }, { status: 400 });
    const { fields } = await filingCollections();
    const normalizedLabel = label.toLowerCase();
    await fields.updateOne({ normalizedLabel }, {
      $set: { dropdownHiddenAt: new Date() },
      $setOnInsert: { label, normalizedLabel, createdAt: new Date(), createdBy: auth.user._id!.toHexString() },
    }, { upsert: true });
    return NextResponse.json({ normalizedLabel });
  } catch {
    return NextResponse.json({ error: "Unable to remove the field from the dropdown." }, { status: 503 });
  }
}
