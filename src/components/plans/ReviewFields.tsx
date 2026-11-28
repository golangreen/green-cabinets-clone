// Price my plans (owner review): small, fast form controls in the dark theme.
import { useEffect, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

const box =
  "h-11 w-full rounded-lg border border-border bg-input px-3 font-display text-[0.95rem] text-foreground transition-colors focus:border-primary focus:outline-none focus-visible:outline-none focus-visible:ring-0 disabled:opacity-50";

export function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`grid gap-1.5 ${className}`}>
      <span className="font-display text-[0.72rem] uppercase tracking-[0.16em] text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="font-display text-[0.75rem] text-muted-foreground">{hint}</span>}
    </label>
  );
}

/** Number input that keeps what the owner types until it is a valid number. */
export function NumberInput({
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  ariaLabel,
  className = "",
}: {
  value: number | undefined;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  ariaLabel?: string;
  className?: string;
}) {
  const [text, setText] = useState(value === undefined || Number.isNaN(value) ? "" : String(value));
  useEffect(() => {
    setText((t) => (Number(t) === value ? t : value === undefined || Number.isNaN(value) ? "" : String(value)));
  }, [value]);
  return (
    <span className={`relative block ${className}`}>
      <input
        type="text"
        inputMode="decimal"
        aria-label={ariaLabel}
        value={text}
        onChange={(e) => {
          const t = e.target.value.replace(/[^0-9.]/g, "");
          setText(t);
          const n = Number(t);
          if (t !== "" && Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) onChange(n);
        }}
        onBlur={() => {
          const n = Number(text);
          if (text === "" || !Number.isFinite(n)) setText(value === undefined ? "" : String(value));
          else if (step && (n * 100) % (step * 100) !== 0) {
            const r = Math.round(n / step) * step;
            setText(String(r));
            onChange(r);
          }
        }}
        className={`${box} pp-num ${suffix ? "pr-10" : ""}`}
      />
      {suffix && <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center font-display text-sm text-muted-foreground">{suffix}</span>}
    </span>
  );
}

export function SelectInput({
  value,
  onChange,
  children,
  ariaLabel,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <span className={`relative block ${className}`}>
      <select aria-label={ariaLabel} value={value} onChange={(e) => onChange(e.target.value)} className={`${box} appearance-none pr-9`}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </span>
  );
}

export function TextInput({ value, onChange, placeholder, ariaLabel, className = "" }: { value: string; onChange: (v: string) => void; placeholder?: string; ariaLabel?: string; className?: string }) {
  return <input type="text" aria-label={ariaLabel} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className={`${box} ${className}`} />;
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-11 items-center gap-3 rounded-lg border border-border bg-input px-3 text-left font-display text-[0.92rem] text-foreground transition-colors active:scale-[0.99]"
    >
      <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? "bg-primary" : "bg-foreground/20"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-background transition-transform duration-200 [transition-timing-function:var(--ease-out)] ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
      </span>
      {label}
    </button>
  );
}
