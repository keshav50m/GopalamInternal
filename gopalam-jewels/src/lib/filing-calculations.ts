export type CalculationRow = { side: "given" | "received"; fieldName: string; value: string };

export function filingTotals(rows: CalculationRow[], { prePolish = false }: { prePolish?: boolean } = {}) {
  const sums = { given: 0, received: 0 };
  const invalid = new Set<"given" | "received">();
  for (const row of rows) {
    if (row.fieldName.trim().toLowerCase() === "pieces" || !row.value.trim()) continue;
    const weight = weightUnits(row.value);
    if (weight === null) {
      invalid.add(row.side);
      continue;
    }
    const adjusted = prePolish && row.side === "received" && row.fieldName.trim().replace(/\s+/g, " ").toLowerCase() === "item weight";
    sums[row.side] += adjusted ? Math.round(weight * 101 / 100) : weight;
  }
  const given = invalid.has("given") ? null : sums.given / 1e6;
  const received = invalid.has("received") ? null : sums.received / 1e6;
  const wastage = given === null || received === null ? null : (sums.given - sums.received) / 1e6;
  return { given, received, pending: wastage, wastage, percent: wastage === null || received === null || received === 0 ? null : wastage / received * 100 };
}

function weightUnits(value: string): number | null {
  const match = value.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:g|gm|grams?)?$/i);
  const amount = match ? Number(match[1]) : NaN;
  return Number.isFinite(amount) && Math.abs(amount) <= 1e9 ? Math.round(amount * 1e6) : null;
}

export function polishWeightBonus(value: string): number | null {
  if (!value.trim()) return 0;
  const weight = weightUnits(value);
  return weight === null ? null : Math.round(weight / 100) / 1e6;
}
