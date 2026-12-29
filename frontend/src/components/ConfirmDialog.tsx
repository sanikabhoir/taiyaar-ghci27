/** In-app yes/cancel dialog in her language (replaces the browser's window.confirm, which is English-only and easy to miss). */
import { useEffect, useRef } from "react";
import { Button } from "./ui";

export function ConfirmDialog({
  open,
  text,
  yes,
  no,
  danger,
  onYes,
  onNo,
}: {
  open: boolean;
  text: string;
  yes: string;
  no: string;
  danger?: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const noRef = useRef(onNo);
  noRef.current = onNo;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus(); // the safe choice has the focus
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") noRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-3 sm:items-center" onClick={onNo}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-text"
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p id="confirm-text" className="text-lg font-semibold">
          {text}
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
          <Button variant={danger ? "danger" : "primary"} onClick={onYes} className="flex-1">
            {yes}
          </Button>
          <Button ref={cancelRef} variant="secondary" onClick={onNo} className="flex-1">
            {no}
          </Button>
        </div>
      </div>
    </div>
  );
}
