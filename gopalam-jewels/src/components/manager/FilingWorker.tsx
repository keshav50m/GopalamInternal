"use client";

import Link from "next/link";
import { formatWeight } from "@/lib/manager-weight-format";
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Plus, X } from "lucide-react";
import {
  compareJobCardCompletion,
  FILING_ROWS_PER_SIDE,
  parseFilingRows,
  validateJobCardKarat,
  type FilingEntry,
  type FilingWorkerData,
  type FilingField,
  type FilingRow,
  type FilingSide,
} from "@/lib/manager-filing";
import managerStyles from "@/app/manager/Manager.module.css";
import styles from "./FilingWorker.module.css";
import { filingTotals, polishWeightBonus, type CalculationRow } from "@/lib/filing-calculations";
import type { SettingHandoff } from "@/lib/manager-setting";
import DismissibleNotice from "./DismissibleNotice";
import FilingFieldPicker from "./FilingFieldPicker";
import GoldStageNav from "./GoldStageNav";
import JobCardDisclosure from "./JobCardDisclosure";

const SECTIONS = [
  {
    side: "given",
    title: "Given to worker",
    suggestions: ["Pieces", "Casting", "Taka", "Dandi", "Tar"],
  },
  {
    side: "received",
    title: "Received from worker",
    suggestions: ["Pieces", "Casting", "Taka", "Dandi", "Tar", "Scrap"],
  },
] as const;

type Worker = { id: string; name: string; deleted: boolean };
type DraftRow = FilingRow & { key: string; defaultName?: string };
type SavedEntry = FilingEntry & { fields?: FilingField[] };

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Asia/Kolkata",
});
const timeFormat = new Intl.DateTimeFormat("en-IN", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});
const fieldKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

function valuesFor(entry: FilingEntry, side: FilingSide) {
  const position = side === "given" ? "givenPosition" : "receivedPosition";
  return entry.values
    .filter(value => value[side].trim())
    .sort((a, b) => (a[position] ?? 0) - (b[position] ?? 0));
}

function withHandoffWeight(rows: CalculationRow[], handoff?: SettingHandoff): CalculationRow[] {
  if (!handoff) return rows;
  return [{ side: "given", fieldName: "Item weight", value: handoff.grossWeight }, ...rows.filter(row => row.side === "received")];
}

function SettingGivenDetails({ handoff }: { handoff: SettingHandoff }) {
  const rows = [
    ["Items sent", handoff.skuCount ?? handoff.itemCount],
    ["Gross weight", handoff.grossWeight],
    ["Color stone weight", handoff.colorStoneWeight],
    ["Diamond weight", handoff.diamondWeight],
  ];
  return <dl className={styles.savedValues}>
    {rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{name === "Items sent" ? value : formatWeight(value)}</dd></div>)}
  </dl>;
}

function SettingSourceLink({ handoff }: { handoff: SettingHandoff }) {
  const sources = handoff.sources ?? [handoff];
  return <>{sources.map(source => <Link key={source.sourceId} className={styles.settingSource}
    href={`/manager/gold/setting/${source.workerId}?card=${source.sourceId}`}>{source.code}{"receiptLabels" in source && source.receiptLabels?.length ? ` · ${source.receiptLabels.map(label=>label.replace(/Receipt /g,"SKU ")).join(", ")}` : ""}</Link>)}</>;
}

const formatTotal = (value: number | null) => value === null ? "Check numeric values" : formatWeight(value);

function WeightBonus({ value }: { value: string }) {
  const bonus = polishWeightBonus(value);
  return bonus === null ? null : <span className={styles.weightBonus}>(+{formatTotal(bonus)} · 1%)</span>;
}

function Wastage({ totals }: { totals: ReturnType<typeof filingTotals> }) {
  return <div className={styles.wastage} aria-live="polite"><div><span>Wastage</span><strong>{formatTotal(totals.wastage)}</strong></div><div><span>Wastage percentage</span><strong>{totals.percent === null ? "—" : `${totals.percent.toFixed(2)}%`}</strong></div></div>;
}

function CreatedAt({ value }: { value?: string }) {
  return (
    <div className={styles.created}>
      <span>Created</span>
      {value ? (
        <time dateTime={value}>
          <strong>{dateFormat.format(new Date(value))}</strong>
          <span>{timeFormat.format(new Date(value))} IST</span>
        </time>
      ) : (
        <span className={styles.whenSaved}>Set on save</span>
      )}
    </div>
  );
}

function DeleteJobCard({ entry, endpoint, onDeleted, disabled = false }: {
  entry: FilingEntry;
  endpoint: string;
  onDeleted: (entry: FilingEntry) => void;
  disabled?: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function remove() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: entry.id, revision: entry.revision }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to delete job card.");
      onDeleted(result);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to delete job card.");
    } finally {
      setBusy(false);
    }
  }
  return <div className={styles.deleteAction}>
    {confirming ? <>
      <span>Delete this job card?</span>
      <button type="button" className={managerStyles.secondary} disabled={busy || disabled} onClick={() => setConfirming(false)}>Keep job card</button>
      <button type="button" className={managerStyles.danger} disabled={busy || disabled} onClick={() => void remove()}>{busy ? "Deleting…" : "Confirm delete"}</button>
    </> : <button type="button" className={managerStyles.danger} disabled={disabled} onClick={() => setConfirming(true)}>Delete job card</button>}
    {error && <p role="alert" className={managerStyles.error}>{error}</p>}
  </div>;
}

function JobCardEditor({
  entry,
  fields,
  endpoint,
  onCancel,
  onSaved,
  onDeleted,
  hiddenFields,
  onHideField,
  prePolish,
  inline = false,
}: {
  entry: FilingEntry | null;
  fields: FilingField[];
  endpoint: string;
  onCancel: () => void;
  onSaved: (entry: SavedEntry) => void;
  onDeleted: (entry: FilingEntry) => void;
  hiddenFields: string[];
  onHideField: (name: string) => Promise<void>;
  prePolish: boolean;
  inline?: boolean;
}) {
  const headingId = useId();
  const editor = useRef<HTMLFormElement>(null);
  const nextKey = useRef(0);
  const focusKey = useRef("");
  const handoff = entry?.settingHandoff;
  const [rows, setRows] = useState<DraftRow[]>(() => SECTIONS.flatMap(({ side, suggestions: filingSuggestions }) => {
    if (handoff && side === "given") return [];
    const suggestions: readonly string[] = prePolish ? ["Pieces", "Item weight"] : filingSuggestions;
    const saved: DraftRow[] = entry ? valuesFor(entry, side).map(value => ({
      key: `${side}-${value.fieldId}`, side, fieldName: value.label, value: value[side],
    })) : [];
    const defaults: DraftRow[] = suggestions.map((fieldName, index) => {
      const existing = saved.find(row => fieldKey(row.fieldName) === fieldKey(fieldName));
      return existing || { key: `${side}-default-${index}`, side, fieldName, defaultName: fieldName, value: "" };
    });
    return [...defaults, ...saved.filter(row => !suggestions.some(name => fieldKey(name) === fieldKey(row.fieldName)))];
  }));
  const calculationRows = withHandoffWeight(rows, handoff);
  const totals = filingTotals(calculationRows, { prePolish });
  const [karats, setKarats] = useState<number[]>(entry?.karats ?? []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    editor.current?.focus({ preventScroll: inline });
  }, [inline]);

  function addRow(side: FilingSide) {
    const key = `row-${nextKey.current++}`;
    focusKey.current = key;
    setRows(current => [...current, { key, side, fieldName: "", value: "" }]);
  }

  function updateRow(key: string, property: "fieldName" | "value", value: string) {
    setRows(current => current.map(row => row.key === key ? { ...row, [property]: value } : row));
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const karatError = validateJobCardKarat(karats);
    if (karatError) {
      setError(karatError);
      return;
    }
    // Unused default fields can stay blank while the rest of the card is saved.
    const completedRows = handoff
      ? rows.filter(row => row.value.trim())
      : rows.filter(row => !row.defaultName || row.value.trim() || fieldKey(row.fieldName) !== fieldKey(row.defaultName));
    const result = handoff && !completedRows.length ? { rows: [] } : parseFilingRows(completedRows);
    if ("error" in result) {
      setError(result.error);
      return;
    }

    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: entry ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rows: result.rows,
          karats,
          ...(entry ? { id: entry.id, revision: entry.revision } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to save the job card.");
      onSaved(data);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to save the job card.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form ref={editor} tabIndex={-1} aria-labelledby={headingId} onSubmit={save} className={styles.card}>
      <header className={styles.cardHeader}>
        <h2 id={headingId}>{entry ? `Edit ${entry.jobCardCode || "job card"}` : "New job card"}</h2>
        {!prePolish && <p>Choose a saved field or type a new name beside its value.</p>}
        <fieldset className={styles.karats}><legend>Gold purity · Select one</legend>{[9, 14, 18, 22].map(karat => <label key={karat}><input type="checkbox" checked={karats.includes(karat)} disabled={saving || Boolean(handoff)} onChange={event => setKarats(current => event.target.checked ? [...current, karat] : current.filter(value => value !== karat))}/>{karat} Karat</label>)}</fieldset>
      </header>
      <div className={styles.ledger}>
        {handoff ? <div className={styles.savedMeta}>
<CreatedAt value={entry?.createdAt} /><SettingSourceLink handoff={handoff}/></div>
          : <CreatedAt value={entry?.createdAt} />}
        {SECTIONS.map(({ side, title, suggestions }) => {
          const names = new Map<string, string>();
          for (const label of [...fields.map(field => field.label), ...rows.map(row => row.fieldName.trim().replace(/\s+/g, " ")), ...suggestions]) {
            if (label && label.length <= 80 && !hiddenFields.includes(fieldKey(label)) && !names.has(fieldKey(label))) names.set(fieldKey(label), label);
          }
          const sideRows = rows.filter(row => row.side === side);
          return (
            <section key={side} className={styles.ledgerSide} aria-label={title}>
              <h3>{title}</h3>
              {handoff && side === "given" ? <SettingGivenDetails handoff={handoff}/> : <>
              <div className={styles.rowHeading} aria-hidden="true"><span>Field name</span><span>Value</span></div>
              {sideRows.map((row, index) => (
                <div className={styles.editRow} key={row.key}>
                  {prePolish ? <span className={styles.fixedField}>{row.fieldName}</span> : <FilingFieldPicker
                    label={`${title}, field name ${index + 1}`}
                    value={row.fieldName}
                    names={[...names.values()]}
                    disabled={saving}
                    autoFocus={row.key === focusKey.current}
                    onChange={value => updateRow(row.key, "fieldName", value)}
                    onRemove={onHideField}
                  />}
                  <div className={styles.valueWithBonus}><input
                    aria-label={`${title}, value ${index + 1}`}
                    value={row.value}
                    maxLength={500}
                    disabled={saving}
                    onChange={event => updateRow(row.key, "value", event.target.value)}
                  />{prePolish && side === "received" && fieldKey(row.fieldName) === "item weight" && row.value.trim() && <WeightBonus value={row.value} />}</div>
                  {!prePolish && <button
                    className={styles.removeRow}
                    type="button"
                    aria-label={`Remove ${title.toLowerCase()} row ${index + 1}`}
                    title="Remove row"
                    disabled={saving}
                    onClick={() => { setRows(current => current.filter(item => item.key !== row.key)); setError(""); }}
                  >
                    <X size={16} strokeWidth={1.6} aria-hidden="true" />
                  </button>}
                </div>
              ))}
              {!prePolish && <button
                type="button"
                className={styles.addRow}
                disabled={saving || sideRows.length >= FILING_ROWS_PER_SIDE}
                onClick={() => addRow(side)}
              >
                <Plus size={16} strokeWidth={1.6} aria-hidden="true" /> Add field
              </button>}
              </>}
              <div className={styles.sideTotal}><span>Total {side === "given" ? "given" : prePolish ? "pending" : "received"}</span><strong>{formatTotal(totals[prePolish && side === "received" ? "pending" : side])}</strong></div>
            </section>
          );
        })}
      </div>
      <Wastage totals={totals} />
      <footer className={styles.cardFooter}>
        {entry && <DeleteJobCard entry={entry} endpoint={endpoint} onDeleted={onDeleted} disabled={saving} />}
        {error && <p className={managerStyles.error} role="alert">{error}</p>}
        <div className={managerStyles.actions}>
          <button type="button" className={managerStyles.secondary} disabled={saving} onClick={onCancel}>Cancel</button>
          <button type="submit" disabled={saving}>{saving ? "Saving…" : "Save job card"}</button>
        </div>
      </footer>
    </form>
  );
}

export default function FilingWorker({ workerId, cardId, prePolish: beforePolish = false, afterPolish = false, initialData, initialError = "" }: {
  workerId: string; cardId?: string; prePolish?: boolean; afterPolish?: boolean; initialData?: FilingWorkerData; initialError?: string;
}) {
  const prePolish = beforePolish || afterPolish;
  const polishLabel = afterPolish ? "After setting" : "Before setting";
  const [deletedEntry, setDeletedEntry] = useState<FilingEntry | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [worker, setWorker] = useState<Worker | null>(initialData?.worker ?? null);
  const [hiddenFields, setHiddenFields] = useState<string[]>(initialData?.hiddenFields ?? []);
  const [fields, setFields] = useState<FilingField[]>(initialData?.fields ?? []);
  const [entries, setEntries] = useState<FilingEntry[]>(initialData?.entries ?? []);
  const [nextCursor, setNextCursor] = useState<FilingWorkerData["nextCursor"]>(initialData?.nextCursor ?? null);
  const [paging, setPaging] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(cardId ? [cardId.toLowerCase()] : []));
  const [loading, setLoading] = useState(!initialData && !initialError);
  const [draft, setDraft] = useState<FilingEntry | null | undefined>(undefined);
  const [error, setError] = useState(initialError);
  const [message, setMessage] = useState("");
  const endpoint = `/api/manager/gold/workers/${workerId}/${afterPolish ? "post-polish" : prePolish ? "pre-polish" : "filing"}`;

  useEffect(() => {
    if (initialData || initialError) return;
    const controller = new AbortController();
    async function load() {
      try {
        const card = afterPolish ? new URLSearchParams(window.location.search).get("card") : null;
        const url = card ? `${endpoint}?card=${encodeURIComponent(card)}` : endpoint;
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Unable to load job cards.");
        if (controller.signal.aborted) return;
        setWorker(data.worker);
        setFields(data.fields);
        setHiddenFields(data.hiddenFields ?? []);
        setEntries(data.entries);
        setNextCursor(data.nextCursor ?? null);
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Unable to load job cards.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [afterPolish, endpoint, initialData, initialError]);

  useEffect(() => {
    if (!afterPolish || loading) return;
    const card = new URLSearchParams(window.location.search).get("card");
    if (card) document.getElementById(`polish-card-${card}`)?.scrollIntoView({ block: "start" });
  }, [afterPolish, loading]);

  async function loadOlder() {
    if (nextCursor === null || paging) return;
    setPaging(true); setError("");
    try {
      const response = await fetch(`${endpoint}?before=${encodeURIComponent(nextCursor)}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Unable to load older job cards.");
      setEntries(current => [...new Map([...data.entries as FilingEntry[], ...current].map(card => [card.id, card])).values()]);
      setNextCursor(data.nextCursor ?? null);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to load older job cards.");
    } finally { setPaging(false); }
  }

  async function setCompleted(entry: FilingEntry, completed: boolean) {
    setCompleting(true); setError("");
    try {
      const response = await fetch(`/api/manager/gold/workers/${workerId}/completion`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stage: afterPolish ? "post-polish" : prePolish ? "pre-polish" : "filing", id: entry.id, revision: entry.revision, completed }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save completion.");
      setEntries(current => current.map(card => card.id === entry.id ? { ...card, completed, ...result } : card));
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save completion."); }
    finally { setCompleting(false); }
  }

  function openEditor(entry: FilingEntry | null) {
    setMessage("");
    setDraft(entry);
  }

  async function hideField(label: string) {
    const response = await fetch("/api/manager/gold/filing-fields", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ label }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Unable to remove field.");
    setHiddenFields(current => [...new Set([...current, result.normalizedLabel])]);
    setFields(current => current.filter(field => fieldKey(field.label) !== result.normalizedLabel));
  }

  function onSaved({ fields: savedFields, ...entry }: SavedEntry) {
    if (savedFields) {
      setFields(current => [...new Map([...current, ...savedFields].map(field => [field.id, field])).values()]);
    }
    setEntries(current => [entry, ...current.filter(item => item.id !== entry.id)]);
    setExpanded(current => new Set(current).add(entry.id));
    setDraft(undefined);
    setMessage("Job card saved");
  }

  function onDeleted(entry: FilingEntry) {
    setEntries(current => current.filter(item => item.id !== entry.id));
    setDraft(undefined);
    setDeletedEntry(entry);
    setError("");
    setMessage("Job card deleted");
  }

  async function undoDelete() {
    if (!deletedEntry) return;
    setRestoring(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deletedEntry.id, revision: deletedEntry.revision }),
      });
      const restored = await response.json();
      if (!response.ok) throw new Error(restored.error || "Unable to restore job card.");
      setEntries(current => [restored, ...current.filter(item => item.id !== restored.id)]);
      setExpanded(current => new Set(current).add(restored.id));
      setDeletedEntry(null);
      setMessage("Job card restored");
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to restore job card.");
    } finally {
      setRestoring(false);
    }
  }

  const orderedEntries = useMemo(() => [...entries]
    .sort((a, b) => compareJobCardCompletion(a, b) || (afterPolish
      ? (b.sequenceNumber ?? 0) - (a.sequenceNumber ?? 0)
      : b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))), [afterPolish, entries]);
  function renderEditor(entry: FilingEntry | null, inline = false) {
    return <JobCardEditor key={entry?.id ?? "new"} entry={entry} fields={fields} endpoint={endpoint}
      onCancel={() => setDraft(undefined)} onSaved={onSaved} onDeleted={onDeleted} hiddenFields={hiddenFields}
      onHideField={hideField} prePolish={prePolish} inline={inline} />;
  }
  return (
    <div className={styles.page}>
      <GoldStageNav active={prePolish ? "polish" : "filing"} polishPart={afterPolish ? "after" : "before"}/>
      <div className={managerStyles.workerBack}>
        <Link href={prePolish ? `/manager/gold?section=polish&polishPart=${afterPolish ? "after" : "before"}` : "/manager/gold"}><ArrowLeft size={16} aria-hidden="true" />{prePolish ? `${polishLabel} workers` : "Filing workers"}</Link>
      </div>
      {loading ? <p role="status">Loading job cards…</p> : !worker ? (
        <div className={managerStyles.empty}>
          <p role="alert">{error}</p>
          <button onClick={() => window.location.reload()}>Retry</button>
        </div>
      ) : (
        <>
          <div className={managerStyles.workerTitle}>
            <div><span className={managerStyles.eyebrow}>{prePolish ? `Gold · Polish · ${polishLabel}` : "Gold · Filing"}</span><h1>{worker.name}</h1></div>
            {!worker.deleted && draft === undefined && (
              <button onClick={() => openEditor(null)}><Plus size={16} aria-hidden="true" />New job card</button>
            )}
          </div>
          {worker.deleted && <p className={styles.deletedNotice}>This worker has been deleted. Saved job cards are available to view.</p>}
          {draft !== undefined && !worker.deleted && (!afterPolish || draft === null) && renderEditor(draft)}
          {(message || deletedEntry) && <DismissibleNotice message={message || "Job card deleted"} disabled={restoring} onDismiss={() => { setMessage(""); setDeletedEntry(null); }}>
            {deletedEntry && <button type="button" className={managerStyles.secondary} disabled={restoring} onClick={() => void undoDelete()}>{restoring ? "Restoring…" : "Undo delete"}</button>}
          </DismissibleNotice>}
          {worker && error && <p role="alert" className={managerStyles.error}>{error}</p>}
          <div className={styles.historyHeading}>
            <h2>Job cards</h2>
            <span>{entries.length} {nextCursor !== null ? "loaded" : entries.length === 1 ? "record" : "records"}</span>
          </div>
          {orderedEntries.length ? (
            <div className={styles.history}>
              {orderedEntries.map(entry => afterPolish && draft?.id === entry.id ? renderEditor(draft, true) : (
                <JobCardDisclosure key={entry.id} id={afterPolish ? `polish-card-${entry.id}` : undefined}
                  code={`${entry.completed ? "✓ " : ""}${entry.jobCardCode || "Job card"}`} detail={entry.completed ? "Completed" : undefined} createdAt={entry.createdAt} karats={entry.karats ?? []}
                  expanded={expanded.has(entry.id)}
                  onToggle={() => setExpanded(current => { const next = new Set(current); if (next.has(entry.id)) next.delete(entry.id); else next.add(entry.id); return next; })}>
                  {() => {
                    const values = { given: valuesFor(entry, "given"), received: valuesFor(entry, "received") };
                    const rows = SECTIONS.flatMap(({ side }) => values[side].map(value => ({ side, fieldName: value.label, value: value[side] })));
                    const totals = filingTotals(withHandoffWeight(rows, entry.settingHandoff), { prePolish });
                    return <>
                  <div className={styles.ledger}>
                    <div className={styles.savedMeta}>
                      <label className={styles.completion}><input type="checkbox" aria-label={`Mark ${entry.jobCardCode || "job card"} completed`} checked={entry.completed ?? false} disabled={worker.deleted || draft !== undefined || completing} onChange={event => void setCompleted(entry, event.target.checked)}/>Completed</label>
                      {entry.jobCardCode && <strong className={styles.jobCardCode}>{entry.jobCardCode}</strong>}
                      <CreatedAt value={entry.createdAt} />
                      {entry.settingHandoff && <SettingSourceLink handoff={entry.settingHandoff}/>}
                      {!!entry.karats?.length && <p className={styles.savedKarats}>{entry.karats.map(karat => `${karat} Karat`).join(" · ")}</p>}
                      {!worker.deleted && (
                        <div className={styles.savedActions}>
                          <button type="button" className={managerStyles.secondary} disabled={draft !== undefined || completing} onClick={() => openEditor(entry)}>Edit record</button>
                          <DeleteJobCard entry={entry} endpoint={endpoint} onDeleted={onDeleted} disabled={draft !== undefined || completing} />
                        </div>
                      )}
                    </div>
                    {SECTIONS.map(({ side, title }) => (
                        <section key={side} className={styles.ledgerSide} aria-label={title}>
                          <h3>{title}</h3>
                          {side === "given" && entry.settingHandoff ? <SettingGivenDetails handoff={entry.settingHandoff}/> : values[side].length ? (
                            <dl className={styles.savedValues}>
                              {values[side].map(row => <div key={row.fieldId}><dt>{row.label}</dt><dd>{fieldKey(row.label) === "pieces" ? row[side] : formatWeight(row[side])}{prePolish && side === "received" && fieldKey(row.label) === "item weight" && <WeightBonus value={row[side]} />}</dd></div>)}
                            </dl>
                          ) : <p className={styles.emptySide}>{side === "received" ? "Awaiting received details" : "No details recorded"}</p>}
                          <div className={styles.sideTotal}><span>Total {side === "given" ? "given" : prePolish ? "pending" : "received"}</span><strong>{formatTotal(totals[prePolish && side === "received" ? "pending" : side])}</strong></div>
                        </section>
                    ))}
                  </div>
                  <Wastage totals={totals} />
                    </>;
                  }}
                </JobCardDisclosure>
              ))}
            </div>
          ) : (
            <div className={managerStyles.empty}><h3>No job cards yet</h3></div>
          )}
          {nextCursor !== null && <button type="button" className={`${managerStyles.secondary} ${styles.loadOlder}`}
            disabled={paging} onClick={() => void loadOlder()}>{paging ? "Loading…" : "Load older job cards"}</button>}
        </>
      )}
    </div>
  );
}
