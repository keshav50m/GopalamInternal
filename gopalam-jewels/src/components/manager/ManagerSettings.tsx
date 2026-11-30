"use client";
import { FormEvent, useState } from "react";
import Link from "next/link";
import ManagerLogout from "@/components/manager/ManagerLogout";
import { UserRound, KeyRound, LogOut } from "lucide-react";
import styles from "@/app/manager/Manager.module.css";

export default function ManagerSettings({ username, email }: { username: string; email: string }) {
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const response = await fetch("/api/manager/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
      const data = await response.json();
      if (!response.ok) { setError(data.error || "Unable to change password"); return; }
      window.location.href = "/login?passwordChanged=1";
    } catch { setError("Unable to change password. Please try again."); }
    finally { setBusy(false); }
  }
  async function logout() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/manager/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.replace("/login");
    } catch { setError("Unable to log out. Please try again."); setBusy(false); }
  }
  return <main className={styles.shell}><div className={styles.container}>
    <header className={styles.header}><div className={styles.brand}>Gopalam Jewels</div><nav className={styles.nav} aria-label="Manager navigation"><Link href="/manager">Back to sections</Link><ManagerLogout /></nav></header>
    <div className={styles.intro}><span className={styles.eyebrow}>Manager workspace</span><h1>Manager admin</h1><p>Manage access to your manufacturing workspace</p></div>
    <div className={styles.panel}>
      <section className={styles.row}><div className={styles.heading}><UserRound aria-hidden="true"/><h2>Account</h2></div><dl className={styles.details}><div><dt>Username</dt><dd>{username}</dd></div><div><dt>Role</dt><dd>Manager</dd></div><div><dt>Recovery email</dt><dd>{email}</dd></div></dl></section>
      <section className={styles.row}><div className={styles.heading}><KeyRound aria-hidden="true"/><h2>Security</h2></div><div className={styles.content}><p className={styles.muted}>Change your password or receive a new one at your recovery email.</p>{changing ? <form className={styles.form} onSubmit={changePassword}><span className={styles.muted}>Use at least 10 characters, including a special character.</span><label className={styles.field}>Current password<input name="currentPassword" type="password" autoComplete="current-password" required/></label><label className={styles.field}>New password<input name="newPassword" type="password" autoComplete="new-password" minLength={10} required/></label><label className={styles.field}>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={10} required/></label><div className={styles.actions}><button disabled={busy}>Save password</button><button className={styles.secondary} type="button" disabled={busy} onClick={()=>setChanging(false)}>Cancel</button></div></form> : <div className={styles.actions}><button onClick={()=>setChanging(true)} disabled={busy}>Change password</button><a className={styles.button} href="/manager/forgot-password">Email a new password</a></div>}</div></section>
      <section className={styles.row}><div className={styles.heading}><LogOut aria-hidden="true"/><h2>Session</h2></div><div className={styles.content}><p className={styles.muted}>End your manager session on this device.</p><button className={styles.danger} disabled={busy} onClick={logout}>Log out</button></div></section>
    </div>{error && <p role="alert" className={styles.error}>{error}</p>}
    <p className={styles.footer}>Gopalam manufacturing · Account access</p>
  </div></main>;
}
