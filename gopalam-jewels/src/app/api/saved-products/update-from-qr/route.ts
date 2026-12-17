import { NextRequest, NextResponse } from "next/server";
import { MongoBulkWriteError, type AnyBulkWriteOperation, type Collection } from "mongodb";
import clientPromise from "@/lib/mongodb";
import { requireAuthenticatedUser } from "@/lib/auth";
import { ensureProductIndexes } from "@/lib/databaseIndexes";
import { normalizeBarcode } from "@/utils/normalizeBarcode";
import { QR_PRODUCT_FIELDS, QR_UPDATE_BATCH_SIZE, type QRUpdateResult } from "@/utils/qrProductData";

type ValidUpdate = {
  barcode: string;
  image: string;
  r2Image?: string;
  replaceImage: boolean;
  newData: Record<string, string>;
};

const validateUpdate = (value: unknown): ValidUpdate | null => {
  if (!value || typeof value !== "object") return null;
  const candidate = value as Record<string, unknown>;
  const barcode = normalizeBarcode(candidate.barcode);
  const image = typeof candidate.image === "string" ? candidate.image.trim() : "";
  const replaceImage = candidate.replaceImage === true;
  const r2Image = Object.prototype.hasOwnProperty.call(candidate, "r2Image")
    ? String(candidate.r2Image || "").trim()
    : undefined;
  const inputData = candidate.newData;
  if (!barcode || !inputData || typeof inputData !== "object") return null;
  const record = inputData as Record<string, unknown>;
  const itemNo = String(record.ITEMNO ?? "").trim();
  if (!itemNo || normalizeBarcode(record.BARCODE) !== barcode) return null;

  const newData: Record<string, string> = { BARCODE: barcode };
  QR_PRODUCT_FIELDS.forEach((field) => {
    newData[field] = String(record[field] ?? "").trim();
  });
  return { barcode, image, r2Image, replaceImage, newData };
};

async function writeBatch(collection: Collection, operations: AnyBulkWriteOperation[]) {
  if (!operations.length) return new Set<number>();

  let result;
  let failed = new Set<number>();
  try {
    result = await collection.bulkWrite(operations, { ordered: false });
  } catch (error) {
    if (!(error instanceof MongoBulkWriteError) || !error.result.hasWriteErrors() || error.result.getWriteConcernError()) {
      throw error;
    }
    console.error("QR batch write failed", { collection: collection.collectionName, error });
    failed = new Set(error.result.getWriteErrors().map((failure) => failure.index));
    result = error.result;
  }

  if (result.matchedCount + result.upsertedCount + failed.size !== operations.length) {
    throw new Error("MongoDB did not confirm every operation in the QR update batch");
  }
  return failed;
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuthenticatedUser();
    if (auth.response) return auth.response;
    const body = await request.json().catch(() => null);
    if (!Array.isArray(body?.updates) || body.updates.length === 0 || body.updates.length > QR_UPDATE_BATCH_SIZE) {
      return NextResponse.json({ error: `Send between 1 and ${QR_UPDATE_BATCH_SIZE} products per update request.` }, { status: 400 });
    }

    const results = new Map<string, QRUpdateResult>();
    const uniqueUpdates = new Map<string, ValidUpdate>();
    for (const input of body.updates) {
      const barcode = normalizeBarcode(input?.barcode);
      if (!barcode) {
        return NextResponse.json({ error: "Every update requires a barcode." }, { status: 400 });
      }
      const update = validateUpdate(input);
      if (update) {
        uniqueUpdates.set(barcode, update);
        results.delete(barcode);
      } else {
        uniqueUpdates.delete(barcode);
        results.set(barcode, { barcode, success: false, error: "Invalid QR product data" });
      }
    }

    await ensureProductIndexes();
    const client = await clientPromise;
    const db = client.db("gopalamJewels");
    const products = db.collection("savedProducts");
    const currentProducts = uniqueUpdates.size
      ? await products.find({ barcode: { $in: [...uniqueUpdates.keys()] } }).project({ barcode: 1 }).toArray()
      : [];
    const currentByBarcode = new Map<string, (typeof currentProducts)[number]>();
    for (const product of currentProducts) {
      if (!currentByBarcode.has(product.barcode)) currentByBarcode.set(product.barcode, product);
    }

    const updatedAt = new Date();
    const catalogueByItemNo = new Map<string, { itemNo: string; image: string; r2Image?: string; updatedAt: Date }>();
    for (const update of uniqueUpdates.values()) {
      if (!currentByBarcode.has(update.barcode)) {
        results.set(update.barcode, { barcode: update.barcode, success: false, error: "Saved product no longer exists" });
      } else if (update.image) {
        const itemNo = update.newData.ITEMNO;
        // Keep the last image for a shared item number, as in the sequential update.
        catalogueByItemNo.set(itemNo, {
          ...catalogueByItemNo.get(itemNo),
          itemNo,
          image: update.image,
          updatedAt,
          ...(update.r2Image !== undefined ? { r2Image: update.r2Image } : {}),
        });
      }
    }

    const catalogueEntries = [...catalogueByItemNo.values()];
    const catalogueFailures = await writeBatch(db.collection("imageCatalogue"), catalogueEntries.map((fields) => ({
      updateOne: { filter: { itemNo: fields.itemNo }, update: { $set: fields }, upsert: true },
    })));
    const failedItems = new Set([...catalogueFailures].map((index) => catalogueEntries[index].itemNo));

    const productOps: AnyBulkWriteOperation[] = [];
    const productBarcodes: string[] = [];
    for (const { barcode, newData, image, r2Image, replaceImage } of uniqueUpdates.values()) {
      const current = currentByBarcode.get(barcode);
      if (!current) continue;
      if (image && failedItems.has(newData.ITEMNO)) {
        results.set(barcode, { barcode, success: false, error: "Image catalogue update failed" });
        continue;
      }

      productBarcodes.push(barcode);
      productOps.push({
        updateOne: {
          filter: { _id: current._id, barcode },
          update: [{
            $set: {
              data: {
                $mergeObjects: [
                  { $cond: [{ $eq: [{ $type: "$data" }, "object"] }, "$data", {}] },
                  { $literal: newData },
                ],
              },
              image: { $literal: image },
              updatedAt,
              ...(replaceImage && r2Image !== undefined ? { r2Image: { $literal: r2Image } } : {}),
            },
          }],
        },
      });
    }
    const productFailures = await writeBatch(products, productOps);
    productBarcodes.forEach((barcode, index) => {
      results.set(barcode, productFailures.has(index)
        ? { barcode, success: false, error: "Database update failed" }
        : { barcode, success: true });
    });

    const outcomes = [...results.values()];
    const updatedCount = outcomes.filter((result) => result.success).length;
    return NextResponse.json({
      success: updatedCount === outcomes.length,
      results: outcomes,
      updatedCount,
      failedCount: outcomes.length - updatedCount,
    });
  } catch (error) {
    console.error("QR update request failed", error);
    return NextResponse.json({ error: "Failed to update products from QR" }, { status: 500 });
  }
}
