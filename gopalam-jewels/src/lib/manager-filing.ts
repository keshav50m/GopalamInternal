import type { SettingHandoff } from "./manager-setting";

export type FilingField = { id: string; label: string };
export type FilingValue = {
  fieldId: string;
  label: string;
  given: string;
  received: string;
  givenSelected?: boolean;
  receivedSelected?: boolean;
  givenPosition?: number;
  receivedPosition?: number;
};
export type FilingEntry = { completed?: boolean; settingHandoff?: SettingHandoff; id: string; jobCardCode?: string; sequenceNumber?: number; karats?: number[]; date: string; givenDate?: string; receivedDate?: string; values: FilingValue[]; revision: number; createdAt: string; updatedAt: string };
export type FilingWorkerData = {
  worker: { id: string; name: string; deleted: boolean };
  fields: FilingField[];
  entries: FilingEntry[];
  hiddenFields?: string[];
  nextCursor: number | string | null;
};
export type FilingSide = "given" | "received";
export type FilingRow = { fieldName: string; value: string; side: FilingSide };
export const FILING_ROWS_PER_SIDE = 100;

export function parseFilingRows(input: unknown): { rows: FilingRow[] } | { error: string } {
  if (!Array.isArray(input) || input.length > FILING_ROWS_PER_SIDE * 2) {
    return { error: `Add up to ${FILING_ROWS_PER_SIDE} fields per side.` };
  }

  const rows: FilingRow[] = [];
  const namesBySide = { given: new Set<string>(), received: new Set<string>() };
  for (const row of input) {
    if (!row || (row.side !== "given" && row.side !== "received")) {
      return { error: "Choose whether each field was given or received." };
    }
    if (typeof row.fieldName !== "string" || typeof row.value !== "string") {
      return { error: "Enter a field name and value for each row." };
    }
    const fieldName = row.fieldName.trim().replace(/\s+/g, " ");
    const value = row.value.trim();
    if (!fieldName && !value) continue;
    if (!fieldName || !value) return { error: "Enter a field name and value for each row." };
    if (fieldName.length > 80 || value.length > 500) {
      return { error: "Use up to 80 characters for field names and 500 for values." };
    }

    const side: FilingSide = row.side;
    const names = namesBySide[side];
    const normalizedName = fieldName.toLowerCase();
    if (names.has(normalizedName)) return { error: `“${fieldName}” already appears on this side.` };
    if (names.size >= FILING_ROWS_PER_SIDE) return { error: `Add up to ${FILING_ROWS_PER_SIDE} fields per side.` };
    names.add(normalizedName);
    rows.push({ fieldName, value, side });
  }

  return rows.length ? { rows } : { error: "Enter at least one given or received field." };
}

export function validDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function validateFilingEntry(body: unknown): string | null {
  if (!body || typeof body !== "object") return "Provide a record.";
  const record = body as { date?: unknown; givenDate?: unknown; receivedDate?: unknown; values: FilingValue[] };
  const splitDates = "givenDate" in record || "receivedDate" in record;
  if (!splitDates && !validDate(record.date)) return "Choose a valid record date.";
  if (splitDates) {
    for (const date of [record.givenDate, record.receivedDate]) if (date !== "" && date !== undefined && !validDate(date)) return "Choose valid given and received dates.";
  }
  if (!Array.isArray(record.values) || !record.values.length || record.values.length > 100) return "Add between 1 and 100 fields.";
  const ids = new Set<string>();
  let hasValue = false;
  for (const row of record.values) {
    if (!row || typeof row.fieldId !== "string" || !/^[a-f0-9]{24}$/.test(row.fieldId) || ids.has(row.fieldId)) return "Each field must appear once.";
    ids.add(row.fieldId);
    for (const side of ["given", "received"] as const) {
      const selected = row[side === "given" ? "givenSelected" : "receivedSelected"];
      if (selected !== undefined && typeof selected !== "boolean") return "Invalid field selection.";
      if (selected === false && typeof row[side] === "string" && row[side].trim()) return "Removed fields cannot have values.";
    }
    for (const value of [row.given, row.received]) {
      if (typeof value !== "string" || value.length > 500) return "Field values must be text of up to 500 characters.";
      if (value.trim()) hasValue = true;
    }
  }
  if (splitDates && record.values.some(row => row.given.trim()) && !validDate(record.givenDate)) return "Choose the date given to the worker.";
  if (splitDates && record.values.some(row => row.received.trim()) && !validDate(record.receivedDate)) return "Choose the date received from the worker.";
  return hasValue ? null : "Enter at least one given or received value.";
}

export function validateJobCardKarat(value: unknown): string | null {
  if (!Array.isArray(value) || value.length === 0) {
    return "Select one purity: 9, 14, 18 or 22 Karat.";
  }
  if (value.length !== 1) {
    return "Select only one purity: 9, 14, 18 or 22 Karat.";
  }
  if (![9, 14, 18, 22].includes(value[0])) {
    return "Select one purity: 9, 14, 18 or 22 Karat.";
  }
  return null;
}

export function compareJobCardCompletion(a: FilingEntry, b: FilingEntry) {
  return Number(!!a.completed) - Number(!!b.completed);
}
