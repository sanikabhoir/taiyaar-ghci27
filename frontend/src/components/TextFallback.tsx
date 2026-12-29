import { useRef, useState } from "react";
import { useI18n } from "../lib/i18n";

/**
 * Typing is always available (voice is optional).
 * onSubmit returns false (or rejects) when sending failed: the text is then kept so she does not lose it.
 * After a successful send the box is cleared and the cursor goes back to it. While busy the box stays
 * focusable (only sending is blocked), so focus is never lost.
 */
export function TextAnswer({
  onSubmit,
  disabled,
  id = "answer-text",
  label,
}: {
  onSubmit: (text: string) => void | boolean | Promise<void | boolean>;
  disabled?: boolean;
  id?: string;
  label?: string;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement | null>(null);
  const send = async () => {
    const text = value.trim();
    if (!text || disabled) return;
    let ok = true;
    try {
      ok = (await onSubmit(text)) !== false;
    } catch {
      ok = false;
    }
    if (ok) setValue("");
    input.current?.focus({ preventScroll: true });
  };
  return (
    <form
      className="flex w-full gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <label className="sr-only" htmlFor={id}>
        {label ?? t("common.typeHere")}
      </label>
      <input
        ref={input}
        id={id}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={t("common.typeHere")}
        aria-busy={disabled || undefined}
        autoComplete="off"
        className="min-h-12 min-w-0 flex-1 rounded-xl border-2 border-ink/50 bg-white px-3 text-lg"
      />
      <button type="submit" disabled={disabled} className="min-h-12 rounded-xl bg-brand px-4 font-bold text-white disabled:opacity-50">
        {t("common.send")}
      </button>
    </form>
  );
}
