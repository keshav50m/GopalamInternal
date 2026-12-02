"use client";

import { useId, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import styles from "./JobCardDisclosure.module.css";

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
});

export default function JobCardDisclosure({ id, code, createdAt, karats, detail, expanded, onToggle, children }: {
  id?: string;
  code: string;
  createdAt: string;
  karats: number[];
  detail?: string;
  expanded: boolean;
  onToggle: () => void;
  children: () => ReactNode;
}) {
  const panelId = useId();
  return <article id={id} className={styles.card}>
    <h3 className={styles.heading}><button type="button" className={styles.toggle}
      aria-label={`${expanded ? "Collapse" : "Expand"} ${code}`} aria-expanded={expanded}
      aria-controls={panelId} onClick={onToggle}>
      <ChevronRight className={styles.chevron} size={16} strokeWidth={1.5} aria-hidden="true"/>
      <span className={styles.code}>{code}</span>
      <time dateTime={createdAt}>{dateFormat.format(new Date(createdAt))} IST</time>
      <span className={styles.meta}>{[karats.map(karat => `${karat} Karat`).join(" · "), detail].filter(Boolean).join(" · ")}</span>
    </button></h3>
    <div id={panelId} hidden={!expanded}>{expanded && children()}</div>
  </article>;
}
