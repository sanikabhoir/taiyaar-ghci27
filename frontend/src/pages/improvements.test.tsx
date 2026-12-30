/** Try the demo, a server that does not answer, the PMEGP notice, and voice that never overlaps. */
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { HoldToTalkButton } from "../components/HoldToTalk";
import { PlayButton } from "../components/PlayButton";
import { fetchRoutes } from "../test/fetchRoutes";
import { project } from "../test/project";
import { ME, renderWithApp } from "../test/render";

const CONFIG = { voiceEnabled: false, quotationPhotoEnabled: false };
beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("try the demo", () => {
  it("one tap opens the filled-in dashboard, marked as made up", async () => {
    const calls = fetchRoutes([
      ["/api/auth/demo", { token: "t", user: { lang: "en" } }],
      ["/api/me", ME({ demo: true, registered: true, founder: { id: "f", name: "Sunita" }, user: { id: "u", email: null, phone: null, lang: "en" } })],
      ["/api/config", CONFIG],
      ["/api/health", { ok: true }],
      ["/api/project/", project({ isSample: true })],
    ]);
    renderWithApp(<App />, { lang: "en", route: "/login" });
    fireEvent.click(await screen.findByRole("button", { name: "Try the demo" }));
    expect(await screen.findByText("Hello, Sunita!", { exact: false })).toBeInTheDocument();
    expect(screen.getByTestId("demo-founder")).toHaveTextContent("made-up founder");
    expect(calls.find((c) => c.url.includes("/api/auth/demo"))?.body).toEqual({ lang: "en" });
  });
  it("says so when it could not be opened", async () => {
    fetchRoutes([["/api/auth/demo", { __status: 500 }], ["/api/config", CONFIG], ["/api/health", { ok: true }]]);
    renderWithApp(<App />, { lang: "hi", route: "/login" });
    fireEvent.click(await screen.findByRole("button", { name: "डेमो देखिए" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("कुछ गड़बड़ हुई");
  });
});

describe("a server that does not answer", () => {
  it("her page offers to try again instead of loading forever", async () => {
    localStorage.setItem("taiyaar.token", "t");
    let up = false;
    fetchRoutes([
      ["/api/me", () => (up ? ME({ user: { id: "u", email: "a@b.c", phone: null, lang: "en" } }) : { __status: 503, error: "down" })],
      ["/api/config", CONFIG],
    ]);
    renderWithApp(<App />, { lang: "en" });
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.queryByTestId("skeleton")).toBeNull();
    up = true;
    fireEvent.click(retry);
    expect(await screen.findByTestId("register-cta")).toBeInTheDocument();
  });
  it("the login page says the server is starting when it is slow", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let answer: (v: unknown) => void = () => {};
    fetchRoutes([["/api/health", () => new Promise((r) => (answer = r))], ["/api/config", CONFIG]]);
    renderWithApp(<App />, { lang: "en", route: "/login" });
    expect(screen.queryByTestId("server-waking")).toBeNull();
    await act(async () => void vi.advanceTimersByTime(3000));
    expect(screen.getByTestId("server-waking")).toHaveTextContent("starting up");
    await act(async () => answer({ ok: true }));
    await waitFor(() => expect(screen.queryByTestId("server-waking")).toBeNull());
    vi.useRealTimers();
  });
});

describe("Schemes", () => {
  const open = async (facts: Record<string, unknown>, notice: unknown) => {
    localStorage.setItem("taiyaar.token", "t");
    fetchRoutes([
      ["/api/me", ME({ registered: true, user: { id: "u", email: "a@b.c", phone: null, lang: "en" } })],
      ["/api/config", CONFIG],
      ["/api/schemes/checklist/", { checklist: [], todo: [], notice }],
      ["/api/project/", project({}, facts)],
    ]);
    renderWithApp(<App />, { lang: "en", route: "/schemes" });
    return screen.findByTestId("scheme-summary");
  };
  it("PMEGP: where to apply, the official link, and Mudra as another option", async () => {
    await open({}, { url: "https://pmegp.msme.gov.in/", hi: "सरकारी वेबसाइट से आवेदन करें।", en: "Apply through the official PMEGP portal or your nearest DIC/KVIC office; check the latest status there.", mudra: { category: "kishore", projectCost: 136000, ownContribution: 13600, loan: 122400, emi: 2884, verdict: "READY" } });
    const n = screen.getByTestId("scheme-notice");
    expect(n).toHaveTextContent("Apply through the official PMEGP portal or your nearest DIC/KVIC office; check the latest status there.");
    expect(n).toHaveTextContent("Another option: a Mudra loan");
    expect(screen.getByRole("link", { name: /official PMEGP website/ })).toHaveAttribute("href", "https://pmegp.msme.gov.in/");
    expect(screen.getByTestId("plan-b")).toHaveTextContent("₹1,22,400");
  });
  it("Mudra: no subsidy is said in words, not '0 years ₹0'", async () => {
    const s = await open({ scheme: "Mudra", subsidy: 0, subsidyLockInYears: 0 }, null);
    expect(s).toHaveTextContent("None in this scheme");
    expect(s).not.toHaveTextContent("0 years");
    expect(screen.queryByTestId("scheme-notice")).toBeNull();
  });
});

describe("the paper checklist", () => {
  const routes = (): Parameters<typeof fetchRoutes>[0] => [
    ["/api/me", ME({ registered: true, user: { id: "u", email: "a@b.c", phone: null, lang: "en" } })],
    ["/api/config", CONFIG],
    ["/api/schemes/checklist/", { checklist: [{ id: "photo", hi: "फ़ोटो", en: "Photo" }, { id: "address", hi: "पता", en: "Address proof" }], todo: [], notice: null }],
    ["/api/project/", project()],
  ];
  it("her ticks are still there when she comes back, and go with her account", async () => {
    localStorage.setItem("taiyaar.token", "t");
    fetchRoutes(routes());
    const first = renderWithApp(<App />, { lang: "en", route: "/schemes" });
    fireEvent.click(await screen.findByRole("checkbox", { name: "Photo" }));
    first.unmount();
    const second = renderWithApp(<App />, { lang: "en", route: "/schemes" });
    expect(await screen.findByRole("checkbox", { name: "Photo" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Address proof" })).not.toBeChecked();
    second.unmount();
    renderWithApp(<App />, { lang: "en", route: "/profile" });
    fireEvent.click(await screen.findByRole("button", { name: /delete/i }));
    fireEvent.click(await screen.findByRole("button", { name: /yes/i }));
    await waitFor(() => expect(Object.keys(localStorage).filter((k) => k.startsWith("taiyaar.papers"))).toEqual([]));
  });
});

describe("voice", () => {
  const players: Array<{ pause: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn> }> = [];
  beforeEach(() => {
    players.length = 0;
    fetchRoutes([["/api/config", CONFIG]]);
    vi.stubGlobal("Audio", function () {
      const a = { pause: vi.fn(), play: vi.fn(async () => {}), src: "", onended: null };
      players.push(a);
      return a;
    });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
  });
  it("starting one voice stops the other", async () => {
    const say = async () => new Blob(["x"]);
    renderWithApp(<><PlayButton force text="one" synthesize={say} /><PlayButton force text="two" synthesize={say} /></>, { lang: "en" });
    const [a, b] = screen.getAllByRole("button");
    fireEvent.click(a);
    await waitFor(() => expect(a).toHaveAccessibleName("Stop"));
    fireEvent.click(b);
    await waitFor(() => expect(b).toHaveAccessibleName("Stop"));
    expect(players[0].pause).toHaveBeenCalled();
    expect(a).not.toHaveAccessibleName("Stop");
  });
  it("a voice that arrives after the page was left is not played", async () => {
    let arrive: (b: Blob) => void = () => {};
    const { unmount } = renderWithApp(<PlayButton force text="one" synthesize={() => new Promise((r) => (arrive = r))} />, { lang: "en" });
    fireEvent.click(screen.getByRole("button"));
    unmount();
    await act(async () => arrive(new Blob(["x"])));
    expect(players).toHaveLength(0);
  });
  it("leaving the page while the browser asks for the microphone turns it off again", async () => {
    let allow: (v: unknown) => void = () => {};
    const track = { stop: vi.fn() };
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => new Promise((r) => (allow = r)) } });
    const { unmount } = renderWithApp(<HoldToTalkButton onTranscript={() => {}} />, { lang: "en" });
    fireEvent.pointerDown(screen.getByRole("button"));
    unmount();
    await act(async () => allow({ getTracks: () => [track] }));
    expect(track.stop).toHaveBeenCalled();
  });
});
