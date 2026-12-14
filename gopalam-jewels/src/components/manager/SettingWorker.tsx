"use client";

import Link from "next/link";
import SettingItemImage from "./SettingItemImage";
import { formatWeight } from "@/lib/manager-weight-format";
import { memo, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { ArrowLeft, Plus, X } from "lucide-react";
import { settingPostingItems, pendingSettingCount, blankSettingSide, settingCardCompleted, settingItemsInDisplayOrder, applySettingPostingUpdate, blankSettingItem, blankSettingMaterial, hasReceivedDetails, settingItems, parseSettingCard, type SettingItem, type SettingSide, type SettingCard, type SettingCardInput, type SettingPostingUpdate } from "@/lib/manager-setting";
import type { SettingWorkerData } from "@/lib/manager-setting-page";
import DismissibleNotice from "./DismissibleNotice";
import GoldStageNav from "./GoldStageNav";
import JobCardDisclosure from "./JobCardDisclosure";
import manager from "@/app/manager/Manager.module.css";
import styles from "./SettingWorker.module.css";

type SideName = "given" | "received";
const MATERIAL_FIELDS = [
  { key: "weight", label: "Weight", placeholder: "Weight", inputMode: "decimal", maxLength: 40 },
  { key: "pieces", label: "Pieces", placeholder: "Pcs", inputMode: "numeric", maxLength: 9 },
  { key: "barcode", label: "Barcode", placeholder: "Barcode", inputMode: "text", maxLength: 120 },
  { key: "name", label: "Name", placeholder: "Name", inputMode: "text", maxLength: 120 },
  { key: "size", label: "Size", placeholder: "Size", inputMode: "text", maxLength: 40 },
] as const;
const dateFormat = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

function Materials({ side, group, value, disabled, onChange }: {
  side: string; group: "colorStones" | "diamonds"; value: SettingSide; disabled: boolean; onChange: (side: SettingSide) => void;
}) {
  const title = group === "colorStones" ? "Color stone" : "Diamond";
  return <section className={styles.materials} aria-label={`${side} ${title}`}>

    {value[group].map((row, index) => <div className={styles.materialRow} key={index}>
      <span className={styles.rowLabel}>{title}{index > 0 ? ` ${index + 1}` : ""}</span>
      {MATERIAL_FIELDS.map(field => <input key={field.key} placeholder={field.placeholder} title={field.label}
        aria-label={`${side} ${title} ${index + 1} ${field.key}`} inputMode={field.inputMode}
        value={row[field.key] ?? ""} disabled={disabled} maxLength={field.maxLength}
        onChange={event => onChange({ ...value, [group]: value[group].map((item, position) => position === index ? { ...item, [field.key]: event.target.value } : item) })}/>)}
      <div className={styles.rowActions}><button className={styles.remove} type="button" disabled={disabled} aria-label={`Remove ${side} ${title} ${index + 1}`} onClick={() => onChange({ ...value, [group]: value[group].filter((_, position) => position !== index) })}><X size={12} aria-hidden="true"/></button>{index === value[group].length - 1 && <button className={styles.remove} type="button" disabled={disabled || value[group].length >= 100} aria-label={`Add ${side} ${title.toLowerCase()}`} title={`Add ${title.toLowerCase()}`} onClick={() => onChange({ ...value, [group]: [...value[group], blankSettingMaterial()] })}><Plus size={12} aria-hidden="true"/></button>}</div>
    </div>)}
    {value[group].length === 0 && <button className={styles.add} type="button" disabled={disabled || value[group].length >= 100} onClick={() => onChange({ ...value, [group]: [...value[group], blankSettingMaterial()] })}><Plus size={14} aria-hidden="true"/>Add {title.toLowerCase()}</button>}
  </section>;
}

function SelectionControl({ item, number, selected, repostable, disabled, onChange }: {
  item: SettingItem; number: number | string; selected: boolean; repostable: boolean; disabled: boolean; onChange: (checked: boolean) => void;
}) {
  if (!hasReceivedDetails(item)) return null;
  return <div className={styles.handoff}><label className={styles.transferCheck}>
    <input type="checkbox" aria-label={`Select item ${number} for After setting polish`}
      checked={(item.sentToAfterSettingPolish && !repostable) || selected} disabled={disabled || (item.sentToAfterSettingPolish && !repostable)}
      onChange={event => onChange(event.target.checked)}/>
    {item.sentToAfterSettingPolish ? "Posted to After setting polish" : "Select for After setting polish"}
  </label>{repostable && <span className={styles.repostHint}>Polish card deleted · Select to post again</span>}</div>;
}

function SideEditor({ side, value, disabled, onChange, itemNumber, receiptNumber, handoff }: { receiptNumber?: number; handoff?: ReactNode; side: SideName; value: SettingSide; disabled: boolean; onChange: (side: SettingSide) => void; itemNumber: number }) {
  const title = side === "given" ? "Given to worker" : "Received from worker";
  const context = `Item ${itemNumber}${receiptNumber ? ` SKU ${receiptNumber}` : ""} ${title}`;
  return <section className={styles.side} aria-label={context}>
    {handoff}
    <h3>{title}</h3>
    {side === "given" && <><label className={styles.field}>Item<input aria-label={`${context} Item`} value={value.item} maxLength={120} disabled={disabled} onChange={event => onChange({ ...value, item: event.target.value })}/></label>
    <div className={styles.sku}><span>SKU</span><input aria-label={`${context} SKU name`} placeholder="Name" value={value.sku.name} maxLength={120} disabled={disabled} onChange={event => onChange({ ...value, sku: { ...value.sku, name: event.target.value } })}/><input aria-label={`${context} SKU count`} placeholder="Count" value={value.sku.count} inputMode="numeric" maxLength={9} disabled={disabled} onChange={event => onChange({ ...value, sku: { ...value.sku, count: event.target.value } })}/></div></>}
    {side === "received" && <label className={styles.field}>SKU count<input aria-label={`${context} SKU count`} value={value.sku.count} inputMode="numeric" maxLength={9} disabled={disabled} onChange={event => onChange({ ...value, sku: { ...value.sku, count: event.target.value } })}/></label>}
    <div className={styles.numbers}>
      <label className={styles.field}>Gross weight<input aria-label={`${context} Gross weight`} value={value.grossWeight} inputMode="decimal" maxLength={40} disabled={disabled} onChange={event => onChange({ ...value, grossWeight: event.target.value })}/></label>
    </div>
    <Materials side={context} group="colorStones" value={value} disabled={disabled} onChange={onChange}/>
    <Materials side={context} group="diamonds" value={value} disabled={disabled} onChange={onChange}/>
    {side === "received" && <label className={styles.scrap}>Scrap<input aria-label={`${context} Scrap`} value={value.scrap} inputMode="decimal" maxLength={40} disabled={disabled} onChange={event => onChange({ ...value, scrap: event.target.value })}/></label>}
  </section>;
}

function SideDetails({ value, side, handoff }: { value: SettingSide; side: SideName; handoff?: ReactNode }) {
  return <section className={styles.side}>{handoff}<SideValues value={value} side={side}/></section>;
}

// Selecting a transfer changes checkbox state, not the many saved material cells beside it.
const SideValues = memo(function SideValues({ value, side }: { value: SettingSide; side: SideName }) {
  const scalar = [...(side === "given" ? [["Item", value.item], ["SKU name", value.sku.name]] : []), ["SKU count", value.sku.count], ["Gross weight", value.grossWeight], ...(side === "received" ? [["Scrap", value.scrap]] : [])];
  return <><h3>{side === "given" ? "Given to worker" : "Received from worker"}</h3>
    <dl className={styles.details}>{scalar.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{label === "Gross weight" || label === "Scrap" ? formatWeight(value) : value}</dd></div>)}</dl>
    {(["colorStones", "diamonds"] as const).map(group => value[group].length > 0 && <section className={styles.savedMaterials} key={group}><h4>{group === "colorStones" ? "Color stones" : "Diamonds"}</h4><table><thead><tr>{MATERIAL_FIELDS.map(field => <th scope="col" key={field.key}>{field.label}</th>)}</tr></thead><tbody>{value[group].map((row, index) => <tr key={index}>{MATERIAL_FIELDS.map(field => <td key={field.key}>{row[field.key] ? field.key === "weight" ? formatWeight(row[field.key]) : row[field.key] : "—"}</td>)}</tr>)}</tbody></table></section>)}
  </>;
});

function ReceiptEditor({ item, number, busy, onChange }: { item: SettingItem; number: number; busy: boolean; onChange: (changes: Partial<SettingItem>) => void }) {
  const receipts = item.receipts ?? [];
  return <div className={styles.receipts}>
    <p className={styles.receiptSummary}>Received {Number(item.received.sku.count || 0) + receipts.reduce((sum,row)=>sum+Number(row.received.sku.count || 0),0)} / {item.given.sku.count || "0"} · Pending {pendingSettingCount(item)}</p>
    {receipts.length > 0 && <h4>SKU 1</h4>}
    <SideEditor itemNumber={number} side="received" value={item.received} disabled={busy} onChange={received=>onChange({received})}/>
    {receipts.map((receipt,index)=><section className={styles.receipt} key={receipt.receiptId} aria-label={`Item ${number} SKU ${index+2}`}>
      <header className={styles.itemHeader}><h4>SKU {index+2}</h4>{!receipt.postPolishCardId && <button type="button" className={styles.removeItem} disabled={busy} onClick={()=>onChange({receipts:receipts.filter(row=>row.receiptId!==receipt.receiptId)})}>Remove SKU</button>}</header>
      <SideEditor itemNumber={number} receiptNumber={index+2} side="received" value={receipt.received} disabled={busy} onChange={received=>onChange({receipts:receipts.map(row=>row.receiptId===receipt.receiptId?{...row,received}:row)})}/>
    </section>)}
    {pendingSettingCount(item) > 0 && <button type="button" className={manager.secondary} disabled={busy || receipts.length>=99} onClick={()=>onChange({receivedWeightMode:true,receipts:[...receipts,{receiptId:crypto.randomUUID(),received:blankSettingSide(),allocatedColorStoneWeight:"",allocatedDiamondWeight:"",sentToAfterSettingPolish:false}]})}><Plus size={14}/>Add SKU</button>}
  </div>;
}

const newReceiptItem = (): SettingItem => ({ ...blankSettingItem(), receipts: [], receivedWeightMode: true });

function CardEditor({ workerId, entry, onCancel, onSave, busy: saving }: {
  workerId: string; entry: SettingCard | null; onCancel: () => void; onSave: (data: SettingCardInput) => Promise<void>;
  busy: boolean;
}) {
  const [uploading, setUploading] = useState(false);
  const busy = saving || uploading;
  const [data, setData] = useState<SettingCardInput>(() => entry ? { items: structuredClone(settingItems(entry)).map(item=>({...item,receipts:item.receipts ?? [],receivedWeightMode:true})), karats: [...entry.karats], afterPolishWorkerId: entry.afterPolishWorkerId } : { items: [newReceiptItem()], karats: [] });
  const [initialDraft] = useState(() => JSON.stringify(data));
  const [error, setError] = useState("");
  function closeEditor() {
    if (busy) return;
    if (JSON.stringify(data) !== initialDraft && !window.confirm("Discard unsaved changes and close this job card?")) return;
    onCancel();
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const parsed = parseSettingCard(data);
    if ("error" in parsed) { setError(parsed.error); return; }
    setError("");
    try {
      await onSave(parsed.data);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to save job card.");
    }
  }
  return <form onSubmit={save} className={`${styles.card} ${styles.editor}`} aria-label={entry ? "Edit setting job card" : "New setting job card"}>
    <header className={styles.cardHeader}><h2>{entry ? `Edit ${entry.jobCardCode}` : "New setting job card"}</h2><fieldset className={styles.karats}><legend>Gold purity · Select one</legend>{[9, 14, 18, 22].map(karat => <label key={karat}><input type="checkbox" checked={data.karats.includes(karat)} disabled={busy} onChange={event => setData({ ...data, karats: event.target.checked ? [...data.karats, karat] : data.karats.filter(value => value !== karat) })}/>{karat} Karat</label>)}</fieldset></header>
    <div className={styles.floatingSave}>
      <span>{entry?.jobCardCode ?? "New job card"}</span>
      <div className={manager.actions}>
        <button type="button" className={manager.secondary} disabled={busy} onClick={closeEditor}>Close edit</button>
        <button type="submit" disabled={busy}>{uploading ? "Uploading image…" : saving ? "Saving…" : "Save job card"}</button>
      </div>
    </div>
    <div className={styles.grid}><aside className={styles.meta}><span>Created</span>{entry ? <time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))} IST</time> : <span>Set on save</span>}<span>{data.items.length} {data.items.length === 1 ? "item" : "items"}</span><button className={styles.addItem} type="button" disabled={busy || data.items.length >= 100} onClick={() => setData(current => ({ ...current, items: [...current.items, newReceiptItem()] }))}><Plus size={16}/>Add item</button></aside><div className={styles.items}>
      {data.items.map((item, index) => {
        function updateItem(changes: Partial<SettingItem>) {
          setData(current => ({
            ...current,
            items: current.items.map((item, position) => position === index ? { ...item, ...changes } : item),
          }));
        }
        return <section className={styles.item} key={item.itemId ?? index} aria-label={`Item ${index + 1}`}>
          <header className={styles.itemHeader}>
            <h3>Item {index + 1}</h3>
            <SettingItemImage workerId={workerId} itemId={item.itemId} imageId={item.imageId} disabled={busy} onBusy={setUploading} onChange={imageId => updateItem({ imageId })}/>
            {data.items.length > 1 && <button type="button" className={styles.removeItem} disabled={busy}
              onClick={() => setData(current => ({ ...current, items: current.items.filter((_, position) => position !== index) }))}>
              <X size={14} aria-hidden="true"/>Remove item {index + 1}
            </button>}
          </header>
          <div className={styles.sides}>
            <SideEditor itemNumber={index+1} side="given" value={item.given} disabled={busy} onChange={given=>updateItem({given})}/>
            <ReceiptEditor item={item} number={index+1} busy={busy} onChange={updateItem}/>
          </div>
        </section>;
      })}
    </div></div>
    <footer className={styles.footer}><button type="button" className={styles.addItem}
      disabled={busy || data.items.length >= 100}
      onClick={() => setData(current => ({ ...current, items: [...current.items, newReceiptItem()] }))}>
      <Plus size={16}/>Add item</button>{error && <p role="alert" className={manager.error}>{error}</p>}<div className={manager.actions}><button type="button" disabled={busy} className={manager.secondary} onClick={closeEditor}>Cancel</button><button disabled={busy}>{busy ? "Saving…" : "Save job card"}</button></div></footer>
  </form>;
}

export default function SettingWorker({ workerId, cardId, initialData, initialError }: {
  workerId: string;
  cardId?: string;
  initialData?: SettingWorkerData;
  initialError: string;
}) {
  const worker = initialData?.worker;
  const polishWorkers = initialData?.polishWorkers ?? [];
  const [entries, setEntries] = useState<SettingCard[]>(initialData?.entries ?? []);
  const [nextCursor, setNextCursor] = useState<number | null>(initialData?.nextCursor ?? null);
  const [paging, setPaging] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(cardId ? [cardId.toLowerCase()] : []));
  const [selection, setSelection] = useState<Record<string, { revision: number; itemIds: string[] }>>({});
  const [destination, setDestination] = useState("");
  const [postedLinks, setPostedLinks] = useState<NonNullable<SettingCard["polishLinks"]>>([]);
  const [draft, setDraft] = useState<SettingCard | null | undefined>(undefined);
  const [deleted, setDeleted] = useState<SettingCard | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SettingCard | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const [message, setMessage] = useState("");
  const endpoint = `/api/manager/gold/workers/${workerId}/setting`;
  const sortedEntries = useMemo(() => [...entries].sort((a, b) => Number(settingCardCompleted(a)) - Number(settingCardCompleted(b)) || b.sequenceNumber - a.sequenceNumber), [entries]);
  useEffect(() => {
    if (cardId) document.getElementById(`setting-card-${cardId.toLowerCase()}`)?.scrollIntoView({ block: "start" });
  }, [cardId]);

  async function loadOlder() {
    if (nextCursor === null || paging) return;
    setPaging(true); setError("");
    try {
      const response = await fetch(`${endpoint}?before=${nextCursor}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setEntries(current => [...new Map([...data.entries as SettingCard[], ...current].map(card => [card.id, card])).values()]);
      setNextCursor(data.nextCursor);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to load older cards."); }
    finally { setPaging(false); }
  }

  async function request<T = SettingCard>(method: string, body: unknown): Promise<T> {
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
      setExpanded(current => new Set(current).add(saved.id));
      setSelection(current => { const next = { ...current }; delete next[saved.id]; return next; });
      setDraft(undefined); setMessage("Job card saved"); setDeleted(null);
    } finally { setBusy(false); }
  }
  function selectItem(entry: SettingCard, itemId: string, checked: boolean) {
    setSelection(current => {
      const itemIds = new Set(current[entry.id]?.itemIds ?? []);
      if (checked) itemIds.add(itemId);
      else itemIds.delete(itemId);
      const next = { ...current };
      if (itemIds.size) next[entry.id] = { revision: entry.revision, itemIds: [...itemIds] };
      else delete next[entry.id];
      return next;
    });
  }

  async function setCompleted(entry: SettingCard, itemId: string, completed: boolean) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}/completion`, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id, revision: entry.revision, itemId, completed }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to update completion.");
      setEntries(current => current.map(card => card.id === entry.id ? { ...card, revision: result.revision, updatedAt: result.updatedAt,
        items: card.items.map(item => item.itemId === itemId ? { ...item, completed } : item) } : card));
      setSelection(current => current[entry.id] ? { ...current, [entry.id]: { ...current[entry.id], revision: result.revision } } : current);
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to update completion."); }
    finally { setBusy(false); }
  }

  async function postSelection() {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${endpoint}/post`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ compact: true, workerId: destination, selections: Object.entries(selection).map(([id, selected]) => ({ id, ...selected })) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to post selected items.");
      const updates = new Map<string, SettingPostingUpdate>(data.updates.map((update: SettingPostingUpdate) => [update.id, update]));
      setEntries(current => current.map(card => {
        const update = updates.get(card.id);
        return update ? applySettingPostingUpdate(card, update) : card;
      }));
      setSelection({}); setPostedLinks(data.links); setMessage("Selected items posted to After setting polish");
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to post items."); }
    finally { setBusy(false); }
  }
  async function changeDeleted(entry: SettingCard, restore: boolean) {
    setBusy(true); setError("");
    try {
      const result = await request(restore ? "PATCH" : "DELETE", { id: entry.id, revision: entry.revision });
      setEntries(current => restore ? [result, ...current.filter(card => card.id !== result.id)] : current.filter(card => card.id !== result.id));
      setSelection(current => { const next = { ...current }; delete next[entry.id]; return next; });
      setDeleted(restore ? null : result); setConfirmDelete(null); setMessage(restore ? "Job card restored" : "Job card deleted");
      if (restore) setExpanded(current => new Set(current).add(result.id));
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to update job card."); }
    finally { setBusy(false); }
  }
  return <div className={styles.page}>
    <GoldStageNav active="setting"/>
    <div className={manager.workerBack}><Link href="/manager/gold?section=setting"><ArrowLeft size={16} aria-hidden="true"/>Setting workers</Link></div>
    {!worker ? <div className={manager.empty}><p role="alert">{initialError}</p><button onClick={() => window.location.reload()}>Retry</button></div> : <>
      <div className={`${manager.workerTitle} ${styles.workerTitle}`}><div><span className={manager.eyebrow}>Gold · Setting</span><h1>{worker.name}</h1></div>{!worker.deleted && draft === undefined && <button onClick={() => { setDraft(null); setMessage(""); setError(""); }}><Plus size={16} aria-hidden="true"/>New job card</button>}</div>
      {!worker.deleted && <section className={styles.postToolbar} aria-label="Post to After setting polish">
        <label>After setting polish worker
          <select aria-label="After setting polish worker" value={destination} disabled={busy || draft !== undefined} onChange={event => setDestination(event.target.value)}>
            <option value="">Choose worker</option>
            {polishWorkers.map(worker => <option key={worker.id} value={worker.id}>{worker.name}</option>)}
          </select>
        </label>
        <span>{Object.values(selection).reduce((count, selected) => count + selected.itemIds.length, 0)} selected</span>
        <button type="button" disabled={busy || draft !== undefined || !destination || !Object.keys(selection).length}
          onClick={() => void postSelection()}>{busy ? "Posting…" : "Post to After setting polish"}</button>
        {postedLinks.map(link => <Link key={link.id} href={`/manager/gold/polish/after-setting/${link.workerId}?card=${link.id}`}>{link.code}</Link>)}
      </section>}
      {worker.deleted && <p className={styles.readOnly}>This worker is deleted. Saved job cards are available to view.</p>}
      {draft === null && !worker.deleted && <CardEditor workerId={workerId} entry={null} onSave={save} onCancel={() => setDraft(undefined)} busy={busy}/>}
      {message && <DismissibleNotice message={message} disabled={busy} onDismiss={() => { setMessage(""); setDeleted(null); }}>{deleted && <button type="button" className={manager.secondary} disabled={busy} onClick={() => void changeDeleted(deleted, true)}>Undo delete</button>}</DismissibleNotice>}
      {confirmDelete && <section className={styles.confirm} role="alertdialog" aria-label="Delete setting job card"><p>Delete {confirmDelete.jobCardCode}?</p><div className={manager.actions}><button className={manager.secondary} disabled={busy} onClick={() => setConfirmDelete(null)}>Keep job card</button><button className={manager.danger} disabled={busy} onClick={() => void changeDeleted(confirmDelete, false)}>Confirm delete</button></div></section>}
      {error && <p className={manager.error} role="alert">{error}</p>}
      <div className={styles.historyHeading}><h2>Job cards</h2><span>{entries.length} {nextCursor ? "loaded" : entries.length === 1 ? "record" : "records"}</span></div>
      {entries.length ? sortedEntries.map(entry => draft?.id === entry.id
        ? <CardEditor workerId={workerId} key={entry.id} entry={draft} onSave={save} onCancel={() => setDraft(undefined)} busy={busy}/>
        : <JobCardDisclosure id={`setting-card-${entry.id}`} key={entry.id} code={`${settingCardCompleted(entry) ? "✓ " : ""}${entry.jobCardCode}`}
          createdAt={entry.createdAt} karats={entry.karats} expanded={expanded.has(entry.id)}
          detail={`${settingCardCompleted(entry) ? "Completed · " : ""}${entry.items.length} ${entry.items.length === 1 ? "item" : "items"}${selection[entry.id]?.itemIds.length ? ` · ${selection[entry.id].itemIds.length} selected` : ""}`}
          onToggle={() => setExpanded(current => { const next = new Set(current); if (next.has(entry.id)) next.delete(entry.id); else next.add(entry.id); return next; })}>
        {() => <>
        <div className={styles.savedDestination}>
          {entry.polishLinks?.map(link => <Link key={link.id}
            href={`/manager/gold/polish/after-setting/${link.workerId}?card=${link.id}`}>{link.code}</Link>)}
        </div>
        <div className={styles.grid}><aside className={styles.meta}><strong>{entry.jobCardCode}</strong><span>Created</span><time dateTime={entry.createdAt}>{dateFormat.format(new Date(entry.createdAt))} IST</time><span>{entry.karats.map(karat => `${karat} Karat`).join(" · ")}</span>{!worker.deleted && <div className={styles.cardActions}><button className={manager.secondary} disabled={busy || draft !== undefined} onClick={() => { setDraft(entry); setError(""); }}>Edit record</button><button className={manager.danger} disabled={busy || draft !== undefined} onClick={() => setConfirmDelete(entry)}>Delete job card</button></div>}</aside><div className={styles.items}>{settingItemsInDisplayOrder(entry.items).map(({ item, index }) => (
          <section className={styles.item} key={item.itemId}>
            <header className={styles.itemHeader}><h3>Item {index + 1}</h3><SettingItemImage workerId={workerId} itemId={item.itemId} imageId={item.imageId}/><label className={styles.completion}><input type="checkbox" aria-label={`Mark item ${index + 1} completed`} checked={item.completed ?? false} disabled={busy || draft !== undefined || worker.deleted} onChange={event => void setCompleted(entry, item.itemId!, event.target.checked)}/>Completed</label></header>
            <div className={styles.sides}>
              <SideDetails value={item.given} side="given"/>
              <div className={styles.receipts}>
                <p className={styles.receiptSummary}>Received {Number(item.received.sku.count || 0) + (item.receipts ?? []).reduce((sum,row)=>sum+Number(row.received.sku.count || 0),0)} / {item.given.sku.count || "0"} · Pending {pendingSettingCount(item)}</p>
                {settingPostingItems({items:[item]}).map((receipt,receiptIndex)=><section className={styles.receipt} key={receipt.itemId}>
                  {(item.receipts?.length ?? 0)>0 && <h4>SKU {receiptIndex+1}</h4>}
                  {(receiptIndex === 0 ? item.receiptCreatedAt : item.receipts?.[receiptIndex-1]?.createdAt) && <p className={styles.receiptSummary}>Recorded {dateFormat.format(new Date((receiptIndex === 0 ? item.receiptCreatedAt : item.receipts![receiptIndex-1].createdAt)!))} IST</p>}
                  <SideDetails value={receipt.received} side="received" handoff={
                    <SelectionControl item={receipt} number={`${index+1}${receiptIndex ? ` SKU ${receiptIndex+1}` : ""}`}
                      repostable={entry.repostableItemIds?.includes(receipt.itemId!) ?? false}
                      selected={selection[entry.id]?.itemIds.includes(receipt.itemId!) ?? false}
                      disabled={busy || draft !== undefined || worker.deleted}
                      onChange={checked=>selectItem(entry,receipt.itemId!,checked)}/>
                  }/>
                  {receipt.postPolishCardId && entry.polishLinks?.filter(link=>link.id===receipt.postPolishCardId).map(link=><Link className={styles.receiptLink} key={link.id} href={`/manager/gold/polish/after-setting/${link.workerId}?card=${link.id}`}>{link.code}</Link>)}
                </section>)}
              </div>
            </div>
          </section>
        ))}</div></div>
        </>}
      </JobCardDisclosure>) : <div className={manager.empty}><h3>No setting job cards yet</h3></div>}
      {nextCursor !== null && <button type="button" className={manager.secondary} disabled={paging} onClick={() => void loadOlder()}>{paging ? "Loading…" : "Load older job cards"}</button>}
    </>}
  </div>;
}
