import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { milligrams, addGoldBalance } from "@/lib/manager-gold";
import { goldCollections } from "@/lib/manager-gold-store";
export async function PUT(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const body = await request.json();
    const amount = milligrams(body.amount);
    if (amount === null || amount <= 0 || !Number.isSafeInteger(body.revision) || body.revision < 0) return NextResponse.json({ error: "Enter a positive amount to add with up to 3 decimal places." }, { status: 400 });
    const { balances } = await goldCollections();
    const current = await balances.findOne({ key: "opening" });
    if ((current?.revision ?? 0) !== body.revision) return NextResponse.json({ error: "The balance changed elsewhere. Reload before adding again." }, { status: 409 });
    const value = addGoldBalance(current?.value ?? "", body.amount);
    if (value === null) return NextResponse.json({ error: "The resulting balance is too large." }, { status: 400 });
    const updatedAt = new Date();
    const updatedBy = auth.user._id!.toHexString();
    if (body.revision === 0) {
      try { await balances.insertOne({ key: "opening", value, revision: 1, updatedAt, updatedBy }); }
      catch (error) { if ((error as { code?: number }).code === 11000) return NextResponse.json({ error: "The balance changed elsewhere. Reload before adding again." }, { status: 409 }); throw error; }
    } else {
      const result = await balances.updateOne({ key: "opening", revision: body.revision }, { $set: { value, updatedAt, updatedBy }, $inc: { revision: 1 } });
      if (!result.matchedCount) return NextResponse.json({ error: "The balance changed elsewhere. Reload before adding again." }, { status: 409 });
    }
    return NextResponse.json({ openingBalance: value, balanceRevision: body.revision + 1 });
  } catch { return NextResponse.json({ error: "Unable to save the opening balance." }, { status: 503 }); }
}
