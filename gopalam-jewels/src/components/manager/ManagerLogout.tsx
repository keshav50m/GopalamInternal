"use client";
import { useState } from "react";
import styles from "@/app/manager/Manager.module.css";

export default function ManagerLogout() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/manager/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.replace("/login");
    } catch { setError("Unable to log out. Please try again."); setBusy(false); }
  }
  return <div className={styles.headerLogout}><button type="button" className={styles.secondary} disabled={busy} onClick={logout}>{busy ? "Logging out…" : "Logout"}</button>{error && <span className={styles.error} role="alert">{error}</span>}</div>;
}
