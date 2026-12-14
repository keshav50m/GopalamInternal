"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import styles from "./SettingItemImage.module.css";

type Point = { x: number; y: number };

export default function ScreenClipping({ frame, onClip, onCancel }: {
  frame: HTMLCanvasElement;
  onClip: (crop: HTMLCanvasElement) => void;
  onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const start = useRef<Point | null>(null);
  const [selection, setSelection] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  useEffect(() => {
    preview.current?.getContext("2d")?.drawImage(frame, 0, 0);
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, [frame]);

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = (n: number) => Math.max(0, Math.min(1, n));
    return {
      x: Math.round(fraction((event.clientX - bounds.left) / bounds.width) * frame.width),
      y: Math.round(fraction((event.clientY - bounds.top) / bounds.height) * frame.height),
    };
  }

  function rectangle(end: Point) {
    const first = start.current!;
    return { left: Math.min(first.x, end.x), top: Math.min(first.y, end.y), width: Math.abs(end.x - first.x), height: Math.abs(end.y - first.y) };
  }

  function finish(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || !start.current) return;
    const { left, top, width, height } = rectangle(point(event));
    start.current = null;
    setSelection(null);
    if (width < 2 || height < 2) return;
    const crop = document.createElement("canvas");
    crop.width = width;
    crop.height = height;
    crop.getContext("2d")!.drawImage(frame, left, top, width, height, 0, 0, width, height);
    onClip(crop);
  }

  return <dialog ref={dialog} className={styles.clipDialog} aria-label="Screen clipping" onCancel={event => { event.preventDefault(); onCancel(); }}>
    <header className={styles.clipHeader}>
      <p>Drag over the area to attach.</p>
      <button type="button" className={styles.trigger} onClick={onCancel}>Cancel</button>
    </header>
    <div className={styles.clipSurface}>
      <canvas ref={preview} width={frame.width} height={frame.height} aria-label="Drag to clip the selected window or screen"
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          start.current = point(event);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => { if (event.isPrimary && start.current) setSelection(rectangle(point(event))); }}
        onPointerCancel={() => { start.current = null; setSelection(null); }}
        onPointerUp={finish}
      />
      {selection && <span className={styles.clipOutline} style={{
        left: `${100 * selection.left / frame.width}%`, top: `${100 * selection.top / frame.height}%`,
        width: `${100 * selection.width / frame.width}%`, height: `${100 * selection.height / frame.height}%`,
      }}/>}
    </div>
  </dialog>;
}
