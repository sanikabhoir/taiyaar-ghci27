/** Browser-test findings shown on the pages: A1, A2, A4, C14, C15, D17. */
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../App";
import { fetchRoutes } from "../test/fetchRoutes";
import { project } from "../test/project";
import { ME, renderWithApp } from "../test/render";

const CONFIG = { voiceEnabled: false, quotationPhotoEnabled: false };
const me = () => ME({ registered: true, user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } });
const business = (p = project()) => {
  localStorage.setItem("taiyaar.token", "tok");
  fetchRoutes([["/api/config", CONFIG], ["/api/me", me()], ["/api/quotation/", { latest: null }, "GET"], ["/api/project/", p], ["/api/outputs/", {}]]);
  renderWithApp(<App />, { route: "/business", lang: "en" });
};

describe("Know your business: figures", () => {
  it("A1: the full bank loan, the subsidy kept by the bank, and the effective loan as information", async () => {
    business();
    const figs = await screen.findByTestId("figures");
    const row = (label: RegExp) => within(figs).getByText(label).parentElement!;
    expect(row(/^Bank loan$/)).toHaveTextContent("₹1,07,635");
    expect(row(/kept by the bank for 3 years/)).toHaveTextContent("₹39,655");
    expect(row(/Loan after the subsidy is adjusted/)).toHaveTextContent("₹67,980");
  });
  it("A4 + C14: break-even and daily sales needed are separate, with proper unit nouns", async () => {
    business();
    const figs = await screen.findByTestId("figures");
    expect(within(figs).getByText("Sales to cover costs").parentElement).toHaveTextContent("1.5 garments a day");
    expect(within(figs).getByText(/Daily sales needed/).parentElement).toHaveTextContent("2 garments a day");
    expect(figs).not.toHaveTextContent(/garment stitched|unit \(/);
  });
  it("C15: plain words, no DSCR or moratorium on her page", async () => {
    business();
    await screen.findByTestId("figures");
    expect(document.body).not.toHaveTextContent(/DSCR|moratorium|times the instalment/i);
    expect(screen.getByText("Can you pay the instalment?").parentElement).toHaveTextContent("Yes, comfortably");
    expect(screen.getByText(/A new business sells less at first/)).toHaveTextContent("50%");
  });
  it("A2: a READY plan with a risk says 'Ready, with one risk' and the stress test agrees", async () => {
    const risk = { code: "stress_delay", textEn: "If work starts 3 months late, money runs short in month 2.", textHi: "…", fixEn: "Keep some savings aside.", fixHi: "…" };
    business(project({}, { risks: [risk], delayCanPay: false }));
    expect(await screen.findByTestId("biz-headline")).toHaveTextContent("Ready, with one risk");
    expect(screen.getByTestId("stress")).toHaveTextContent("✖");
  });
  it("A2: READY with both tests passing shows the plain headline", async () => {
    business();
    expect(await screen.findByTestId("biz-headline")).toHaveTextContent("You are ready for the loan");
    expect(screen.getByTestId("stress")).not.toHaveTextContent("✖");
    expect(screen.getByTestId("stress")).toHaveTextContent("interest-only");
  });
});

describe("D17: scheme answers from Taiyaar's settings", () => {
  it("say so in the source line and the footer, with no document section", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", me()],
      ["/api/schemes/checklist/", { checklist: [], todo: [] }],
      ["/api/schemes/ask", {
        found: true, answer: "From scheme settings (not yet verified against the official document): ₹39,655.", crossLanguage: false, scheme: "pmegp", source: "settings", eligibility: [],
        citations: [{ docId: "settings:pmegp", docTitle: "Source: Taiyaar scheme settings (not yet checked against the official document)", docTitleHi: "स्रोत: …", section: null, sections: [], page: null, pages: [], sourceUrl: "https://example.org", official: false }],
      }, "POST"],
      ["/api/project/", project()],
    ]);
    renderWithApp(<App />, { route: "/schemes", lang: "en" });
    await userEvent.type(await screen.findByLabelText(/Your question/i), "How much subsidy and when?");
    await userEvent.click(screen.getByRole("button", { name: /Ask/ }));
    expect(await screen.findByTestId("settings-source")).toHaveTextContent("Source: Taiyaar scheme settings (not yet checked against the official document)");
    expect(screen.getByTestId("scheme-answer")).not.toHaveTextContent(/Section:|Answers come only from the scheme documents/);
    expect(screen.getByTestId("scheme-footer")).toHaveTextContent("Taiyaar's scheme settings");
    expect(within(screen.getByTestId("scheme-sources")).queryByRole("link")).toBeNull();
  });
});
