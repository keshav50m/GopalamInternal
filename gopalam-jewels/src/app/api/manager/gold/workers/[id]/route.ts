import { ObjectId } from "mongodb";
import { NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import clientPromise from "@/lib/mongodb";

type Context = { params: Promise<{ id: string }> };

async function setDeleted({ params }: Context, deleted: boolean) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;

  const { id } = await params;
  if (!ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid worker." }, { status: 400 });
  }

  try {
    const workers = (await clientPromise).db("gopalamJewels").collection("managerGoldWorkers");
    const workerId = new ObjectId(id);
    const update = deleted
      ? { $set: { deletedAt: new Date(), deletedBy: auth.user._id!.toHexString() } }
      : { $unset: { deletedAt: "", deletedBy: "" } };
    const changed = await workers.findOneAndUpdate(
      { _id: workerId, deletedAt: { $exists: !deleted } },
      update,
      { returnDocument: "after" },
    );
    const worker = changed ?? await workers.findOne({ _id: workerId });
    if (!worker) return NextResponse.json({ error: "Worker not found." }, { status: 404 });

    return NextResponse.json({ id, name: worker.name, stage: worker.stage, deleted: Boolean(worker.deletedAt) });
  } catch {
    return NextResponse.json({ error: deleted ? "Unable to delete the worker." : "Unable to restore the worker." }, { status: 503 });
  }
}

export function DELETE(_request: Request, context: Context) {
  return setDeleted(context, true);
}

export function PATCH(_request: Request, context: Context) {
  return setDeleted(context, false);
}
