import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import clientPromise from "@/lib/mongodb";

const STAGES = ["filing", "polish", "setting"];
export async function GET(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response) return auth.response;
  try {
    const db = (await clientPromise).db("gopalamJewels");
    const includeDeleted = request.nextUrl.searchParams.get("includeDeleted") === "1";
    const filter = includeDeleted ? {} : { deletedAt: { $exists: false } };
    const workers = await db.collection("managerGoldWorkers").find(filter).sort({ name: 1 }).toArray();
    return NextResponse.json(workers.map(worker => ({
      id: worker._id.toHexString(),
      name: worker.name,
      stage: worker.stage,
      deleted: Boolean(worker.deletedAt),
    })), { headers: { "Cache-Control": "no-store" } });
  } catch { return NextResponse.json({ error: "Unable to load workers." }, { status: 503 }); }
}
export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  try {
    const body = await request.json();
    const name = typeof body?.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (!name || name.length > 80 || !STAGES.includes(body?.stage)) return NextResponse.json({ error: "Enter a worker name of up to 80 characters and a valid section." }, { status: 400 });
    const workers = (await clientPromise).db("gopalamJewels").collection("managerGoldWorkers");
    await workers.createIndex({ stage: 1, normalizedName: 1 }, { unique: true });
    const normalizedName = name.toLowerCase();
    const existing = await workers.findOne({ stage: body.stage, normalizedName });
    if (existing?.deletedAt) {
      return NextResponse.json({ error: "This worker is in Deleted workers. Restore them to use the same name." }, { status: 409 });
    }
    const result = await workers.insertOne({ name, normalizedName, stage: body.stage, createdAt: new Date(), createdBy: auth.user._id!.toHexString() });
    return NextResponse.json({ id: result.insertedId.toHexString(), name, stage: body.stage, deleted: false }, { status: 201 });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return NextResponse.json({ error: "This worker already exists in this section." }, { status: 409 });
    return NextResponse.json({ error: "Unable to add the worker." }, { status: 503 });
  }
}
