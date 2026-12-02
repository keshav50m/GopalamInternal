import clientPromise from "@/lib/mongodb";
import type { BalanceDocument } from "@/lib/manager-gold-store";
import type { GoldWorker, GoldWorkspaceOverview } from "@/lib/manager-gold";

/** The worker workspace needs the balance and roster, not the legacy manufacturing history. */
export async function loadGoldWorkspaceOverview(): Promise<GoldWorkspaceOverview> {
  const db = (await clientPromise).db("gopalamJewels");
  const [balance, workers] = await Promise.all([
    db.collection<BalanceDocument>("managerGoldBalances").findOne({ key: "opening" }, { projection: { value: 1, revision: 1 } }),
    db.collection<{ name: string; stage: GoldWorker["stage"]; deletedAt?: Date }>("managerGoldWorkers")
      .find({}, { projection: { name: 1, stage: 1, deletedAt: 1 } }).sort({ name: 1 }).toArray(),
  ]);
  return {
    openingBalance: balance?.value ?? "", balanceRevision: balance?.revision ?? 0,
    workers: workers.map(worker => ({ id: worker._id.toHexString(), name: worker.name, stage: worker.stage, deleted: Boolean(worker.deletedAt) })),
  };
}
