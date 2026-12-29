/** F26: a number box that already holds a value (a default such as 6 days, or a saved amount) selects it on focus,
 * so typing replaces it instead of making "612". The mouse-up right after a click would undo the selection: skip that one. */
import type { FocusEvent, MouseEvent } from "react";

export const selectOnFocus = {
  onFocus: (e: FocusEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (!el.value) return;
    el.select();
    el.dataset.justFocused = "1";
  },
  onMouseUp: (e: MouseEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    if (el.dataset.justFocused) {
      e.preventDefault();
      delete el.dataset.justFocused;
    }
  },
};
