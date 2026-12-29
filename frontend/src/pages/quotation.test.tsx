/** E18–E21 on the page: her own samples, values kept, plan vs quotation table, date picker, several quotations. */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../App";
import { fetchRoutes } from "../test/fetchRoutes";
import { project } from "../test/project";
import { ME, renderWithApp } from "../test/render";

const CONFIG = { voiceEnabled: false, quotationPhotoEnabled: false };
const FID = "11111111-1111-4111-8111-111111111111";
const me = () => ME({ registered: true, user: { id: "u1", email: "m@example.com", phone: null, lang: "en" } });
const plan = project().capexItems;
const row = (name: string, quote: number | null, source: string | null) => ({
  planItem: name,
  planItemHi: name,
  quoteLine: quote === null ? null : name,
  planP: plan.find((p) => p.name === name)!.amount * 100,
  quoteP: quote === null ? null : quote * 100,
  source,
});
const empty = { quotations: [], latest: null, combined: { status: "unreadable", matches: [], findings: [], planTotalP: 5900000, quoteLinesSumP: 0, printedTotalP: null } };
const afterOne = {
  quotations: [{ id: "a1", extraction: { vendorName: "Shop A", date: "2026-12-10", lines: [] }, comparison: { status: "mismatch", findings: [] }, sample: false, manual: true }],
  combined: {
    status: "mismatch",
    matches: [row("Sewing machines", 38000, "Shop A"), row("Overlock machine", null, null), row("Cutting table and furniture", 8000, "Shop A")],
    findings: [{ type: "missing_item", severity: "risk", item: "Overlock machine", messageHi: "x", messageEn: '"Overlock machine" is not on the quotation. Ask the vendor to add its price.' }],
    planTotalP: 5900000,
    quoteLinesSumP: 4600000,
    printedTotalP: null,
  },
};
const samples = {
  simulated: true,
  samples: [
    { id: "match", titleHi: "1", titleEn: "Sample 1: everything matches your plan", image: "data:image/png;base64,AAAA" },
    { id: "higher", titleHi: "2", titleEn: "Sample 2: one item slightly dearer", image: "data:image/png;base64,AAAA" },
    { id: "missing", titleHi: "3", titleEn: "Sample 3: one item missing", image: "data:image/png;base64,AAAA" },
  ],
};

const open = (extra: Array<[string, unknown, string?]> = []) => {
  localStorage.setItem("taiyaar.token", "tok");
  const calls = fetchRoutes([
    ["/api/config", CONFIG],
    ["/api/me", me()],
    ...extra,
    [`/api/quotation/${FID}/samples`, samples, "GET"],
    [`/api/quotation/${FID}`, empty, "GET"],
    ["/api/project/", project()],
    ["/api/outputs/", {}],
  ]);
  renderWithApp(<App />, { route: "/business", lang: "en" });
  return calls;
};

describe("quotation check", () => {
  it("E20: a date picker, and amount boxes say 'Amount (₹)'", async () => {
    open();
    const card = await screen.findByTestId("quotation");
    expect(within(card).getByLabelText("Quotation date")).toHaveAttribute("type", "date");
    expect(within(card).getAllByPlaceholderText("Amount (₹)")).toHaveLength(plan.length);
  });
  it("E19/E21: empty items are allowed; her values stay; a plan vs quotation table per item", async () => {
    const calls = open([[`/api/quotation/${FID}/manual`, afterOne, "POST"]]);
    const card = await screen.findByTestId("quotation");
    await userEvent.type(within(card).getByLabelText("Shop name"), "Shop A");
    const boxes = within(card).getAllByPlaceholderText("Amount (₹)");
    await userEvent.type(boxes[0], "38000");
    await userEvent.type(boxes[2], "8000");
    await userEvent.click(within(card).getByRole("button", { name: "Check" }));
    const table = await within(card).findByRole("table");
    const body = calls.find((c) => c.url.endsWith("/manual"))!.body as { items: Array<{ amount: number | null }> };
    expect(body.items.map((i) => i.amount)).toEqual([38000, null, 8000]);
    expect(boxes[0]).toHaveValue("38000"); // kept
    expect(within(card).getByLabelText("Shop name")).toHaveValue("Shop A");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(plan.length + 2); // header + items + total
    expect(rows[1]).toHaveTextContent(/Sewing machines.*₹36,000.*₹38,000.*Shop A/);
    expect(rows[2]).toHaveTextContent(/Overlock machine.*₹15,000.*Not on any quotation/);
    expect(within(card).getByText(/Overlock machine" is not on the quotation/)).toBeInTheDocument();
  });
  it("E21: several quotations are listed, one can be removed, and 'Add another quotation' clears the entry", async () => {
    const calls = open([
      [`/api/quotation/${FID}/manual`, afterOne, "POST"],
      [`/api/quotation/${FID}/a1`, empty, "DELETE"],
    ]);
    const card = await screen.findByTestId("quotation");
    const boxes = within(card).getAllByPlaceholderText("Amount (₹)");
    await userEvent.type(boxes[0], "38000");
    await userEvent.click(within(card).getByRole("button", { name: "Check" }));
    const list = await within(card).findByTestId("quote-list");
    expect(list).toHaveTextContent("Shop A");
    await userEvent.click(within(card).getByRole("button", { name: "Add another quotation" }));
    expect(within(card).getAllByPlaceholderText("Amount (₹)")[0]).toHaveValue("");
    await userEvent.click(within(list).getByRole("button", { name: /Remove/ }));
    await waitFor(() => expect(calls.some((c) => c.method === "DELETE")).toBe(true));
    await waitFor(() => expect(within(card).queryByTestId("quote-list")).toBeNull());
  });
  it("all boxes empty: asks for at least one amount", async () => {
    open([[`/api/quotation/${FID}/manual`, { __status: 400, error: "no_amounts" }, "POST"]]);
    const card = await screen.findByTestId("quotation");
    await userEvent.click(within(card).getByRole("button", { name: "Check" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent("Type at least one amount");
  });
  it("E18: the samples are made from her plan and named for what they show", async () => {
    const calls = open([[`/api/quotation/${FID}/sample/higher`, afterOne, "POST"]]);
    const card = await screen.findByTestId("quotation");
    await userEvent.click(await within(card).findByRole("button", { name: "Sample 2: one item slightly dearer" }));
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/sample/higher") && c.method === "POST")).toBe(true));
    expect(await within(card).findByRole("img", { name: /Sample 2/ })).toBeInTheDocument();
  });
});
