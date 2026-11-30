export type SettingMaterial = { weight: string; pieces: string; barcode: string };
export type SettingSide = {
  item: string;
  sku: { name: string; count: string };
  count: string;
  grossWeight: string;
  colorStones: SettingMaterial[];
  diamonds: SettingMaterial[];
  scrap: string;
};
export type SettingItem = { given: SettingSide; received: SettingSide };
export type SettingCardInput = { items: SettingItem[]; karats: number[] };
export type SettingCard = SettingCardInput & {
  id: string;
  jobCardCode: string;
  sequenceNumber: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
export const blankSettingMaterial = (): SettingMaterial => ({ weight: "", pieces: "", barcode: "" });
export function blankSettingSide(): SettingSide {
  return { item: "", sku: { name: "", count: "" }, count: "", grossWeight: "", colorStones: [blankSettingMaterial()], diamonds: [blankSettingMaterial()], scrap: "" };
}
export const blankSettingItem = (): SettingItem => ({ given: blankSettingSide(), received: blankSettingSide() });

/** Older single-item cards and material rows without barcodes remain readable. */
export function settingItems(card: { items?: SettingItem[]; given?: SettingSide; received?: SettingSide }): SettingItem[] {
  const items = card.items ?? [{ given: card.given ?? blankSettingSide(), received: card.received ?? blankSettingSide() }];
  return items.map(item => {
    const normalize = (side: SettingSide): SettingSide => ({
      ...side,
      colorStones: side.colorStones.map(row => ({ ...row, barcode: row.barcode ?? "" })),
      diamonds: side.diamonds.map(row => ({ ...row, barcode: row.barcode ?? "" })),
    });
    return { given: normalize(item.given), received: normalize(item.received) };
  });
}

function validNumber(value: unknown, integer: boolean) {
  return typeof value === "string" && (value.trim() === "" || (integer ? /^\d{1,9}$/ : /^(?:\d{1,9}(?:\.\d{1,6})?|\.\d{1,6})$/).test(value.trim()));
}
function parseSide(input: unknown, side: "given" | "received"): { data: SettingSide; hasValue: boolean } | { error: string } {
  if (!input || typeof input !== "object") return { error: "Provide Given and Received details for every item." };
  const value = input as SettingSide;
  if (typeof value.item !== "string" || value.item.length > 120 || !value.sku || typeof value.sku.name !== "string" || value.sku.name.length > 120) return { error: "Enter Item and SKU name using up to 120 characters." };
  if (!validNumber(value.count, true) || !validNumber(value.sku.count, true)) return { error: "Counts must be whole numbers of zero or more." };
  if (!validNumber(value.grossWeight, false) || !validNumber(value.scrap, false)) return { error: "Weights must be zero or more, using up to 6 decimal places." };
  if (side === "given" && value.scrap.trim()) return { error: "Scrap belongs in Received from worker." };
  const clean: SettingSide = { item: value.item.trim(), sku: { name: value.sku.name.trim(), count: value.sku.count.trim() }, count: value.count.trim(), grossWeight: value.grossWeight.trim(), scrap: value.scrap.trim(), colorStones: [], diamonds: [] };
  for (const group of ["colorStones", "diamonds"] as const) {
    if (!Array.isArray(value[group]) || value[group].length > 100) return { error: "Add up to 100 rows per material group." };
    for (const row of value[group]) {
      if (!row || !validNumber(row.weight, false) || !validNumber(row.pieces, true)) return { error: "Material rows need a valid weight and whole-number pieces." };
      if (row.barcode !== undefined && (typeof row.barcode !== "string" || row.barcode.length > 120)) return { error: "Use up to 120 characters for a barcode." };
      const barcode = row.barcode?.trim() ?? "";
      if (row.weight.trim() || row.pieces.trim() || barcode) clean[group].push({ weight: row.weight.trim(), pieces: row.pieces.trim(), barcode });
    }
  }
  const hasValue = Boolean(clean.item || clean.sku.name || clean.sku.count || clean.count || clean.grossWeight || clean.scrap || clean.colorStones.length || clean.diamonds.length);
  return { data: clean, hasValue };
}

export function parseSettingCard(input: unknown): { data: SettingCardInput } | { error: string } {
  if (!input || typeof input !== "object") return { error: "Provide a setting job card." };
  const body = input as SettingCardInput & Partial<SettingItem>;
  if (!Array.isArray(body.karats) || body.karats.length !== 1 || ![14, 18].includes(body.karats[0])) return { error: "Select exactly one purity: 14 Karat or 18 Karat." };
  const items = body.items === undefined ? [{ given: body.given, received: body.received }] : body.items;
  if (!Array.isArray(items) || !items.length || items.length > 100) return { error: "Add between 1 and 100 items per job card." };
  const cleaned: SettingItem[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") return { error: "Invalid item details." };
    const given = parseSide(item.given, "given");
    if ("error" in given) return given;
    const received = parseSide(item.received, "received");
    if ("error" in received) return received;
    if (given.hasValue || received.hasValue) cleaned.push({ given: given.data, received: received.data });
  }
  return cleaned.length ? { data: { items: cleaned, karats: [body.karats[0]] } } : { error: "Enter at least one given or received detail." };
}
