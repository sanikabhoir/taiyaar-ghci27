/** B7 (no scheme question), B8/B9 (start over in an in-app dialog, resets everything), B10 (typing indicator), F25, F28. */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../App";
import { fetchRoutes } from "../test/fetchRoutes";
import { ME, renderWithApp } from "../test/render";

const CONFIG = { voiceEnabled: false, quotationPhotoEnabled: false };
const FID = "11111111-1111-4111-8111-111111111111";
const me = (over = {}) => ME({ user: { id: "u1", email: "m@example.com", phone: null, lang: "en" }, ...over });
const start = { reply: { text: "How old are you?", field: "age", kind: "question", expects: "answer" }, progress: { answered: 4, total: 9 }, done: false };
const catalog = { tailoring: { unit: { hi: "कपड़ा", en: "garment" }, units: { hi: "कपड़े", en: "garments" }, items: [{ id: "silai_machine", hi: "सिलाई मशीन", en: "Sewing machines" }] } };

describe("B7: the form does not ask her to choose a scheme", () => {
  it("no scheme dropdown; an optional 'I already have a scheme in mind' under a toggle; not required", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const calls = fetchRoutes([["/api/config", CONFIG], ["/api/me", me()], [`/api/business/${FID}`, { values: {}, registered: false, complete: false, catalog }, "GET"], [`/api/business/${FID}`, { saved: true, complete: false, registered: false, values: {} }, "PUT"]]);
    renderWithApp(<App />, { route: "/register?mode=form", lang: "en" });
    await screen.findByLabelText("Name");
    expect(screen.queryByLabelText("Scheme")).toBeNull();
    expect(screen.getByText(/Taiyaar recommends the scheme/)).toBeInTheDocument();
    await userEvent.click(screen.getByText("I already have a scheme in mind"));
    expect(screen.getByLabelText("My scheme")).toHaveValue("auto");
    await userEvent.click(screen.getByRole("button", { name: "Save for later" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!.body as { values: Record<string, unknown> };
    expect(put.values).not.toHaveProperty("scheme");
  });
});

describe("B8/B9/B10: the chat", () => {
  const routes = (lang: "hi" | "en" = "en") => [
    ["/api/config", CONFIG],
    ["/api/me", me({ registered: true, verdict: "READY", user: { id: "u1", email: "m@example.com", phone: null, lang } })],
    [`/api/interview/${FID}/restart`, { restarted: true }, "POST"],
    [`/api/interview/${FID}/start`, start],
    [`/api/interview/${FID}/answer`, () => new Promise((r) => setTimeout(() => r({ ...start, reply: { ...start.reply, text: "What is your category?" } }), 300))],
    [`/api/interview/${FID}`, { transcript: [{ role: "taiyaar", text: "How old are you?" }] }],
  ] as Array<[string, unknown, string?]>;

  it("start over asks in an in-app dialog in her language (no browser confirm); cancel keeps everything", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const calls = fetchRoutes(routes());
    const confirmSpy = (window.confirm = (() => {
      throw new Error("window.confirm must not be used");
    }) as typeof window.confirm);
    void confirmSpy;
    renderWithApp(<App />, { route: "/register?mode=chat", lang: "en" });
    await userEvent.click(await screen.findByRole("button", { name: "Start over" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/your business details and results will be cleared/i);
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.some((c) => c.url.includes("/restart"))).toBe(false);
  });

  it("confirming resets the profile on the server and refreshes her session", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const calls = fetchRoutes(routes("hi"));
    renderWithApp(<App />, { route: "/register?mode=chat", lang: "hi" });
    await userEvent.click(await screen.findByRole("button", { name: "फिर से शुरू करें" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.textContent).not.toMatch(/[A-Za-z]{3,}/); // all Hindi
    await userEvent.click(within(dialog).getByRole("button", { name: "हाँ, फिर से शुरू करें" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("/restart") && c.method === "POST")).toBe(true));
    const after = calls.findIndex((c) => c.url.includes("/restart"));
    await waitFor(() => expect(calls.slice(after).some((c) => c.url.endsWith("/api/me"))).toBe(true));
  });

  it("shows a typing indicator while waiting for the reply", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes(routes());
    renderWithApp(<App />, { route: "/register?mode=chat", lang: "en" });
    await userEvent.type(await screen.findByPlaceholderText("Type here…"), "34{enter}");
    expect(await screen.findByTestId("typing")).toHaveTextContent("Taiyaar is typing");
    await waitFor(() => expect(screen.queryByTestId("typing")).toBeNull());
    expect(screen.getByText("What is your category?")).toBeInTheDocument();
  });
});

describe("F25 + F28", () => {
  it("F25: the consent checkbox is at least 24 px, cannot shrink, and its whole label toggles it", async () => {
    fetchRoutes([["/api/config", CONFIG]]);
    renderWithApp(<App />, { route: "/login", lang: "en" });
    await userEvent.click(await screen.findByRole("tab", { name: /Sign up|Create/i }));
    const box = screen.getByRole("checkbox");
    expect(box.className).toMatch(/\bh-6\b/);
    expect(box.className).toMatch(/\bshrink-0\b/);
    await userEvent.click(screen.getByText(/I agree that Taiyaar keeps/));
    expect(box).toBeChecked();
  });
  it("F28: the Profile page has 'Edit business details', opening the form", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([["/api/config", CONFIG], ["/api/me", me({ registered: true, verdict: "READY" })]]);
    renderWithApp(<App />, { route: "/profile", lang: "en" });
    const link = await screen.findByRole("link", { name: "Edit business details" });
    expect(link).toHaveAttribute("href", "/register?mode=form");
  });
});

describe("F23 + F26", () => {
  it("F23: phone/tablet get a Menu button that opens the sections; the wide row wraps instead of overflowing", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([["/api/config", CONFIG], ["/api/me", me({ registered: true, verdict: "READY" })]]);
    renderWithApp(<App />, { route: "/profile", lang: "en" });
    const menu = await screen.findByRole("button", { name: /Menu/ });
    expect(menu).toHaveAttribute("aria-expanded", "false");
    const list = document.getElementById("main-nav")!;
    expect(list.className).toMatch(/\bhidden\b/);
    expect(list.className).toMatch(/lg:flex-wrap/);
    expect(list.className).not.toMatch(/min-w-max/);
    await userEvent.click(menu);
    expect(menu).toHaveAttribute("aria-expanded", "true");
    expect(list.className).not.toMatch(/(^|\s)hidden(\s|$)/);
    await userEvent.click(within(list).getByRole("link", { name: "Dashboard" }));
    await waitFor(() => expect(menu).toHaveAttribute("aria-expanded", "false"));
  });
  it("F26: a number box with a default selects its value on focus, so typing replaces it", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([["/api/config", CONFIG], ["/api/me", me({ registered: true, verdict: "READY" })], [`/api/business/${FID}`, { values: { monthlyRent: 1500 }, registered: false, complete: false, catalog }, "GET"]]);
    renderWithApp(<App />, { route: "/register?mode=form", lang: "en" });
    const rent = (await screen.findByLabelText(/rent/i)) as HTMLInputElement;
    rent.focus();
    expect([rent.selectionStart, rent.selectionEnd]).toEqual([0, 4]);
    await userEvent.keyboard("2000");
    expect(rent).toHaveValue("2000");
  });
});

describe("found in the browser check: a late second load must not wipe what she typed", () => {
  it("StrictMode loads the form twice; the slower reply arriving after she typed keeps her text", async () => {
    const { StrictMode } = await import("react");
    localStorage.setItem("taiyaar.token", "tok");
    let n = 0;
    fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", me()],
      [`/api/business/${FID}`, () => new Promise((r) => setTimeout(() => r({ values: { age: 32 }, registered: false, complete: false, catalog }), ++n === 1 ? 0 : 400)), "GET"],
    ]);
    renderWithApp(
      <StrictMode>
        <App />
      </StrictMode>,
      { route: "/register?mode=form", lang: "en" },
    );
    const name = await screen.findByLabelText("Name");
    await userEvent.type(name, "Meena Test");
    await new Promise((r) => setTimeout(r, 600));
    expect(screen.getByLabelText("Name")).toHaveValue("Meena Test");
  });
});
