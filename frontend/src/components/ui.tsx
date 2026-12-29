/** Small building blocks: large touch targets, clear focus, mobile first. */
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Link } from "react-router-dom";
import { useI18n } from "../lib/i18n";

export function Button({ variant = "primary", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger"; ref?: Ref<HTMLButtonElement> }) {
  const v =
    variant === "primary"
      ? "bg-brand text-white hover:bg-brand-dark"
      : variant === "danger"
        ? "bg-risk text-white"
        : "border-2 border-brand bg-white text-brand hover:bg-brand/5";
  return <button type="button" {...rest} className={`min-h-12 rounded-xl px-5 text-lg font-bold disabled:opacity-50 ${v} ${className}`} />;
}

export function Card({ title, children, className = "", testId }: { title?: ReactNode; children: ReactNode; className?: string; testId?: string }) {
  return (
    <section data-testid={testId} className={`rounded-2xl border-2 border-ink/10 bg-white p-4 shadow-sm sm:p-5 ${className}`}>
      {title && <h2 className="mb-3 text-xl font-bold">{title}</h2>}
      {children}
    </section>
  );
}

export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-4">
      <h1 className="text-2xl font-bold sm:text-3xl">{children}</h1>
      {sub && <p className="mt-1 text-ink/70">{sub}</p>}
    </div>
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "ok" | "warn" | "risk"; children: ReactNode }) {
  const c = { info: "border-sky-700 bg-sky-50", ok: "border-ok bg-green-50", warn: "border-warn bg-amber-50", risk: "border-risk bg-red-50" }[kind];
  return (
    <div role={kind === "risk" ? "alert" : "status"} className={`rounded-xl border-l-4 p-3 ${c}`}>
      {children}
    </div>
  );
}

/** Grey placeholder blocks in the shape of the page; screen readers hear "Loading". */
export function Loading({ cards = 2 }: { cards?: number }) {
  const { t } = useI18n();
  const bar = "rounded-lg bg-ink/10 motion-safe:animate-pulse";
  return (
    <div role="status" data-testid="skeleton" className="flex flex-col gap-4">
      <span className="sr-only">{t("common.loading")}</span>
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} aria-hidden className="flex flex-col gap-3 rounded-2xl border-2 border-ink/10 bg-white p-4 sm:p-5">
          <div className={`h-6 w-2/5 ${bar}`} />
          <div className={`h-4 w-full ${bar}`} />
          <div className={`h-4 w-4/5 ${bar}`} />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[0, 1, 2, 3].map((k) => (
              <div key={k} className={`h-14 ${bar}`} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <Notice kind="risk">
      <p>{t("common.loadFailed")}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-2" onClick={onRetry}>
          {t("common.retry")}
        </Button>
      )}
    </Notice>
  );
}

/** Shown on a section page when the business is not registered yet. */
export function NeedsRegistration() {
  const { t } = useI18n();
  return (
    <Card>
      <p className="mb-3 text-lg">{t("common.registerFirst")}</p>
      <Link to="/register" className="inline-flex min-h-12 items-center rounded-xl bg-brand px-5 text-lg font-bold text-white">
        {t("dash.registerCta")}
      </Link>
    </Card>
  );
}

export function Field({ label, error, hint, children, id }: { label: string; error?: string; hint?: string; children: ReactNode; id: string }) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children}
      {hint && !error && (
        <p className="text-sm text-ink/60" data-testid={`hint-${id.replace(/^f-/, "")}`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="text-sm font-semibold text-risk" role="alert" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  );
}

export const inputClass = "min-h-12 w-full rounded-xl border-2 border-ink/40 bg-white px-3 text-lg aria-[invalid=true]:border-risk";

export function SimulatedBadge({ label }: { label?: string }) {
  const { t } = useI18n();
  return (
    <span data-testid="simulated-badge" className="inline-block self-start rounded-md border-2 border-warn bg-amber-100 px-2 py-0.5 text-sm font-bold text-warn">
      {label ?? t("common.simulated")}
    </span>
  );
}

export function YesNo({ value, onChange, name, yes, no }: { value: boolean | undefined; onChange: (v: boolean) => void; name: string; yes: string; no: string }) {
  return (
    <div role="radiogroup" aria-label={name} className="flex gap-2">
      {[true, false].map((v) => (
        <label key={String(v)} className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-xl border-2 px-3 text-lg font-semibold ${value === v ? "border-brand bg-brand text-white" : "border-ink/40 bg-white"}`}>
          <input type="radio" name={name} aria-label={`${v ? yes : no}: ${name}`} className="sr-only" checked={value === v} onChange={() => onChange(v)} />
          {v ? yes : no}
        </label>
      ))}
    </div>
  );
}
