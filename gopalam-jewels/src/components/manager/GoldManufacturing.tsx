"use client";
import { FormEvent, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Plus, UserRound, ChevronRight, Hammer, Sparkles, Gem, Trash2, X } from "lucide-react";
import { formatGrams, milligrams } from "@/lib/manager-gold";
import styles from "@/app/manager/Manager.module.css";
import DismissibleNotice from "./DismissibleNotice";
import rosterStyles from "./WorkerRoster.module.css";

const SECTIONS = [{ id: "filing", label: "Filing", icon: Hammer }, { id: "polish", label: "Polish", icon: Sparkles }, { id: "setting", label: "Setting", icon: Gem }] as const;
type Section = typeof SECTIONS[number]["id"];
type Worker = { id: string; name: string; stage: Section; deleted: boolean };

export default function GoldManufacturing() {
  const [polishPart, setPolishPart] = useState<"before" | "after">("before");
  const [section, setSection] = useState<Section>("filing");
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [balance, setBalance] = useState("");
  const [savedBalance, setSavedBalance] = useState("");
  const [balanceRevision, setBalanceRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editBalance, setEditBalance] = useState(false);
  const [addingWorker, setAddingWorker] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [hideDeleted, setHideDeleted] = useState(false);
  const [message, setMessage] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("section") === "polish") setSection("polish");
    let active = true;
    (async () => {
      try {
        const responses = await Promise.all([fetch("/api/manager/gold", { cache: "no-store" }), fetch("/api/manager/gold/workers?includeDeleted=1", { cache: "no-store" })]);
        const data = await Promise.all(responses.map(response => response.json()));
        responses.forEach((response, index) => { if (!response.ok) throw new Error(data[index].error || "Unable to load gold workspace"); });
        if (active) { setSavedBalance(data[0].openingBalance); setBalanceRevision(data[0].balanceRevision); setWorkers(data[1]); }
      } catch (error) { if (active) { setLoadFailed(true); setError(error instanceof Error ? error.message : "Unable to load gold workspace"); } }
      finally { if (active) setLoading(false); }
    })();
    return () => { active = false; };
  }, []);
  async function saveBalance(event: FormEvent) {
    event.preventDefault(); setError(""); setMessage("");
    if (milligrams(balance) === null || milligrams(balance) === 0) { setError("Enter a positive amount to add with up to 3 decimal places."); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/manager/gold/balance", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: balance, revision: balanceRevision }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setSavedBalance(data.openingBalance); setBalance(""); setBalanceRevision(data.balanceRevision); setEditBalance(false); setMessage("Balance added");
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save balance"); }
    finally { setBusy(false); }
  }
  function selectSection(next: Section) {
    setSection(next); setAddingWorker(false); setName(""); setError(""); setMessage("");
    setConfirmingDelete(null);
  }
  async function saveWorker(event: FormEvent) {
    event.preventDefault(); setError(""); setMessage(""); setBusy(true);
    try {
      const response = await fetch("/api/manager/gold/workers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, stage: section }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setWorkers(current => [...current, data].sort((a, b) => a.name.localeCompare(b.name)));
      setName(""); setAddingWorker(false); setMessage("Worker added"); addButton.current?.focus();
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to add worker"); }
    finally { setBusy(false); }
  }
  async function updateWorkerStatus(worker: Worker, deleted: boolean) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(`/api/manager/gold/workers/${worker.id}`, { method: deleted ? "DELETE" : "PATCH" });
      const updated: Worker & { error?: string } = await response.json();
      if (!response.ok) throw new Error(updated.error ?? "Unable to update the worker.");
      setWorkers(current => current.map(item => item.id === worker.id ? updated : item));
      setConfirmingDelete(null);
      if (updated.deleted) setHideDeleted(false);
      setMessage(updated.deleted ? "Worker deleted. You can restore them from Deleted workers." : "Worker restored.");
      requestAnimationFrame(() => addButton.current?.focus());
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to update the worker.");
    } finally {
      setBusy(false);
    }
  }
  const currentSection = SECTIONS.find(item => item.id === section)!;
  const visibleWorkers = workers.filter(worker => worker.stage === section && !worker.deleted);
  const deletedWorkers = workers.filter(worker => worker.stage === section && worker.deleted);

  function workerIdentity(worker: Worker) {
    return (
      <>
        <UserRound size={20} strokeWidth={1.5} aria-hidden="true" />
        <span>{worker.name}</span>
      </>
    );
  }

  function workerRow(worker: Worker) {
    const confirming = confirmingDelete === worker.id;
    return (
      <li key={worker.id}>
        <div className={rosterStyles.row}>
          {worker.stage === "filing" || worker.stage === "polish" ? (
            <Link href={worker.stage === "polish" ? `/manager/gold/polish/before-setting/${worker.id}` : `/manager/gold/filing/${worker.id}`} className={rosterStyles.workerLink}>
              {workerIdentity(worker)}
              <ChevronRight size={18} aria-hidden="true" />
            </Link>
          ) : (
            <div className={rosterStyles.workerName}>{workerIdentity(worker)}</div>
          )}
          {worker.deleted ? (
            <button type="button" className={`${styles.secondary} ${rosterStyles.restoreButton}`} aria-label={`Restore ${worker.name}`} disabled={busy} onClick={() => updateWorkerStatus(worker, false)}>
              Restore
            </button>
          ) : (
            <button
              type="button"
              id={`delete-action-${worker.id}`}
              className={rosterStyles.deleteButton}
              aria-label={`Delete ${worker.name}`}
              aria-expanded={confirming}
              aria-controls={confirming ? `delete-worker-${worker.id}` : undefined}
              disabled={busy}
              onClick={() => { setConfirmingDelete(confirming ? null : worker.id); setError(""); setMessage(""); }}
            >
              <Trash2 size={16} aria-hidden="true" /> Delete
            </button>
          )}
        </div>
        {confirming && (
          <div id={`delete-worker-${worker.id}`} className={rosterStyles.confirmDelete}>
            <div>
              <strong>Delete {worker.name}?</strong>
              <p>{worker.stage !== "setting" ? "Their saved job cards stay available under Deleted workers." : "You can restore this worker from Deleted workers."}</p>
            </div>
            <div className={styles.actions}>
              <button type="button" className={styles.secondary} disabled={busy} onClick={() => {
                setConfirmingDelete(null);
                document.getElementById(`delete-action-${worker.id}`)?.focus();
              }}>Cancel</button>
              <button type="button" className={rosterStyles.confirmButton} disabled={busy} onClick={() => updateWorkerStatus(worker, true)}>
                {busy ? "Deleting…" : "Delete worker"}
              </button>
            </div>
          </div>
        )}
      </li>
    );
  }
  return <>
    <div className={`${styles.intro} ${styles.goldIntro}`}><span className={styles.eyebrow}>Gold Jewellery</span><h1>Gold manufacturing</h1></div>
    {loading ? <p role="status">Loading gold workspace…</p> : loadFailed ? <div className={styles.empty}><p role="alert">{error}</p><button onClick={() => window.location.reload()}>Retry loading</button></div> : <>
      <section className={styles.balanceBar} aria-labelledby="opening-balance">
        <div className={styles.balanceLabel}><h2 id="opening-balance">Opening gold balance</h2><span className={styles.balanceFigure}>{formatGrams(savedBalance)} <small>g</small></span></div>
        {editBalance ? <form onSubmit={saveBalance} className={styles.compactBalanceForm}><label className={styles.srOnly} htmlFor="gold-balance">Amount to add (g)</label><input id="gold-balance" aria-label="Amount to add (g)" autoFocus value={balance} onChange={event => setBalance(event.target.value)} type="number" min="0.001" step="0.001" required disabled={busy}/><button disabled={busy}>{busy ? "Adding…" : "Add balance"}</button><button type="button" className={styles.secondary} disabled={busy} onClick={() => { setBalance(""); setEditBalance(false); }}>Cancel</button></form> : <button className={styles.secondary} disabled={busy} onClick={() => { setBalance(""); setEditBalance(true); }}>Add balance</button>}
      </section>
      <div className={styles.stageTabs} role="tablist" aria-label="Gold manufacturing sections">
        {SECTIONS.map((item, index) => <button key={item.id} type="button" role="tab" id={`tab-${item.id}`} aria-selected={section === item.id} aria-controls={`panel-${item.id}`} tabIndex={section === item.id ? 0 : -1} disabled={busy} onClick={() => selectSection(item.id)} onKeyDown={event => {
          let target = index;
          if (event.key === "ArrowRight") target = (index + 1) % SECTIONS.length;
          else if (event.key === "ArrowLeft") target = (index + SECTIONS.length - 1) % SECTIONS.length;
          else if (event.key === "Home") target = 0;
          else if (event.key === "End") target = SECTIONS.length - 1;
          else return;
          event.preventDefault(); selectSection(SECTIONS[target].id); document.getElementById(`tab-${SECTIONS[target].id}`)?.focus();
        }}><item.icon size={20} strokeWidth={1.5} aria-hidden="true"/><span>{item.label}</span></button>)}
      </div>
      {section === "polish" && <div className={rosterStyles.polishParts} role="group" aria-label="Polish stages">
        <button type="button" aria-pressed={polishPart === "before"} disabled={busy} onClick={() => { setPolishPart("before"); setAddingWorker(false); }}>Before setting</button>
        <button type="button" aria-pressed={polishPart === "after"} disabled={busy} onClick={() => { setPolishPart("after"); setAddingWorker(false); }}>After setting</button>
      </div>}
      {section === "polish" && polishPart === "after" ? <section role="tabpanel" id="panel-polish" aria-labelledby="tab-polish" className={styles.placeholder}><h2>After setting</h2><p>Under construction</p></section> : <>
      <section role="tabpanel" id={`panel-${section}`} aria-labelledby={`tab-${section}`} className={`${styles.workerPanel} ${rosterStyles.roster}`}>
        <div className={styles.workerPanelHeading}><div><h2>{section === "polish" ? "Before setting polish" : currentSection.label} workers</h2><p>{visibleWorkers.length} {visibleWorkers.length === 1 ? "worker" : "workers"}</p></div><button ref={addButton} type="button" disabled={busy || addingWorker} onClick={() => { setAddingWorker(true); setError(""); setMessage(""); }}><Plus size={16} aria-hidden="true"/>Add worker</button></div>
        {addingWorker && <form onSubmit={saveWorker} className={styles.addWorkerForm}><label className={styles.field}>Worker name<input autoFocus name="workerName" value={name} onChange={event => setName(event.target.value)} maxLength={80} required disabled={busy} autoComplete="off"/></label><div className={styles.actions}><button disabled={busy || !name.trim()}>{busy ? "Adding…" : "Save worker"}</button><button className={styles.secondary} type="button" disabled={busy} onClick={() => { setAddingWorker(false); setName(""); setError(""); addButton.current?.focus(); }}>Cancel</button></div></form>}
        {visibleWorkers.length ? (
          <ul className={rosterStyles.list}>{visibleWorkers.map(workerRow)}</ul>
        ) : !addingWorker && <div className={styles.workerEmpty}><UserRound size={24} strokeWidth={1.5} aria-hidden="true"/><h3>No active {currentSection.label.toLowerCase()} workers</h3><p>Add a worker to this section</p></div>}
        {deletedWorkers.length > 0 && !hideDeleted && (
          <div className={rosterStyles.deletedSection}>
          <details key={section} className={rosterStyles.deletedList}>
            <summary>Deleted workers <span>({deletedWorkers.length})</span></summary>
            <ul className={rosterStyles.list}>{deletedWorkers.map(workerRow)}</ul>
          </details>
          <button type="button" className={rosterStyles.dismissDeleted} onClick={() => setHideDeleted(true)} aria-label="Dismiss deleted workers section"><X size={16} aria-hidden="true" /></button>
          </div>
        )}
      </section>
      </>}
      {error && <p role="alert" className={styles.error}>{error}</p>}{message && <DismissibleNotice message={message} onDismiss={() => setMessage("")} />}
    </>}
  </>;
}
