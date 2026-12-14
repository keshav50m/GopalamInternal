"use client";
import { useRef, useState } from "react";
import { Check } from "lucide-react";
import ScreenClipping from "./ScreenClipping";
import styles from "./SettingItemImage.module.css";

export default function SettingItemImage({ workerId, itemId, imageId, onChange, disabled, onBusy }: {
  workerId: string; itemId?: string; imageId?: string; onChange?: (id?: string) => void; disabled?: boolean; onBusy?: (busy: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [frame, setFrame] = useState<HTMLCanvasElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const endpoint = `/api/manager/gold/workers/${workerId}/setting/images`;
  async function upload(source: Blob | HTMLCanvasElement) {
    setBusy(true); onBusy?.(true); setError("");
    try {
      if (source instanceof Blob && source.size > 20_000_000) throw new Error("Choose an image under 20 MB.");
      const bitmap = source instanceof Blob ? await createImageBitmap(source) : source;
      try {
        const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const compressed = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error("Unable to prepare image.")), "image/webp", 0.82));
        const form = new FormData(); form.append("image", compressed, "item.webp");
        form.append("itemId", itemId ?? "");
        form.append("filename", source instanceof File ? source.name : "screen-clip.webp");
        const response = await fetch(endpoint, { method: "POST", body: form });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        onChange?.(result.imageId); setOpen(false);
      } finally { if (bitmap instanceof ImageBitmap) bitmap.close(); }
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to add image."); }
    finally { setBusy(false); onBusy?.(false); }
  }
  function cancelClipping() {
    setFrame(null);
    setBusy(false);
    onBusy?.(false);
  }

  async function startClipping() {
    setError("");
    setBusy(true);
    onBusy?.(true);
    let stream: MediaStream | undefined;
    const video = document.createElement("video");
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "window" }, audio: false });
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      await video.play();
      if (!video.videoWidth || !video.videoHeight) throw new Error("Empty capture");
      const snapshot = document.createElement("canvas");
      snapshot.width = video.videoWidth;
      snapshot.height = video.videoHeight;
      snapshot.getContext("2d")!.drawImage(video, 0, 0);
      setFrame(snapshot);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotAllowedError")) {
        setError("Screen clipping is unavailable. Upload or paste a screenshot.");
      }
      cancelClipping();
    } finally {
      stream?.getTracks().forEach(track => track.stop());
      video.srcObject = null;
    }
  }
  return <span className={styles.control}>
    {(onChange || imageId) && <button type="button" className={`${styles.trigger} ${imageId ? styles.uploaded : ""}`} disabled={disabled || busy} onClick={() => setOpen(true)}>{imageId && <Check size={16} aria-hidden="true"/>}{busy ? "Uploading…" : imageId ? "View image" : "Add image"}</button>}
    {frame && <ScreenClipping frame={frame} onCancel={cancelClipping} onClip={crop => {
      setFrame(null);
      void upload(crop);
    }}/>}
    {open && !frame && <span ref={node => { node?.focus(); }} tabIndex={-1} className={styles.panel} role="dialog" aria-label="Item image" onPaste={event => { const file = Array.from(event.clipboardData.files).find(file => file.type.startsWith("image/")); if (file && onChange && !busy && !disabled) { event.preventDefault(); void upload(file); } }} onKeyDown={event => { if (event.key === "Escape" && !busy) setOpen(false); }}>
      <span className={styles.heading}>Item image<button type="button" className={styles.trigger} disabled={disabled || busy} onClick={() => setOpen(false)} aria-label="Close item image">Close</button></span>
      {imageId && <a href={`${endpoint}?imageId=${imageId}`} target="_blank" rel="noreferrer">{/* eslint-disable-next-line @next/next/no-img-element -- Private authenticated image, loaded only on demand. */}
<img src={`${endpoint}?imageId=${imageId}`} alt="Attached item" loading="lazy" className={styles.preview}/></a>}
      {onChange && <><span className={styles.hint}>One image per item. Save the job card to keep image changes.</span><span className={styles.actions}>
        <button type="button" disabled={disabled || busy} className={styles.trigger} onClick={() => input.current?.click()}>{imageId ? "Re-upload image" : "Upload image"}</button>
        {typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function" && <button type="button" disabled={disabled || busy} className={styles.trigger} onClick={() => void startClipping()}>Screen clipping</button>}
        {imageId && <button type="button" disabled={disabled || busy} className={styles.trigger} onClick={() => { onChange(undefined); setOpen(false); }}>Delete image</button>}
      </span><input ref={input} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={event => { const file = event.target.files?.[0]; if (file) void upload(file); event.target.value = ""; }}/></>}
      {error && <span role="alert" className={styles.error}>{error}</span>}
    </span>}
  </span>;
}
