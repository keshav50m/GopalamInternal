"use client";
import { useId, useRef, useState } from "react";
import { ChevronDown, X } from "lucide-react";
import styles from "./FilingWorker.module.css";

type Props = {
  label: string;
  value: string;
  names: string[];
  disabled: boolean;
  autoFocus?: boolean;
  onChange: (value: string) => void;
  onRemove: (name: string) => Promise<void>;
};

export default function FilingFieldPicker({ label, value, names, disabled, autoFocus, onChange, onRemove }: Props) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState("");
  const options = names.filter(name => name.toLowerCase().includes(query.toLowerCase()));

  function select(name: string) {
    onChange(name);
    input.current?.focus();
    setOpen(false);
    setQuery("");
    setActive(-1);
  }

  async function remove(name: string) {
    setRemoving(true);
    setError("");
    try {
      await onRemove(name);
      setActive(-1);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to remove field");
    } finally {
      setRemoving(false);
    }
  }

  return <div className={styles.fieldCombobox} onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
  }}>
    <div className={styles.fieldInput}>
      <input ref={input} autoFocus={autoFocus} role="combobox" aria-label={label} aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined} value={value} placeholder="Choose or type" maxLength={80} disabled={disabled || removing} autoComplete="off"
        onFocus={() => { setOpen(true); setQuery(""); }}
        onChange={event => { onChange(event.target.value); setQuery(event.target.value); setOpen(true); setActive(-1); }}
        onKeyDown={event => {
          if (event.key === "Escape") { event.preventDefault(); setOpen(false); }
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault(); setOpen(true);
            setActive(current => options.length ? (current + (event.key === "ArrowDown" ? 1 : options.length - 1) + options.length) % options.length : -1);
          }
          if (event.key === "Enter" && open && active >= 0 && options[active]) { event.preventDefault(); select(options[active]); }
        }}/>
      <button type="button" className={styles.dropdownToggle} aria-label={`Show fields for ${label}`} disabled={disabled || removing} onClick={() => { setOpen(current => !current); setQuery(""); }}><ChevronDown size={16} aria-hidden="true"/></button>
    </div>
    {open && <div className={styles.fieldMenu}>
      <div id={listId} role="listbox" aria-label={`Fields for ${label}`}>
        {options.map((name, index) => <div className={styles.fieldOption} key={name}>
          <button type="button" role="option" id={`${listId}-${index}`} aria-selected={active === index} disabled={disabled || removing} onMouseDown={event => event.preventDefault()} onClick={() => select(name)}>{name}</button>
          <button type="button" className={styles.removeSuggestion} aria-label={`Remove ${name} from dropdown`} title="Remove from dropdown" disabled={disabled || removing} onMouseDown={event => event.preventDefault()} onClick={() => void remove(name)}><X size={14} aria-hidden="true"/></button>
        </div>)}
        {!options.length && <p className={styles.noSuggestions}>Type a new field name</p>}
      </div>
      {error && <p className={styles.pickerError} role="alert">{error}</p>}
    </div>}
  </div>;
}
