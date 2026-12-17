"use client";

/* eslint-disable @next/next/no-img-element -- authenticated provider URLs and local blob previews are dynamic */

import { useRef, useState } from "react";
import { uploadProductImage, type UploadedProductImage } from "@/utils/uploadProductImage";
import { QR_PRODUCT_FIELDS, QR_UPDATE_BATCH_SIZE, type QRProductData, type QRUpdateResult } from "@/utils/qrProductData";
import styles from "./QRUpdateReview.module.css";
import ProviderAwareImage from "@/components/ProviderAwareImage";

export type QRUpdateConflict = {
  id: string;
  barcode: string;
  currentProduct: { data?: Record<string, unknown>; image?: string; r2Image?: string };
  newData: QRProductData;
  currentImage: string;
  currentFallbackImage?: string;
  currentCloudinaryImage?: string;
  currentR2Image?: string;
  changedFields: string[];
  imageChoice: "existing" | "new";
  newImageFile?: File | null;
  newImagePreview?: string;
  uploadedImage?: UploadedProductImage;
  error?: string;
};

export type ResolvedQRUpdate = {
  id: string;
  barcode: string;
  newData: QRProductData;
  image: string;
  r2Image?: string;
  resolvedImageUrl?: string;
  fallbackImageUrl?: string;
};

type Props = {
  conflicts: QRUpdateConflict[];
  onClose: () => void;
  onChange: (patches: ReadonlyMap<string, Partial<QRUpdateConflict>>) => void;
  onResolved: (resolved: ResolvedQRUpdate[]) => void;
};

type Progress = { total: number; updated: number; failed: number };
type PreparedUpdate = ResolvedQRUpdate & { replaceImage: boolean };

const REVIEW_PAGE_SIZE = 25;
const IMAGE_UPLOAD_CONCURRENCY = 4;

async function saveBatch(updates: PreparedUpdate[]) {
  const response = await fetch("/api/saved-products/update-from-qr", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      updates: updates.map(({ barcode, newData, image, r2Image, replaceImage }) => ({
        barcode, newData, image, r2Image, replaceImage,
      })),
    }),
  });

  const data: { error?: string; results?: QRUpdateResult[] } | null = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(response.status === 504
      ? "The server timed out while updating products."
      : data?.error || `The update request failed (HTTP ${response.status}).`);
  }

  const results = new Map(
    (Array.isArray(data?.results) ? data.results : [])
      .filter((result) => typeof result?.barcode === "string" && typeof result.success === "boolean")
      .map((result) => [result.barcode, result]),
  );
  if (updates.some(({ barcode }) => !results.has(barcode))) {
    throw new Error("The server returned an incomplete update response.");
  }
  return results;
}

const LABELS: Record<string, string> = {
  ITEMNO: "Item No", "STONE NAME": "Stone", "GROSS WT": "Gross",
  "STONE WT": "Stone Wt", "DAI WT": "DAI", "TAG PRICE": "Price",
  SIZE: "Size", USD: "USD",
};

export default function QRUpdateReview({ conflicts, onClose, onChange, onResolved }: Props) {
  const [updatingAll, setUpdatingAll] = useState(false);
  const [activeId, setActiveId] = useState<string>();
  const [progress, setProgress] = useState<Progress>();
  const [summary, setSummary] = useState("");
  const [requestError, setRequestError] = useState("");
  const [requestedPage, setRequestedPage] = useState(0);
  const running = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const pageCount = Math.max(1, Math.ceil(conflicts.length / REVIEW_PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount - 1);
  const percent = progress ? Math.floor(100 * (progress.updated + progress.failed) / progress.total) : 0;
  const busy = updatingAll || activeId !== undefined;
  const changeConflict = (id: string, patch: Partial<QRUpdateConflict>) => onChange(new Map([[id, patch]]));

  const changePage = (nextPage: number) => {
    setRequestedPage(nextPage);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  };

  const updateConflicts = async (targets: QRUpdateConflict[], all: boolean) => {
    if (running.current || targets.length === 0) return;
    running.current = true;
    setUpdatingAll(all);
    setActiveId(all ? undefined : targets[0].id);
    setSummary("");
    setRequestError("");

    let updated = 0;
    let failed = 0;
    const reportProgress = () => {
      if (all) setProgress({ total: targets.length, updated, failed });
    };
    if (!all) setProgress(undefined);
    reportProgress();

    try {
      for (let offset = 0; offset < targets.length; offset += QR_UPDATE_BATCH_SIZE) {
        const batch = targets.slice(offset, offset + QR_UPDATE_BATCH_SIZE);
        const patches = new Map<string, Partial<QRUpdateConflict>>();
        const uploads = new Map<string, UploadedProductImage>();
        const replacements = batch.filter((conflict) => conflict.imageChoice === "new" && !conflict.uploadedImage);

        for (let index = 0; index < replacements.length; index += IMAGE_UPLOAD_CONCURRENCY) {
          await Promise.all(replacements.slice(index, index + IMAGE_UPLOAD_CONCURRENCY).map(async (conflict) => {
            try {
              if (!conflict.newImageFile) throw new Error("Select a new image before updating.");
              uploads.set(conflict.id, await uploadProductImage(conflict.newImageFile));
            } catch (error) {
              patches.set(conflict.id, { error: error instanceof Error && !(error instanceof SyntaxError)
                ? error.message
                : "Image upload failed. Try again." });
            }
          }));
        }

        const ready: PreparedUpdate[] = [];
        for (const conflict of batch) {
          if (patches.has(conflict.id)) continue;
          const { id, barcode, newData } = conflict;
          const uploaded = uploads.get(id) ?? conflict.uploadedImage;

          if (conflict.imageChoice === "new" && uploaded) {
            patches.set(id, { uploadedImage: uploaded, error: "" });
            ready.push({
              id, barcode, newData,
              replaceImage: true,
              image: uploaded.cloudinaryUrl,
              r2Image: uploaded.r2Image,
              resolvedImageUrl: uploaded.resolvedImageUrl,
              fallbackImageUrl: uploaded.fallbackImageUrl,
            });
          } else {
            ready.push({
              id, barcode, newData,
              replaceImage: false,
              image: String(conflict.currentCloudinaryImage || conflict.currentProduct.image || ""),
              r2Image: String(conflict.currentR2Image || conflict.currentProduct.r2Image || ""),
              resolvedImageUrl: conflict.currentImage,
              fallbackImageUrl: conflict.currentFallbackImage || "",
            });
          }
        }

        failed += batch.length - ready.length;
        if (ready.length === 0) {
          onChange(patches);
          reportProgress();
          continue;
        }

        let results;
        try {
          results = await saveBatch(ready);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Product update request failed.";
          for (const { id } of ready) {
            patches.set(id, { ...patches.get(id), error: "Update could not be confirmed. You can try again." });
          }
          onChange(patches);
          setRequestError(`${message} Could not confirm ${ready.length} ${ready.length === 1 ? "product" : "products"}. ${updated} updated before this error.`);
          reportProgress();
          return;
        }

        const resolved: ResolvedQRUpdate[] = [];
        for (const item of ready) {
          const result = results.get(item.barcode);
          if (result?.success) {
            resolved.push(item);
          } else {
            patches.set(item.id, { ...patches.get(item.id), error: result?.error || "Update failed." });
            failed++;
          }
        }
        // Keep failed replacements available for retry and discard patches for completed rows.
        const resolvedIds = new Set(resolved.map(({ id }) => id));
        for (const { id, newImagePreview } of batch) {
          if (!resolvedIds.has(id)) continue;
          patches.delete(id);
          if (newImagePreview?.startsWith("blob:")) URL.revokeObjectURL(newImagePreview);
        }
        if (patches.size) onChange(patches);
        if (resolved.length) onResolved(resolved);

        updated += resolved.length;
        reportProgress();
      }

      setSummary(`${updated} ${updated === 1 ? "product" : "products"} updated.${failed ? ` ${failed} failed and can be retried.` : ""}`);
    } finally {
      running.current = false;
      setUpdatingAll(false);
      setActiveId(undefined);
    }
  };

  return <div className={styles.backdrop} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="qr-update-title">
      <header className={styles.header}>
        <div><h2 id="qr-update-title">Product Update Review</h2><p>{conflicts.length} product{conflicts.length === 1 ? "" : "s"} require review</p></div>
        <div className={styles.actions}><button className={`${styles.button} ${styles.primary}`} disabled={busy || conflicts.length === 0} onClick={() => updateConflicts(conflicts, true)}>Update All Products</button><button className={styles.button} disabled={busy} onClick={onClose}>Close</button></div>
      </header>
      {progress && <div className={styles.progress}>
        <progress aria-label="Product update progress" max={100} value={percent} />
        <p role="status">
          {updatingAll ? "Updating products" : "Update progress"} · {percent}% ({progress.updated + progress.failed} of {progress.total} processed)
        </p>
      </div>}
      {requestError && <p className={styles.notice} role="alert">{requestError}</p>}
      {summary && <p className={styles.notice} role="status">{summary}</p>}
      <div className={styles.body} ref={bodyRef}>
        {conflicts.slice(page * REVIEW_PAGE_SIZE, (page + 1) * REVIEW_PAGE_SIZE).map((conflict) => {
          const preview = conflict.imageChoice === "new" ? conflict.newImagePreview : conflict.currentImage;
          return <article className={styles.card} key={conflict.id}>
            <h3>Barcode: {conflict.barcode}</h3>
            <table className={styles.comparison}><thead><tr><th>Field</th><th>Current Product</th><th>New QR Product</th></tr></thead><tbody>
              {QR_PRODUCT_FIELDS.map((field) => { const changed = conflict.changedFields.includes(field); return <tr key={field}><td>{LABELS[field]}</td><td className={changed ? styles.changed : undefined}>{String(conflict.currentProduct.data?.[field] ?? "—")}</td><td className={changed ? styles.changed : undefined}>{String(conflict.newData[field] || "—")}</td></tr>; })}
            </tbody></table>
            <div className={styles.imageGrid}>
              <div><strong>Current Image</strong><div className={styles.imageBox}>{conflict.currentImage ? <ProviderAwareImage primaryUrl={conflict.currentImage} fallbackUrl={conflict.currentFallbackImage} alt={`Current product ${conflict.barcode}`} loading="lazy" /> : "No current image"}</div></div>
              <div className={styles.options}><strong>Image Option</strong>
                <label><input type="radio" checked={conflict.imageChoice === "existing"} disabled={busy} onChange={() => changeConflict(conflict.id, { imageChoice: "existing", error: "" })} />Keep Existing Image</label>
                <label><input type="radio" checked={conflict.imageChoice === "new"} disabled={busy} onChange={() => changeConflict(conflict.id, { imageChoice: "new", error: "" })} />Upload New Image</label>
                {conflict.imageChoice === "new" && <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { const file = event.target.files?.[0]; if (!file) return; if (conflict.newImagePreview?.startsWith("blob:")) URL.revokeObjectURL(conflict.newImagePreview); changeConflict(conflict.id, { newImageFile: file, newImagePreview: URL.createObjectURL(file), uploadedImage: undefined, error: "" }); }} />}
                {preview && conflict.imageChoice === "new" && <div className={styles.imageBox}><img src={preview} alt={`Replacement preview ${conflict.barcode}`} /></div>}
                <button className={`${styles.button} ${styles.primary}`} disabled={busy} onClick={() => updateConflicts([conflict], false)}>{activeId === conflict.id ? "Updating…" : "Update Product"}</button>
                {conflict.error && <p className={styles.error}>{conflict.error}</p>}
              </div>
            </div>
          </article>;
        })}
      </div>
      {pageCount > 1 && <nav className={styles.pagination} aria-label="Product review pages">
        <button className={styles.button} disabled={page === 0} onClick={() => changePage(page - 1)}>Previous</button>
        <span>Page {page + 1} of {pageCount}</span>
        <button className={styles.button} disabled={page + 1 >= pageCount} onClick={() => changePage(page + 1)}>Next</button>
      </nav>}
    </section>
  </div>;
}
