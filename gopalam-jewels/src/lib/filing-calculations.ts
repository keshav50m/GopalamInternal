export type CalculationRow = { side: "given" | "received"; fieldName: string; value: string };

export function filingTotals(rows: CalculationRow[]) {
  const sums = { given: 0, received: 0 };
  const invalid = new Set<"given" | "received">();
  for (const row of rows) {
    if (row.fieldName.trim().toLowerCase() === "pieces" || !row.value.trim()) continue;
    const match = row.value.trim().match(/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(?:g|gm|grams?)?$/i);
    const amount = match ? Number(match[1]) : NaN;
    if (!Number.isFinite(amount) || Math.abs(amount) > 1e9) {
      invalid.add(row.side);
      continue;
    }
    sums[row.side] += Math.round(amount * 1e6);
  }
  const given = invalid.has("given") ? null : sums.given / 1e6;
  const received = invalid.has("received") ? null : sums.received / 1e6;
  const wastage = given === null || received === null ? null : (sums.given - sums.received) / 1e6;
  return { given, received, wastage, percent: wastage === null || received === null || received === 0 ? null : wastage / received * 100 };
}
