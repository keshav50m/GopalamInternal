"use client";
import Link from "next/link";
import ManagerLogout from "@/components/manager/ManagerLogout";
import { FormEvent, useState } from "react";
import styles from "@/app/manager/Manager.module.css";
export default function ManagerAuth({ recovery = false }: { recovery?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const response = await fetch(`/api/manager/auth/${recovery ? "forgot-password" : "login"}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
      const data = await response.json();
      if (!response.ok) { setError(data.error || "Unable to complete your request"); return; }
      if (recovery) setMessage(data.message); else window.location.href = "/manager";
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  return <main className={styles.shell}><div className={styles.container}><header className={styles.header}><div className={styles.brand}>Gopalam Jewels</div><ManagerLogout /></header><div className={styles.auth}><div className={styles.panel}><h1>{recovery ? "Recover manager access" : "Manager login"}</h1><p className={styles.muted}>{recovery ? "A new password will be sent to your registered recovery email." : "Sign in to your manufacturing workspace"}</p><form className={styles.form} onSubmit={submit}><label className={styles.field}>Username<input name="username" defaultValue="Manager" autoComplete="username" required /></label>{!recovery && <label className={styles.field}>Password<input name="password" type="password" autoComplete="current-password" required /></label>}{error && <p role="alert" className={styles.error}>{error}</p>}{message && <p role="status" className={styles.success}>{message}</p>}<button disabled={busy}>{busy ? "Please wait…" : recovery ? "Send new password" : "Sign in"}</button><Link href={recovery ? "/login" : "/manager/forgot-password"}>{recovery ? "Back to main login" : "Forgot password?"}</Link></form></div><p className={styles.footer}>Gopalam manufacturing · Manager access</p></div></div></main>;
}
