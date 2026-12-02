"use client";

import Link from "next/link";
import { Gem, Hammer, Sparkles } from "lucide-react";
import styles from "./GoldStageNav.module.css";

const stages = [
  { id: "filing", label: "Filing", icon: Hammer },
  { id: "polish", label: "Polish", icon: Sparkles },
  { id: "setting", label: "Setting", icon: Gem },
] as const;
export type GoldStage = typeof stages[number]["id"];

export default function GoldStageNav({ active, polishPart = "before", onSelect, disabled = false }: {
  active: GoldStage;
  polishPart?: "before" | "after";
  onSelect?: (stage: GoldStage) => void;
  disabled?: boolean;
}) {
  return <nav className={styles.navigation} aria-label="Gold manufacturing sections">
    {stages.map(({ id, label, icon: Icon }) => {
      const content = <><Icon size={16} strokeWidth={1.5} aria-hidden="true"/>{label}</>;
      return onSelect
        ? <button key={id} type="button" className={styles.stage} aria-pressed={active === id}
            disabled={disabled} onClick={() => onSelect(id)}>{content}</button>
        : <Link key={id} className={styles.stage} aria-current={active === id ? "page" : undefined}
            href={`/manager/gold?section=${id}${id === "polish" ? `&polishPart=${polishPart}` : ""}`}>{content}</Link>;
    })}
  </nav>;
}
