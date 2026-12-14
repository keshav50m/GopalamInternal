export type SettingMaterial = { weight: string; pieces: string; barcode: string; name: string; size: string };
export type SettingSide = {
  item: string;
  sku: { name: string; count: string };
  count: string;
  grossWeight: string;
  colorStones: SettingMaterial[];
  diamonds: SettingMaterial[];
  scrap: string;
};
export type SettingReceipt = {
  receiptId: string; received: SettingSide; allocatedColorStoneWeight: string; allocatedDiamondWeight: string;
  sentToAfterSettingPolish: boolean; afterPolishWorkerId?: string; postPolishCardId?: string;
  createdAt?: string; createdBy?: string; updatedAt?: string; updatedBy?: string; postedAt?: string; postedBy?: string;
};
export type SettingItem = { imageId?: string; receivedWeightMode?: boolean; receiptCreatedAt?: string; receiptCreatedBy?: string; receiptUpdatedAt?: string; receiptUpdatedBy?: string; postedAt?: string; postedBy?: string; receipts?: SettingReceipt[]; allocatedColorStoneWeight?: string; allocatedDiamondWeight?: string; completed?: boolean; itemId?: string; postPolishCardId?: string; given: SettingSide; received: SettingSide; sentToAfterSettingPolish: boolean; afterPolishWorkerId?: string };
export type SettingCardInput = { items: SettingItem[]; karats: number[]; afterPolishWorkerId?: string };
export type PolishCardLink = { id: string; workerId: string; code: string };
export type SettingPostingUpdate = {
  id: string; revision: number; updatedAt: string; link: PolishCardLink; itemIds: string[]; repostableItemIds: string[];
};
export type SettingSource = { receiptLabels?: string[]; sourceId: string; workerId: string; code: string; itemIds: string[] };
export const SETTING_HANDOFF_CALCULATION_VERSION = 4;
export type SettingHandoff = { sources?: SettingSource[]; calculationVersion?: number;
  sourceId: string; workerId: string; code: string;
  itemCount: number; skuCount?: number; grossWeight: string; colorStoneWeight: string; diamondWeight: string;
};
export type SettingCard = SettingCardInput & {
  id: string;
  polishLinks?: PolishCardLink[];
  /** Derived from deleted destination cards; never accepted as saved input. */
  repostableItemIds?: string[];
  jobCardCode: string;
  sequenceNumber: number;
  revision: number;
  createdAt: string;
  updatedAt: string;
};
/** Apply the small posting response without replacing already loaded material data. */
export function applySettingPostingUpdate(card: SettingCard, update: SettingPostingUpdate): SettingCard {
  return {
    ...card, revision: update.revision, updatedAt: update.updatedAt, repostableItemIds: update.repostableItemIds,
    polishLinks: [...(card.polishLinks ?? []), update.link],
    items: updateReceiptPosting(card.items, update.itemIds, update.link),
  };
}

export const blankSettingMaterial = (): SettingMaterial => ({ weight: "", pieces: "", barcode: "", name: "", size: "" });
export function blankSettingSide(): SettingSide {
  return { item: "", sku: { name: "", count: "" }, count: "", grossWeight: "", colorStones: [blankSettingMaterial()], diamonds: [blankSettingMaterial()], scrap: "" };
}
export const blankSettingItem = (): SettingItem => ({ itemId: crypto.randomUUID(), given: blankSettingSide(), received: blankSettingSide(), sentToAfterSettingPolish: false });

/** Older single-item cards and material rows without newer attributes remain readable. */
export function settingItems(card: { items?: SettingItem[]; given?: SettingSide; received?: SettingSide }): SettingItem[] {
  const items = card.items ?? [{ given: card.given ?? blankSettingSide(), received: card.received ?? blankSettingSide(), sentToAfterSettingPolish: false, afterPolishWorkerId: undefined, itemId: undefined, postPolishCardId: undefined }];
  return items.map((item, index) => {
    const normalize = (side: SettingSide): SettingSide => ({
      ...side,
      colorStones: side.colorStones.map(row => ({ ...row, barcode: row.barcode ?? "", name: row.name ?? "", size: row.size ?? "" })),
      diamonds: side.diamonds.map(row => ({ ...row, barcode: row.barcode ?? "", name: row.name ?? "", size: row.size ?? "" })),
    });
    return { imageId: item.imageId, receivedWeightMode: item.receivedWeightMode, receiptCreatedAt: item.receiptCreatedAt, receiptCreatedBy: item.receiptCreatedBy, receiptUpdatedAt: item.receiptUpdatedAt, receiptUpdatedBy: item.receiptUpdatedBy, postedAt: item.postedAt, postedBy: item.postedBy, ...(item.receipts && { receipts: item.receipts.map(receipt => ({ ...receipt, received: normalize(receipt.received) })) }), ...(item.allocatedColorStoneWeight !== undefined && { allocatedColorStoneWeight: item.allocatedColorStoneWeight }), ...(item.allocatedDiamondWeight !== undefined && { allocatedDiamondWeight: item.allocatedDiamondWeight }), completed: item.completed ?? false, itemId: item.itemId ?? `legacy-${index}`, ...(item.postPolishCardId && { postPolishCardId: item.postPolishCardId }), given: normalize(item.given), received: normalize(item.received), sentToAfterSettingPolish: item.sentToAfterSettingPolish ?? false, ...(item.afterPolishWorkerId && { afterPolishWorkerId: item.afterPolishWorkerId }) };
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
      if (row.name !== undefined && (typeof row.name !== "string" || row.name.length > 120)) return { error: "Use up to 120 characters for a material name." };
      if (row.size !== undefined && (typeof row.size !== "string" || row.size.length > 40)) return { error: "Use up to 40 characters for a material size." };
      const barcode = row.barcode?.trim() ?? "";
      const name = row.name?.trim() ?? "";
      const size = row.size?.trim() ?? "";
      if (row.weight.trim() || row.pieces.trim() || barcode || name || size) clean[group].push({ weight: row.weight.trim(), pieces: row.pieces.trim(), barcode, name, size });
    }
  }
  const hasValue = Boolean(clean.item || clean.sku.name || clean.sku.count || clean.count || clean.grossWeight || clean.scrap || clean.colorStones.length || clean.diamonds.length);
  return { data: clean, hasValue };
}

export function parseSettingCard(input: unknown): { data: SettingCardInput } | { error: string } {
  if (!input || typeof input !== "object") return { error: "Provide a setting job card." };
  const body = input as SettingCardInput & Partial<SettingItem>;
  if (!Array.isArray(body.karats) || body.karats.length !== 1 || ![9, 14, 18, 22].includes(body.karats[0])) return { error: "Select exactly one purity: 9, 14, 18 or 22 Karat." };
  if (body.afterPolishWorkerId !== undefined && (typeof body.afterPolishWorkerId !== "string" || !/^[a-f0-9]{24}$/.test(body.afterPolishWorkerId))) {
    return { error: "Choose a valid After setting polish worker." };
  }
  const items = body.items === undefined ? [{ imageId: body.imageId, receivedWeightMode: body.receivedWeightMode, receipts: body.receipts, allocatedColorStoneWeight: body.allocatedColorStoneWeight, allocatedDiamondWeight: body.allocatedDiamondWeight, completed: body.completed, given: body.given, received: body.received, sentToAfterSettingPolish: body.sentToAfterSettingPolish, afterPolishWorkerId: body.afterPolishWorkerId, itemId: body.itemId, postPolishCardId: body.postPolishCardId }] : body.items;
  if (!Array.isArray(items) || !items.length || items.length > 100) return { error: "Add between 1 and 100 items per job card." };
  const cleaned: SettingItem[] = [];
  const ids = new Set<string>();
  let receiptCount = 0;
  for (const [index, item] of items.entries()) {
    if (!item || typeof item !== "object") return { error: "Invalid item details." };
    if (item.sentToAfterSettingPolish !== undefined && typeof item.sentToAfterSettingPolish !== "boolean") return { error: "After setting polish status must be checked or unchecked." };
    if (item.afterPolishWorkerId !== undefined && (typeof item.afterPolishWorkerId !== "string" || !/^[a-f0-9]{24}$/.test(item.afterPolishWorkerId))) {
      return { error: "Choose a valid After setting polish worker." };
    }
    if (item.imageId !== undefined && (typeof item.imageId !== "string" || !/^[a-f0-9-]{36}$/.test(item.imageId))) return { error: "Invalid item image." };
    if (item.completed !== undefined && typeof item.completed !== "boolean") return { error: "Completion must be checked or unchecked." };
    const itemId = item.itemId ?? `legacy-${index}`;
    if (typeof itemId !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(itemId) || ids.has(itemId)) return { error: "Invalid or duplicate item identity." };
    ids.add(itemId);
    if (item.postPolishCardId !== undefined && (typeof item.postPolishCardId !== "string" || !/^[a-f0-9]{24}$/.test(item.postPolishCardId))) return { error: "Invalid linked polish card." };
    const given = parseSide(item.given, "given");
    if ("error" in given) return given;
    const received = parseSide(item.received, "received");
    if ("error" in received) return received;
    if (item.receivedWeightMode !== undefined && typeof item.receivedWeightMode !== "boolean") return { error: "Invalid SKU weight mode." };
    const allocations: Partial<SettingItem> = { ...(item.receivedWeightMode !== undefined && { receivedWeightMode: item.receivedWeightMode }) };
    for (const key of ["allocatedColorStoneWeight", "allocatedDiamondWeight"] as const) {
      if (item[key] !== undefined) {
        if (!validNumber(item[key], false)) return { error: "Enter a valid allocated material weight." };
        allocations[key] = item[key]!.trim();
      }
    }
    const receipts: SettingReceipt[] = [];
    if (item.receipts !== undefined) {
      if (!Array.isArray(item.receipts) || item.receipts.length > 99) return { error: "Use up to 100 receipts per item." };
      for (const receipt of item.receipts) {
        if (!receipt || typeof receipt.receiptId !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(receipt.receiptId) || ids.has(receipt.receiptId)) return { error: "Invalid or duplicate SKU identity." };
        ids.add(receipt.receiptId);
        const parsed = parseSettingCard({ karats: body.karats, items: [{ itemId: receipt.receiptId, given: blankSettingSide(), received: receipt.received,
          allocatedColorStoneWeight: receipt.allocatedColorStoneWeight, allocatedDiamondWeight: receipt.allocatedDiamondWeight,
          sentToAfterSettingPolish: receipt.sentToAfterSettingPolish, afterPolishWorkerId: receipt.afterPolishWorkerId, postPolishCardId: receipt.postPolishCardId }] });
        if ("error" in parsed) return parsed;
        const clean = parsed.data.items[0];
        if (!clean.received.sku.count || Number(clean.received.sku.count) < 1) return { error: "Each additional SKU needs a positive SKU count." };
        receipts.push({ receiptId: receipt.receiptId, received: clean.received, allocatedColorStoneWeight: clean.allocatedColorStoneWeight ?? "", allocatedDiamondWeight: clean.allocatedDiamondWeight ?? "",
          sentToAfterSettingPolish: clean.sentToAfterSettingPolish, ...(clean.afterPolishWorkerId && { afterPolishWorkerId: clean.afterPolishWorkerId }), ...(clean.postPolishCardId && { postPolishCardId: clean.postPolishCardId }) });
      }
      const total = Number(received.data.sku.count || 0) + receipts.reduce((sum, receipt) => sum + Number(receipt.received.sku.count), 0);
      if (total > Number(given.data.sku.count || 0)) return { error: "Received SKU count cannot exceed Given SKU count." };
      if ((receipts.length || received.hasValue) && (!received.data.sku.count || Number(received.data.sku.count) < 1)) return { error: "The first SKU needs a positive SKU count." };
      if (!item.receivedWeightMode && (receipts.length || received.hasValue) && [allocations.allocatedColorStoneWeight, allocations.allocatedDiamondWeight, ...receipts.flatMap(receipt => [receipt.allocatedColorStoneWeight, receipt.allocatedDiamondWeight])].some(weight => !weight?.trim())) return { error: "Enter allocated stone and diamond weights for every receipt (use 0 when none)." };
      for (const [key, group] of [["allocatedColorStoneWeight", "colorStones"], ["allocatedDiamondWeight", "diamonds"]] as const) {
        if (!item.receivedWeightMode && weightUnits(sumWeights([allocations[key] ?? "0", ...receipts.map(receipt => receipt[key])])) > weightUnits(sumWeights(given.data[group].map(row => row.weight)))) return { error: "Receipt material allocations cannot exceed Given material weight." };
      }
    }
    receiptCount += 1 + receipts.length;
    if (receiptCount > 100) return { error: "Use up to 100 SKU records per job card." };
    const sentToAfterSettingPolish = item.sentToAfterSettingPolish ?? false;
    if (sentToAfterSettingPolish && !given.hasValue && !received.hasValue) return { error: "Enter details for every item assigned to After setting polish." };
    if (given.hasValue || received.hasValue || receipts.length) cleaned.push({ imageId: item.imageId, ...allocations, ...(item.receipts !== undefined && { receipts }), completed: item.completed ?? false, itemId, ...(item.postPolishCardId && { postPolishCardId: item.postPolishCardId }), given: given.data, received: received.data, sentToAfterSettingPolish, ...(item.afterPolishWorkerId && { afterPolishWorkerId: item.afterPolishWorkerId }) });
  }
  return cleaned.length ? { data: { items: cleaned, karats: [body.karats[0]], ...(body.afterPolishWorkerId && { afterPolishWorkerId: body.afterPolishWorkerId }) } } : { error: "Enter at least one given or received detail." };
}

export function commonPolishWorker(card: SettingCardInput) {
  if (card.afterPolishWorkerId) return card.afterPolishWorkerId;
  const assigned = new Set(card.items.flatMap(item => item.afterPolishWorkerId ? [item.afterPolishWorkerId] : []));
  return assigned.size === 1 ? assigned.values().next().value : undefined;
}


export function hasReceivedDetails(item: SettingItem) {
  const side = item.received;
  return Boolean(side.grossWeight.trim() || side.scrap.trim()
    || [...side.colorStones, ...side.diamonds].some(row => row.weight.trim() || row.pieces.trim() || row.barcode.trim() || row.name?.trim() || row.size?.trim()));
}

/** Exact six-decimal arithmetic for validated Setting weights, including net differences. */
function weightUnits(weight: string) {
  const [whole = "", fraction = ""] = weight.trim().split(".");
  return BigInt((whole + fraction.padEnd(6, "0")) || "0");
}

function formatWeight(units: bigint) {
  const negative = units < BigInt(0);
  const digits = (negative ? -units : units).toString().padStart(7, "0");
  const fraction = digits.slice(-6).replace(/0+$/, "");
  return `${negative ? "-" : ""}${digits.slice(0, -6)}${fraction ? `.${fraction}` : ""}`;
}

export function sumWeights(weights: string[]) {
  return formatWeight(weights.reduce((units, weight) => units + weightUnits(weight), BigInt(0)));
}

/** Each item's stones sent to polish are Given minus returned Received stones; blanks contribute zero. */
export function postedTotals(items: SettingItem[]) {
  function netMaterial(group: "colorStones" | "diamonds") {
    return formatWeight(items.reduce((total, item) => total
      + (item.receivedWeightMode ? weightUnits(sumWeights(item.received[group].map(row => row.weight)))
      : weightUnits(sumWeights(item.given[group].map(row => row.weight))) - weightUnits(sumWeights(item.received[group].map(row => row.weight)))), BigInt(0)));
  }
  return {
    itemCount: items.length,
    skuCount: items.reduce((count, item) => count + Number(item.received.sku.count || 0), 0),
    grossWeight: sumWeights(items.map(item => item.received.grossWeight)),
    colorStoneWeight: netMaterial("colorStones"),
    diamondWeight: netMaterial("diamonds"),
  };
}

export function settingCardCompleted(card: Pick<SettingCardInput, "items">) {
  return card.items.length > 0 && card.items.every(item => item.completed === true);
}
export function settingItemsInDisplayOrder(items: SettingItem[]) {
  return items.map((item, index) => ({ item, index })).sort((a,b) => Number(!!a.item.completed) - Number(!!b.item.completed));
}

/** Receipt identities are also the polish source IDs; the first SKU keeps its legacy item identity. */
export function settingPostingItems(card: { items?: SettingItem[]; given?: SettingSide; received?: SettingSide }): SettingItem[] {
  return settingItems(card).flatMap(item => {
    const allocated = (color: string | undefined, diamond: string | undefined) => ({ ...item.given,
      colorStones: color === undefined ? item.given.colorStones : [{ ...blankSettingMaterial(), weight: color }],
      diamonds: diamond === undefined ? item.given.diamonds : [{ ...blankSettingMaterial(), weight: diamond }],
    });
    return [{ ...item, receipts: undefined, given: allocated(item.allocatedColorStoneWeight, item.allocatedDiamondWeight) }, ...(item.receipts ?? []).map(receipt => ({
      receivedWeightMode: item.receivedWeightMode, itemId: receipt.receiptId, given: allocated(receipt.allocatedColorStoneWeight, receipt.allocatedDiamondWeight), received: receipt.received,
      sentToAfterSettingPolish: receipt.sentToAfterSettingPolish, afterPolishWorkerId: receipt.afterPolishWorkerId, postPolishCardId: receipt.postPolishCardId,
    }))];
  });
}
export function updateReceiptPosting(items: SettingItem[], ids: string[], link: PolishCardLink, audit?: { at: string; by: string }): SettingItem[] {
  const selected = new Set(ids);
  const flags = { ...(audit && { postedAt: audit.at, postedBy: audit.by }), sentToAfterSettingPolish: true, afterPolishWorkerId: link.workerId, postPolishCardId: link.id };
  return items.map(item => ({ ...item, ...(selected.has(item.itemId!) && flags),
    ...(item.receipts && { receipts: item.receipts.map(receipt => selected.has(receipt.receiptId) ? { ...receipt, ...flags } : receipt) }) }));
}
export function pendingSettingCount(item: SettingItem) {
  return Number(item.given.sku.count || 0) - Number(item.received.sku.count || 0) - (item.receipts ?? []).reduce((total, receipt) => total + Number(receipt.received.sku.count || 0), 0);
}
