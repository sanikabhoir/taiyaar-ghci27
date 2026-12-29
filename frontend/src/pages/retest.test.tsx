/** Browser retest, December: items 5, 8, 9, 10, 11, 12 and 13 on the screen. */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { tokenStore } from "../lib/api";
import { fetchRoutes } from "../test/fetchRoutes";
import { project } from "../test/project";
import { ME, renderWithApp } from "../test/render";
import { BusinessPage } from "./BusinessPage";
import { GrowthPage } from "./GrowthPage";
import { RegisterPage } from "./RegisterPage";

const CATALOG = {
  tailoring: { unit: { hi: "कपड़ा", en: "garment" }, items: [] },
  snacks: { unit: { hi: "पैकेट", en: "packet" }, items: [] },
  beauty_parlour: { unit: { hi: "ग्राहक", en: "customer" }, items: [] },
};
const me = (lang: "hi" | "en") => ME({ registered: true, verdict: "READY", plan: "full", user: { id: "u1", email: null, phone: null, lang } });
const CONFIG: [string, unknown] = ["/api/config", { voiceEnabled: false, quotationPhotoEnabled: false }];
beforeEach(() => tokenStore.set("t"));

describe("5: quick-reply buttons show their text", () => {
  it.each([
    ["en", "Yes"],
    ["en", "No"],
    ["hi", "हाँ"],
    ["hi", "नहीं"],
  ] as const)("%s: %s", async (lang, label) => {
    const question = { text: "Is that right?", field: "age", kind: "readback", expects: "yesno" };
    const calls = fetchRoutes([
      ["/api/me", me(lang)],
      CONFIG,
      ["/start", { reply: question, progress: { answered: 1, total: 22 }, done: false }],
      ["/answer", { reply: { ...question, text: "Next?" }, progress: { answered: 2, total: 22 }, done: false }],
      ["/api/interview/", { transcript: [{ role: "taiyaar", text: question.text }] }],
    ]);
    renderWithApp(<RegisterPage />, { lang, route: "/register?mode=chat" });
    await userEvent.click(await screen.findByRole("button", { name: label }));
    await screen.findByText("Next?");
    const mine = within(screen.getByTestId("chat-log")).getAllByRole("listitem")[1];
    expect(within(mine).getByTestId("turn-text")).toHaveTextContent(label);
    expect(calls.find((c) => c.url.endsWith("/answer"))?.body).toEqual({ text: label });
    expect(screen.getByTestId("chat-progress")).toHaveTextContent("2");
  });
  it("the skip button shows its text too", async () => {
    const choice = { text: "Skip or form?", field: "age", kind: "choice", expects: "choice", formField: "age" };
    fetchRoutes([
      ["/api/me", me("en")],
      CONFIG,
      ["/start", { reply: choice, progress: { answered: 1, total: 22 }, done: false }],
      ["/answer", { reply: { ...choice, text: "Next?" }, progress: { answered: 1, total: 22 }, done: false }],
      ["/api/interview/", { transcript: [{ role: "taiyaar", text: choice.text }] }],
    ]);
    renderWithApp(<RegisterPage />, { lang: "en", route: "/register?mode=chat" });
    const button = await screen.findByRole("button", { name: /skip/i });
    const label = button.textContent!;
    await userEvent.click(button);
    await screen.findByText("Next?");
    expect(within(within(screen.getByTestId("chat-log")).getAllByRole("listitem")[1]).getByTestId("turn-text")).toHaveTextContent(label);
  });
});

describe("the registration form", () => {
  const open = async (lang: "hi" | "en", businessType: string) => {
    fetchRoutes([["/api/me", me(lang)], CONFIG, ["/api/business/", { values: { businessType }, registered: false, complete: false, catalog: CATALOG }]]);
    renderWithApp(<RegisterPage />, { lang, route: "/register?mode=form" });
    await screen.findByTestId("business-form");
  };
  it.each([
    ["en", "snacks", /snacks/i],
    ["en", "tailoring", /stitching/i],
    ["en", "beauty_parlour", /facial|hair|bridal/i],
    ["hi", "snacks", /नमकीन/],
    ["hi", "beauty_parlour", /फ़ेशियल|मेकअप/],
  ] as const)("8: the example under 'your work' fits the business (%s, %s)", async (lang, type, re) => {
    await open(lang, type);
    expect(screen.getByTestId("hint-activity")).toHaveTextContent(re);
  });
  it("8: the example changes when she picks another business", async () => {
    await open("en", "snacks");
    await userEvent.selectOptions(screen.getByLabelText(/which business|business type|type of business/i), "tailoring");
    expect(screen.getByTestId("hint-activity")).toHaveTextContent(/stitching/i);
  });
  it.each(["hi", "en"] as const)("9: every yes/no option has its own label that names the question (%s)", async (lang) => {
    await open(lang, "snacks");
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(4);
    for (const group of screen.getAllByRole("radiogroup")) {
      const question = group.getAttribute("aria-label")!;
      const names = within(group).getAllByRole("radio").map((r) => r.getAttribute("aria-label"));
      const [yes, no] = lang === "hi" ? ["हाँ", "नहीं"] : ["Yes", "No"];
      expect(names).toEqual([`${yes}: ${question}`, `${no}: ${question}`]);
    }
  });
});

describe("the growth page", () => {
  const monthly = Array.from({ length: 12 }, (_, i) => {
    const share = [0.5, 0.75][i] ?? 1;
    return { month: i + 1, sales: 80000 * share, surplus: 40000 * share - 20000, loanPayment: 1000, cashAfterLoan: 5000, cumulativeCash: 5000 * (i + 1) };
  });
  const open = async (lang: "hi" | "en") => {
    fetchRoutes([
      ["/api/me", me(lang)],
      CONFIG,
      ["/growth", { monthly, yearly: [{ year: 1, sales: 900000, operatingProfit: 1, netProfit: 1, debtService: 1, dscr: 2 }] }],
      ["/api/checkins", { weeks: [], unit: "packets", unitOne: "packet", planPerDay: 40, fullPlanPerDay: 80, planMonth: 1, nextWeek: 1, maxWeeks: 13, simulateUpTo: 12, problems: [] }],
      ["/api/project/", project({ lang, unit: { hi: "पैकेट", en: "packets" } })],
    ]);
    renderWithApp(<GrowthPage />, { lang });
    return screen.findByTestId("growth-monthly");
  };
  it("10: the cards show the normal month, say from which month, and mention the lower first months", async () => {
    const card = await open("en");
    expect(within(card).getByText(/monthly sales, from month 3/i).nextSibling).toHaveTextContent("₹80,000");
    expect(within(card).getByText(/surplus.*from month 3/i).nextSibling).toHaveTextContent("₹20,000");
    expect(within(card).getByTestId("growth-ramp")).toHaveTextContent(/₹40,000.*₹60,000/);
  });
  it("11: the weekly plan line shows the plan for this month and why it is lower", async () => {
    await open("en");
    await waitFor(() => expect(screen.getByTestId("plan-hint")).toHaveTextContent(/Weekly plan = 40 packets a day/));
    expect(screen.getByTestId("plan-hint")).toHaveTextContent(/month 1/);
    expect(screen.getByTestId("plan-hint")).toHaveTextContent(/80/);
  });
});

describe("know your business", () => {
  const open = (facts: Record<string, unknown>) => {
    fetchRoutes([["/api/me", me("en")], CONFIG, ["/summary", { text: "s" }], ["/api/quotation", {}], ["/api/project/", project({}, { workingCapital: 56000, delayKeptForMaterial: 44000, delayBuffer: 12000, delayDue: 9000, ...facts })]]);
    renderWithApp(<BusinessPage />, { lang: "en" });
    return screen.findByTestId("stress");
  };
  it.each([true, false])("12: the late-start line explains the figure (can pay: %s)", async (delayCanPay) => {
    const card = await open({ delayCanPay });
    for (const s of ["₹56,000", "₹44,000", "₹12,000"]) expect(card).toHaveTextContent(s);
    expect(card).toHaveTextContent(/raw material/);
  });
  it("13: a large working capital gets a note to check it with the bank", async () => {
    await open({ workingCapitalHigh: true, workingCapitalPct: 41 });
    expect(screen.getByTestId("wc-note")).toHaveTextContent(/41%/);
    expect(screen.getByTestId("wc-note")).toHaveTextContent(/bank/);
  });
  it("13: otherwise there is no note", async () => {
    await open({ workingCapitalHigh: false, workingCapitalPct: 20 });
    expect(screen.queryByTestId("wc-note")).toBeNull();
  });
});
