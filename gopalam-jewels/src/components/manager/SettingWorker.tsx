"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Plus, X } from "lucide-react";
import { blankSettingItem, blankSettingMaterial, settingItems, parseSettingCard, type SettingSide, type SettingCard, type SettingCardInput } from "@/lib/manager-setting";
import DismissibleNotice from "./DismissibleNotice";
import manager from "@/app/manager/Manager.module.css";
import styles from "./SettingWorker.module.css";

type SideName = "given" | "received";
const SIDES = [{ key: "given", label: "Given to worker" }, { key: "received", label: "Received from worker" }] as const;
const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

function Materials({ side, group, value, disabled, onChange }: {
  side: string; group: "colorStones" | "diamonds"; value: SettingSide; disabled: boolean; onChange: (side: SettingSide) => void;
}) {
  const title = group === "colorStones" ? "Color stone" : "Diamond";
  return <section className={styles.materials} aria-label={`${side} ${title}`}>

    {value[group].map((row, index) => <div className={styles.materialRow} key={index}>
      <span className={styles.rowLabel}>{title}{index > 0 ? ` ${index + 1}` : ""}</span>
      {(["weight", "pieces", "barcode"] as const).map(field => <input placeholder={field === "weight" ? "Weight" : field === "pieces" ? "Pcs" : "Barcode"} title={field === "weight" ? "Weight" : field === "pieces" ? "Pieces" : "Barcode"} key={field} aria-label={`${side} ${title} ${index + 1} ${field}`} inputMode={field === "weight" ? "decimal" : field === "pieces" ? "numeric" : "text"} value={row[field]} disabled={disabled} maxLength={field === "barcode" ? 120 : field === "pieces" ? 9 : 40} onChange={event => onChange({ ...value, [group]: value[group].map((item, position) => position === index ? { ...item, [field]: event.target.value } : item) })}/>)}
      <div className={styles.rowActions}><button className={styles.remove} type="button" disabled={disabled} aria-label={`Remove ${side} ${title} ${index + 1}`} onClick={() => onChange({ ...value, [group]: value[group].filter((_, position) => position !== index) })}><X size={14} aria-hidden="true"/></button>{index === value[group].length - 1 && <button className={styles.remove} type="button" disabled={disabled || value[group].length >= 100} aria-label={`Add ${side} ${title.toLowerCase()}`} title={`Add ${title.toLowerCase()}`} onClick={() => onChange({ ...value, [group]: [...value[group], blankSettingMaterial()] })}><Plus size={14} aria-hidden="true"/></button>}</div>
    </div>)}
    {value[group].length === 0 && <button className={styles.add} type="button" disabled={disabled || value[group].length >= 100} onClick={() => onChange({ ...value, [group]: [...value[group], blankSettingMaterial()] })}><Plus size={14} aria-hidden="true"/>Add {title.toLowerCase()}</button>}
  </section>;
}

function SideEditor({ side, value, disabled, onChange, itemNumber }: { side: SideName; value: SettingSide; disabled: boolean; onChange: (side: SettingSide) => void; itemNumber: number }) {
  const title = side === "given" ? "Given to worker" : "Received from worker";
  const context = `Item ${itemNumber} ${title}`;
  return <section className={styles.side} aria-label={context}>
    <h3>{title}</h3>
    <label className={styles.field}>Item<input aria-label={`${context} Item`} value={value.item} maxLength={120} disabled={disabled} onChange={event => onChange({ ...value, item: event.target.value })}/></label>
    <div className={styles.sku}><span>SKU</span><input aria-label={`${context} SKU name`} placeholder="Name" value={value.sku.name} maxLength={120} disabled={disabled} onChange={event => onChange({ ...value, sku: { ...value.sku, name: event.target.value } })}/><input aria-label={`${context} SKU count`} placeholder="Count" value={value.sku.count} inputMode="numeric" maxLength={9} disabled={disabled} onChange={event => onChange({ ...value, sku: { ...value.sku, count: event.target.value } })}/></div>
    <div className={styles.numbers}>
      <label className={styles.field}>Count<input aria-label={`${context} Count`} value={value.count} inputMode="numeric" maxLength={9} disabled={disabled} onChange={event => onChange({ ...value, count: event.target.value })}/></label>
      <label className={styles.field}>Gross weight<input aria-label={`${context} Gross weight`} value={value.grossWeight} inputMode="decimal" maxLength={40} disabled={disabled} onChange={event => onChange({ ...value, grossWeight: event.target.value })}/></label>
    </div>
    <Materials side={context} group="colorStones" value={value} disabled={disabled} onChange={onChange}/>
    <Materials side={context} group="diamonds" value={value} disabled={disabled} onChange={onChange}/>
    {side === "received" && <label className={styles.scrap}>Scrap<input aria-label={`${context} Scrap`} value={value.scrap} inputMode="decimal" maxLength={40} disabled={disabled} onChange={event => onChange({ ...value, scrap: event.target.value })}/></label>}
  </section>;
}

function SideDetails({ value, side }: { value: SettingSide; side: SideName }) {
  const scalar = [["Item", value.item], ["SKU name", value.sku.name], ["SKU count", value.sku.count], ["Count", value.count], ["Gross weight", value.grossWeight], ...(side === "received" ? [["Scrap", value.scrap]] : [])];
  return <section className={styles.side}><h3>{side === "given" ? "Given to worker" : "Received from worker"}</h3>
    <dl className={styles.details}>{scalar.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {(["colorStones", "diamonds"] as const).map(group => value[group].length > 0 && <section className={styles.savedMaterials} key={group}><h4>{group === "colorStones" ? "Color stones" : "Diamonds"}</h4><table><thead><tr><th scope="col">Weight</th><th scope="col">Pieces</th><th scope="col">Barcode</th></tr></thead><tbody>{value[group].map((row, index) => <tr key={index}><td>{row.weight || "—"}</td><td>{row.pieces || "—"}</td><td>{row.barcode || "—"}</td></tr>)}</tbody></table></section>)}
  </section>;
}

function CardEditor({ entry, onCancel, onSave, busy }: { entry: SettingCard | null; onCancel: () => void; onSave: (data: SettingCardInput) => Promise<void>; busy: boolean }) {
  const [data, setData] = useState<SettingCardInput>(() => entry ? { items: structuredClone(settingItems(entry)), karats: [...entry.karats] } : { items: [blankSettingItem()], karats: [] });
  const [error, setError] = useState("");
  async function save(event: FormEvent) {
    event.preventDefault();
    const parsed = parseSettingCard(data);
    if ("error" in parsed) { setError(parsed.error); return; }
    setError("");
    await onSave(parsed.data);
  }
  return <form onSubmit={save} className={styles.card} aria-label={entry ? "Edit setting job card" : "New setting job card"}>
    <header className={styles.cardHeader}><h2>{entry ? `Edit ${entry.jobCardCode}` : "New setting job card"}</h2><fieldset className={styles.karats}><legend>Gold purity · Select one</legend>{[14, 18].map(karat => <label key={karat}><input type="checkbox" checked={data.karats.includes(karat)} disabled={busy} onChange={event => setData({ ...data, karats: event.target.checked ? [...data.karats, karat] : data.karats.filter(value => value !== karat) })}/>{karat} Karat</label>)}</fieldset></header>
    <div className={styles.grid}><aside className={styles.meta}><span>Created</span>{entry ? <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))} IST</time> : <span>Set on save</span>}<span>{data.items.length} {data.items.length === 1 ? "item" : "items"}</span><button className={styles.addItem} type="button" disabled={busy || data.items.length >= 100} onClick={() => setData(current => ({ ...current, items: [...current.items, blankSettingItem()] }))}><Plus size={16}/>Add item</button></aside><div className={styles.items}>
      {data.items.map((item, index) => <section className={styles.item} key={index} aria-label={`Item ${index + 1}`}><header className={styles.itemHeader}><h3>Item {index + 1}</h3>{data.items.length > 1 && <button type="button" className={styles.removeItem} disabled={busy} onClick={() => setData(current => ({ ...current, items: current.items.filter((_, position) => position !== index) }))}><X size={14}/>Remove item {index + 1}</button>}</header><div className={styles.sides}>{SIDES.map(({ key }) => <SideEditor key={key} itemNumber={index + 1} side={key} value={item[key]} disabled={busy} onChange={value => setData(current => ({ ...current, items: current.items.map((item, position) => position === index ? { ...item, [key]: value } : item) }))}/>)}</div></section>)}
    </div></div>
    <footer className={styles.footer}>{error && <p role="alert" className={manager.error}>{error}</p>}<div className={manager.actions}><button type="button" disabled={busy} className={manager.secondary} onClick={onCancel}>Cancel</button><button disabled={busy}>{busy ? "Saving…" : "Save job card"}</button></div></footer>
  </form>;
}

export default function SettingWorker({ workerId }: { workerId: string }) {
  const [worker, setWorker] = useState<{ name: string; deleted: boolean } | null>(null);
  const [entries, setEntries] = useState<SettingCard[]>([]);
  const [draft, setDraft] = useState<SettingCard | null | undefined>(undefined);
  const [deleted, setDeleted] = useState<SettingCard | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SettingCard | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const endpoint = `/api/manager/gold/workers/${workerId}/setting`;
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (!controller.signal.aborted) { setWorker(data.worker); setEntries(data.entries); }
      } catch (error) { if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Unable to load setting records."); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [endpoint]);

  async function request(method: string, body: unknown): Promise<SettingCard> {
    const response = await fetch(endpoint, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Unable to update job card.");
    return data;
  }
  async function save(data: SettingCardInput) {
    setBusy(true); setError("");
    try {
      const saved = await request(draft ? "PUT" : "POST", { ...data, ...(draft ? { id: draft.id, revision: draft.revision } : {}) });
      setEntries(current => [saved, ...current.filter(entry => entry.id !== saved.id)]);
      setDraft(undefined); setMessage("Job card saved"); setDeleted(null);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save job card."); }
    finally { setBusy(false); }
  }
  async function changeDeleted(entry: SettingCard, restore: boolean) {
    setBusy(true); setError("");
    try {
      const result = await request(restore ? "PATCH" : "DELETE", { id: entry.id, revision: entry.revision });
      setEntries(current => restore ? [result, ...current.filter(card => card.id !== result.id)] : current.filter(card => card.id !== result.id));
      setDeleted(restore ? null : result); setConfirmDelete(null); setMessage(restore ? "Job card restored" : "Job card deleted");
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to update job card."); }
    finally { setBusy(false); }
  }
  return <div className={styles.page}>
    <div className={manager.workerBack}><Link href="/manager/gold?section=setting"><ArrowLeft size={16} aria-hidden="true"/>Setting workers</Link></div>
    {loading ? <p role="status">Loading job cards…</p> : !worker ? <div className={manager.empty}><p role="alert">{error}</p><button onClick={() => window.location.reload()}>Retry</button></div> : <>
      <div className={`${manager.workerTitle} ${styles.workerTitle}`}><div><span className={manager.eyebrow}>Gold · Setting</span><h1>{worker.name}</h1></div>{!worker.deleted && draft === undefined && <button onClick={() => { setDraft(null); setMessage(""); setError(""); }}><Plus size={16} aria-hidden="true"/>New job card</button>}</div>
      {worker.deleted && <p className={styles.readOnly}>This worker is deleted. Saved job cards are available to view.</p>}
      {draft !== undefined && !worker.deleted && <CardEditor key={draft?.id || "new"} entry={draft} onSave={save} onCancel={() => setDraft(undefined)} busy={busy}/>}
      {message && <DismissibleNotice message={message} disabled={busy} onDismiss={() => { setMessage(""); setDeleted(null); }}>{deleted && <button type="button" className={manager.secondary} disabled={busy} onClick={() => void changeDeleted(deleted, true)}>Undo delete</button>}</DismissibleNotice>}
      {confirmDelete && <section className={styles.confirm} role="alertdialog" aria-label="Delete setting job card"><p>Delete {confirmDelete.jobCardCode}?</p><div className={manager.actions}><button className={manager.secondary} disabled={busy} onClick={() => setConfirmDelete(null)}>Keep job card</button><button className={manager.danger} disabled={busy} onClick={() => void changeDeleted(confirmDelete, false)}>Confirm delete</button></div></section>}
      {error && <p className={manager.error} role="alert">{error}</p>}
      <div className={styles.historyHeading}><h2>Job cards</h2><span>{entries.length} records</span></div>
      {entries.length ? [...entries].sort((a,b) => b.sequenceNumber - a.sequenceNumber).map(entry => <article className={styles.card} key={entry.id}>
        <div className={styles.grid}><aside className={styles.meta}><strong>{entry.jobCardCode}</strong><span>Created</span><time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))} IST</time><span>{entry.karats.map(karat => `${karat} Karat`).join(" · ")}</span>{!worker.deleted && <div className={styles.cardActions}><button className={manager.secondary} disabled={busy || draft !== undefined} onClick={() => { setDraft(entry); setError(""); }}>Edit record</button><button className={manager.danger} disabled={busy || draft !== undefined} onClick={() => setConfirmDelete(entry)}>Delete job card</button></div>}</aside><div className={styles.items}>{entry.items.map((item, index) => <section className={styles.item} key={index}><header className={styles.itemHeader}><h3>Item {index + 1}</h3></header><div className={styles.sides}><SideDetails value={item.given} side="given"/><SideDetails value={item.received} side="received"/></div></section>)}</div></div>
      </article>) : <div className={manager.empty}><h3>No setting job cards yet</h3></div>}
    </>}
  </div>;
}
