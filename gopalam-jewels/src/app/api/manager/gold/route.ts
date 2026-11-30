import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { goldCollections, serializeRecord } from "@/lib/manager-gold-store";
export async function GET() {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;
  try {
    const { records, balances } = await goldCollections();
    const [balance, rows] = await Promise.all([balances.findOne({ key: "opening" }), records.find({}).sort({ updatedAt: -1 }).toArray()]);
    return NextResponse.json({ openingBalance: balance?.value ?? "", balanceRevision: balance?.revision ?? 0, records: rows.map(serializeRecord) }, { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Unable to load gold manufacturing records." }, { status: 503 }); }
}
