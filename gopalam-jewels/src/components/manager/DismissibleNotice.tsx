"use client";
import { X } from "lucide-react";
import styles from "./DismissibleNotice.module.css";

export default function DismissibleNotice({ message, onDismiss, children, disabled = false }: {
  message: string;
  onDismiss: () => void;
  children?: React.ReactNode;
  disabled?: boolean;
}) {
  return <div className={styles.notice}>
    <p role="status">{message}</p>
    {children}
    <button type="button" className={styles.dismiss} aria-label="Dismiss notification" disabled={disabled} onClick={onDismiss}><X size={16} aria-hidden="true"/></button>
  </div>;
}
