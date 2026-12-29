/** Render a page inside the real providers (language, session, router). */
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { I18nProvider, type Lang } from "../lib/i18n";
import { SessionProvider } from "../lib/session";

// eslint-disable-next-line react-refresh/only-export-components
export function renderWithApp(ui: ReactNode, { lang = "hi", route = "/" }: { lang?: Lang; route?: string } = {}) {
  localStorage.setItem("taiyaar.lang", lang);
  return render(
    <MemoryRouter initialEntries={[route]}>
      <I18nProvider>
        <SessionProvider>{ui}</SessionProvider>
      </I18nProvider>
    </MemoryRouter>,
  );
}

export const ME = (over: Record<string, unknown> = {}) => ({
  user: { id: "u1", email: "meena@example.com", phone: null, lang: "hi" },
  founder: { id: "11111111-1111-4111-8111-111111111111", name: "Meena" },
  registered: false,
  draftStarted: false,
  verdict: null,
  plan: null,
  ...over,
});
