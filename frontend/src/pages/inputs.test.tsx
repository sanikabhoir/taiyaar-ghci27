/**
 * Bug 5: every box used to send or add something clears after a successful submit (and the cursor
 * returns to it); after a failed submit the text stays and an error is shown. The registration form
 * keeps her saved details and shows "Saved". Also the chat's skip / use-the-form choice (bug 1).
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { TextAnswer } from "../components/TextFallback";
import { project } from "../test/project";
import { fetchRoutes } from "../test/fetchRoutes";
import { ME, renderWithApp } from "../test/render";

const CONFIG = { voiceEnabled: false, quotationPhotoEnabled: false };
const FID = "11111111-1111-4111-8111-111111111111";
const FAIL = { __status: 500, error: "server_error", message: "down" };

const PROJECT = project({ explanation: "Your plan is ready." });

describe("TextAnswer", () => {
  it("clears and keeps the cursor after a successful send", async () => {
    const onSubmit = vi.fn(async () => true);
    renderWithApp(<TextAnswer onSubmit={onSubmit} />, { lang: "en" });
    const box = screen.getByPlaceholderText("Type here…");
    await userEvent.type(box, "Meena{enter}");
    expect(onSubmit).toHaveBeenCalledWith("Meena");
    await waitFor(() => expect(box).toHaveValue(""));
    expect(box).toHaveFocus();
  });
  it("keeps the text after a failed send", async () => {
    renderWithApp(<TextAnswer onSubmit={async () => false} />, { lang: "en" });
    const box = screen.getByPlaceholderText("Type here…");
    await userEvent.type(box, "my long answer{enter}");
    await waitFor(() => expect(box).toHaveFocus());
    expect(box).toHaveValue("my long answer");
  });
});

const chatStart = { reply: { text: "How old are you?", field: "age", kind: "question", expects: "answer" }, progress: { answered: 5, total: 24 }, done: false };

describe("registration chat", () => {
  it("a failed send keeps her text, takes her message back out and shows an error", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME({ user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } })],
      [`/api/interview/${FID}/start`, chatStart],
      [`/api/interview/${FID}/answer`, FAIL],
      [`/api/interview/${FID}`, { transcript: [{ role: "taiyaar", text: "How old are you?" }] }],
    ]);
    renderWithApp(<App />, { route: "/register?mode=chat", lang: "en" });
    const box = await screen.findByPlaceholderText("Type here…");
    await userEvent.type(box, "thirty four{enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not send");
    expect(box).toHaveValue("thirty four");
    expect(screen.queryByText("thirty four", { selector: "li" })).toBeNull();
  });

  it("after the second miss: skip sends the skip action; 'use the form' links to that field", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const calls = fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME({ user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } })],
      [`/api/interview/${FID}/start`, { ...chatStart, reply: { text: "I still could not get this detail: age.", field: "age", kind: "choice", expects: "choice", formField: "age" } }],
      [
        `/api/interview/${FID}/answer`,
        (b: unknown) =>
          (b as { action?: string }).action === "skip"
            ? { reply: { text: "Okay, we will skip that for now. What is your category?", field: "social_category", kind: "question", expects: "answer" }, progress: { answered: 6, total: 24 }, done: false }
            : FAIL,
      ],
      [`/api/interview/${FID}`, { transcript: [{ role: "taiyaar", text: "I still could not get this detail: age." }] }],
    ]);
    renderWithApp(<App />, { route: "/register?mode=chat", lang: "en" });
    const formLink = await screen.findByRole("link", { name: "Fill this in the form" });
    expect(formLink).toHaveAttribute("href", "/register?mode=form&focus=age");
    await userEvent.click(screen.getByRole("button", { name: "Skip this question" }));
    expect(await screen.findByText(/What is your category\?/)).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith("/answer") && (c.body as { action?: string }).action === "skip")).toBe(true);
  });
});

const schemeRoutes = (answer: unknown): Array<[string, unknown, string?]> => [
  ["/api/config", CONFIG],
  ["/api/me", ME({ registered: true, user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } })],
  ["/api/schemes/checklist/", { checklist: [], todo: [] }],
  ["/api/schemes/ask", answer, "POST"],
  ["/api/project/", PROJECT],
];
const ANSWER = {
  found: true,
  answer: "From scheme settings (not yet verified against the official document): Under PMEGP your subsidy is 35% of the project cost.",
  crossLanguage: false,
  scheme: "pmegp",
  source: "settings",
  citations: [{ docId: "settings:pmegp", docTitle: "Scheme settings: PMEGP", docTitleHi: "योजना की सेटिंग: PMEGP", sections: ["PMEGP Guidelines, margin money"], pages: [], sourceUrl: "", official: false }],
  eligibility: [],
};

describe("scheme question box", () => {
  it("clears after an answer, sends the last answers as context, and shows each source once", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const calls = fetchRoutes(schemeRoutes(ANSWER));
    renderWithApp(<App />, { route: "/schemes", lang: "en" });
    const box = await screen.findByLabelText(/Your question/i);
    await userEvent.type(box, "What subsidy will I get?");
    await userEvent.click(screen.getByRole("button", { name: /Ask/ }));
    expect(await screen.findByTestId("scheme-about")).toHaveTextContent("PMEGP");
    expect(box).toHaveValue("");
    expect(box).toHaveFocus();
    expect(screen.getAllByTestId("scheme-sources")[0].querySelectorAll("li")).toHaveLength(1);
    await userEvent.type(box, "And for the scheme you suggested?");
    await userEvent.click(screen.getByRole("button", { name: /Ask/ }));
    await waitFor(() => expect(calls.filter((c) => c.url.includes("/api/schemes/ask")).length).toBe(2));
    const second = calls.filter((c) => c.url.includes("/api/schemes/ask"))[1].body as { history: Array<{ q: string }>; founderId: string };
    expect(second.history[0].q).toBe("What subsidy will I get?");
    expect(second.founderId).toBe(FID);
  });
  it("keeps the question after a failure", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes(schemeRoutes(FAIL));
    renderWithApp(<App />, { route: "/schemes", lang: "en" });
    const box = await screen.findByLabelText(/Your question/i);
    await userEvent.type(box, "What subsidy will I get?");
    await userEvent.click(screen.getByRole("button", { name: /Ask/ }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(box).toHaveValue("What subsidy will I get?");
  });
});

const GROWTH = {
  monthly: [
    { month: 1, sales: 100000, surplus: 9000, loanPayment: 3340, cashAfterLoan: 5660, cumulativeCash: 5660 },
    { month: 2, sales: 100000, surplus: 9000, loanPayment: 3340, cashAfterLoan: 5660, cumulativeCash: 11320 },
  ],
  yearly: [{ year: 1, sales: 1200000, operatingProfit: 108000, netProfit: 70000, debtService: 40080, dscr: 2.7 }],
};
const checkinList = (weeks: unknown[] = []) => ({
  weeks,
  unit: "garments",
  planPerDay: 14,
  nextWeek: weeks.length + 1,
  maxWeeks: 13,
  simulateUpTo: 12,
  problems: [
    { id: "none", label: "No problem" },
    { id: "low_orders", label: "Fewer orders" },
  ],
});
const WEEK1 = {
  week: 1,
  simulated: false,
  input: { unitsSold: 60, daysWorked: 6, problem: "low_orders" },
  result: { status: "watch", expectedUnits: 84, unitsSold: 60, daysWorked: 6, projectedMonthlyProfitP: 500000, emiP: 334000 },
  fix: "Send photos of new designs to past customers.",
  repeated: false,
  message: "Week 1: Time to pay attention. This week: 60 sold in 6 days (garments); the plan for those days was 84.",
};

describe("weekly check-in", () => {
  it("clears units sold and the problem after saving; shows the suggestion once; plan and sales in one unit", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    let saved = false;
    fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME({ registered: true, user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } })],
      ["/growth", GROWTH],
      [`/api/checkins/${FID}`, () => ((saved = true), WEEK1), "POST"],
      [`/api/checkins/${FID}`, () => (saved ? checkinList([WEEK1]) : checkinList()), "GET"],
      ["/api/project/", PROJECT],
    ]);
    renderWithApp(<App />, { route: "/growth", lang: "en" });
    const units = await screen.findByLabelText("Garments sold this week");
    await userEvent.type(units, "60");
    await userEvent.selectOptions(screen.getByLabelText(/problem/i), "low_orders");
    await userEvent.click(screen.getByRole("button", { name: /Save/ }));
    expect(await screen.findByTestId("checkin-fix")).toHaveTextContent("Send photos");
    expect(screen.getAllByText(/Send photos of new designs/)).toHaveLength(1);
    expect(units).toHaveValue("");
    expect(screen.getByLabelText(/problem/i)).toHaveValue("none");
    expect(units).toHaveFocus();
    // the chart's plan marker and the sales are both weekly garments
    expect(screen.getByTestId("chart-key")).toHaveTextContent("Sold (garments)");
    expect(screen.getByTestId("chart-key")).toHaveTextContent("Plan for the week (garments)");
    expect(screen.getAllByTestId("target-tick")).toHaveLength(1);
  });
  it("keeps the entry after a failed save", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME({ registered: true, user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } })],
      ["/growth", GROWTH],
      [`/api/checkins/${FID}`, FAIL, "POST"],
      [`/api/checkins/${FID}`, checkinList(), "GET"],
      ["/api/project/", PROJECT],
    ]);
    renderWithApp(<App />, { route: "/growth", lang: "en" });
    const units = await screen.findByLabelText("Garments sold this week");
    await userEvent.type(units, "60");
    await userEvent.click(screen.getByRole("button", { name: /Save/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not send");
    expect(units).toHaveValue("60");
  });
});

describe("interview practice and quotation entry", () => {
  const practice = {
    state: { index: 0, done: false, question: "What will you make?", turns: [] },
    summary: { answered: 0, total: 8, clear: 0, needsDetail: 0, risky: 0, tips: [] },
    total: 8,
  };
  it("a failed practice answer keeps the text", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME({ registered: true, user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } })],
      [`/api/rehearsal/${FID}/answer`, FAIL, "POST"],
      [`/api/rehearsal/${FID}`, practice, "GET"],
    ]);
    renderWithApp(<App />, { route: "/practice", lang: "en" });
    const box = await screen.findByPlaceholderText("Type here…");
    await userEvent.type(box, "Blouses for my village{enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not send");
    expect(box).toHaveValue("Blouses for my village");
  });
});

describe("registration form after registering", () => {
  it("saving keeps her details on screen and shows 'Saved'", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const values = {
      name: "Meena", age: 34, isWoman: true, socialCategory: "general", education: "10th", businessType: "tailoring", scheme: "pmegp", area: "rural", location: "Rampur",
      capex: { sewing_machine: 50000 }, extraItems: [], monthlyRent: 0, monthlyWages: 0, monthlyUtilities: 500, monthlyOtherFixed: 0, monthlyHouseholdDrawings: 3000,
      pricePerUnit: 250, rawMaterialPerUnit: 80, dailyCapacity: 16, expectedUnitsPerDay: 14, existingLoans: false,
    };
    const catalog = { tailoring: { unit: { hi: "कपड़े", en: "garments" }, items: [{ id: "sewing_machine", hi: "सिलाई मशीन", en: "Sewing machine" }] } };
    fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME({ registered: true, user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } })],
      [`/api/business/${FID}`, { saved: true, complete: true, registered: true, verdict: "READY", values }, "PUT"],
      [`/api/business/${FID}`, { values, registered: true, complete: true, catalog }, "GET"],
    ]);
    renderWithApp(<App />, { route: "/register?mode=form", lang: "en" });
    const name = await screen.findByLabelText("Name");
    await userEvent.click(screen.getByRole("button", { name: /Register|Submit|Save and/ }));
    expect(await screen.findByTestId("form-saved")).toHaveTextContent("Saved");
    expect(name).toHaveValue("Meena");
  });
});
