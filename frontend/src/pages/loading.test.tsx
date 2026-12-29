/** One shared fetch per page (also in React StrictMode), stale requests cancelled, skeletons while loading. */
import { act, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { I18nProvider } from "../lib/i18n";
import { SessionProvider, useSession } from "../lib/session";
import { tokenStore } from "../lib/api";
import { fetchRoutes } from "../test/fetchRoutes";
import { project } from "../test/project";
import { ME } from "../test/render";

const GROWTH = {
  monthly: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, sales: 100, surplus: 50, loanPayment: 10, cashAfterLoan: 40, cumulativeCash: 40 * (i + 1) })),
  yearly: [{ year: 1, sales: 1200, operatingProfit: 600, netProfit: 500, debtService: 120, dscr: 2 }],
};
const CHECKINS = { weeks: [], unit: "garments", unitOne: "garment", planPerDay: 5, nextWeek: 1, maxWeeks: 13, simulateUpTo: 6, problems: [] };
const FID = ME().founder.id;

let changeLang: (l: "hi" | "en") => void = () => {};
function Grab() {
  const s = useSession();
  changeLang = s.changeLang;
  return null;
}
const open = (route: string) => {
  localStorage.setItem("taiyaar.lang", "en");
  tokenStore.set("t");
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[route]}>
        <I18nProvider>
          <SessionProvider>
            <Grab />
            <App />
          </SessionProvider>
        </I18nProvider>
      </MemoryRouter>
    </StrictMode>,
  );
};
const ME_EN = ME({ registered: true, verdict: "READY", plan: "full", user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } });

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("page loading", () => {
  it.each(["/", "/growth"])("%s asks for the project, the session and the settings once each", async (route) => {
    const calls = fetchRoutes([["/api/me", ME_EN], ["/api/config", { voiceEnabled: false, quotationPhotoEnabled: false }], ["/growth", GROWTH], ["/api/checkins", CHECKINS], ["/api/project/", project()]]);
    open(route);
    await waitFor(() => expect(screen.getByTestId(route === "/" ? "verdict-card" : "growth-monthly")).toBeInTheDocument());
    const count = (end: string) => calls.filter((c) => c.url.endsWith(end)).length;
    expect(count(`/api/project/${FID}`)).toBe(1);
    expect(count("/api/me")).toBe(1);
    expect(count("/api/config")).toBe(1);
  });

  it("shows a skeleton, with the words only for screen readers, while the page loads", async () => {
    fetchRoutes([["/api/me", ME_EN], ["/api/config", {}], ["/api/project/", () => new Promise(() => {})]]);
    open("/");
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument());
    const s = await screen.findByTestId("skeleton");
    expect(s).toHaveAttribute("role", "status");
    expect(screen.getByText("Loading…")).toHaveClass("sr-only");
  });

  it("changing the language cancels the request that is no longer needed", async () => {
    const signals: Array<{ lang: string; signal?: AbortSignal | null }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init?: RequestInit) => {
        if (url.includes("/api/project/")) {
          signals.push({ lang: (init?.headers as Record<string, string>)["X-Taiyaar-Lang"], signal: init?.signal });
          return new Promise(() => {});
        }
        return Promise.resolve(new Response(JSON.stringify(url.includes("/api/me") ? ME_EN : {}), { status: 200 }));
      }),
    );
    open("/");
    await waitFor(() => expect(signals).toHaveLength(1));
    act(() => changeLang("hi"));
    await waitFor(() => expect(signals).toHaveLength(2));
    expect(signals.map((s) => s.lang)).toEqual(["en", "hi"]);
    expect(signals[0].signal?.aborted).toBe(true);
    expect(signals[1].signal?.aborted).toBe(false);
  });
});
