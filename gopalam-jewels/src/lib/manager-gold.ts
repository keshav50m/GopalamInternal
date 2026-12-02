/** Manufacturing structure only. Weight-loss and balance formulas are intentionally pending. */
export const GOLD_STAGES = ["Filing", "Polish", "Setting", "Final polish"] as const;
export type WorkerEntry = { id: string; worker: string; issued: string; returned: string };
export type GoldStage = { workers: WorkerEntry[] };
export type GoldRecordInput = { reference: string; received: string; stages: GoldStage[] };
export type GoldRecord = GoldRecordInput & { id: string; revision: number; updatedAt: string };
export type GoldWorkspace = { openingBalance: string; balanceRevision: number; records: GoldRecord[] };
export const EMPTY_GOLD_WORKSPACE: GoldWorkspace = { openingBalance: "", balanceRevision: 0, records: [] };

export function milligrams(value: unknown): number | null {
  if (typeof value !== "string" || !/^\d{1,9}(?:\.\d{1,3})?$/.test(value.trim())) return null;
  const [whole, fraction = ""] = value.trim().split(".");
  return Number(whole) * 1000 + Number(fraction.padEnd(3, "0"));
}
export const formatGrams = (value: string) => {
  const amount = milligrams(value);
  return amount === null ? "—" : (amount / 1000).toFixed(3);
};
export function validateGoldRecord(value: unknown): string | null {
  if (!value || typeof value !== "object") return "Provide a manufacturing record.";
  const record = value as GoldRecordInput;
  if (typeof record.reference !== "string" || !record.reference.trim() || record.reference.trim().length > 80) return "Enter a record reference of up to 80 characters.";
  if (milligrams(record.received) === null || milligrams(record.received) === 0) return "Received gold must be greater than zero, with up to 3 decimal places.";
  if (!Array.isArray(record.stages) || record.stages.length !== GOLD_STAGES.length) return "Provide the four manufacturing stages.";
  const ids = new Set<string>();
  for (const stage of record.stages) {
    if (!stage || !Array.isArray(stage.workers) || stage.workers.length > 50) return "Each stage supports up to 50 worker entries.";
    for (const entry of stage.workers) {
      if (!entry || typeof entry.id !== "string" || !/^[a-zA-Z0-9-]{1,64}$/.test(entry.id) || ids.has(entry.id)) return "Worker entries must have unique identifiers.";
      ids.add(entry.id);
      if (typeof entry.worker !== "string" || !entry.worker.trim() || entry.worker.trim().length > 80) return "Enter a worker name of up to 80 characters for every entry.";
      for (const amount of [entry.issued, entry.returned]) {
        if (amount !== "" && milligrams(amount) === null) return "Weights must be zero or greater, with up to 3 decimal places.";
      }
      if (entry.returned !== "" && entry.issued === "") return "Enter the weight issued before recording a return.";
    }
  }
  return null;
}

/** Add whole milligrams, avoiding floating point rounding of gram balances. */
export function addGoldBalance(current: string, amount: string): string | null {
  const existing = current === "" ? 0 : milligrams(current);
  const addition = milligrams(amount);
  if (existing === null || addition === null || addition <= 0) return null;
  const total = existing + addition;
  if (total > 999999999999) return null;
  return `${Math.floor(total / 1000)}.${String(total % 1000).padStart(3, "0")}`;
}

export type GoldWorker = { id: string; name: string; stage: "filing" | "polish" | "setting"; deleted: boolean };
export type GoldWorkspaceOverview = { openingBalance: string; balanceRevision: number; workers: GoldWorker[] };
