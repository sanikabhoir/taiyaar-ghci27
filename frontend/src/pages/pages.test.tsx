import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../App";
import { project as projectView } from "../test/project";
import { fetchRoutes } from "../test/fetchRoutes";
import { ME, renderWithApp } from "../test/render";

const CONFIG = { voiceEnabled: false, quotationPhotoEnabled: false };
const FID = "11111111-1111-4111-8111-111111111111";

describe("login page", () => {
  it("is in Hindi by default and switches the whole page to English", async () => {
    fetchRoutes([["/api/config", CONFIG]]);
    renderWithApp(<App />, { route: "/login" });
    expect(screen.getByRole("button", { name: "लॉग इन करें" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("button", { name: "Log in" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/लॉग इन करें/);
    expect(localStorage.getItem("taiyaar.lang")).toBe("en");
  });

  it("checks the login, password and consent before signing up", async () => {
    const calls = fetchRoutes([["/api/config", CONFIG]]);
    renderWithApp(<App />, { route: "/login", lang: "en" });
    await userEvent.click(screen.getByRole("tab", { name: "Sign up" }));
    await userEvent.type(screen.getByLabelText("Mobile number or email"), "12345");
    await userEvent.type(screen.getByLabelText("Password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByText("Enter a valid 10-digit mobile number or email.")).toBeInTheDocument();
    expect(screen.getByText("The password must be at least 8 characters.")).toBeInTheDocument();
    expect(screen.getByText("Please agree to continue.")).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes("/auth/"))).toHaveLength(0);
  });

  it("signs up with a mobile number in the chosen language and lands on the dashboard", async () => {
    const calls = fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/auth/signup", { token: "tok", user: { lang: "hi", founderId: FID } }],
      ["/api/me", ME()],
    ]);
    renderWithApp(<App />, { route: "/login" });
    await userEvent.click(screen.getByRole("tab", { name: "नया खाता" }));
    await userEvent.type(screen.getByLabelText("मोबाइल नंबर या ईमेल"), "98765 43210");
    await userEvent.type(screen.getByLabelText("पासवर्ड"), "secret123");
    await userEvent.click(screen.getByRole("checkbox"));
    await userEvent.click(screen.getByRole("button", { name: "खाता बनाएँ" }));
    expect(await screen.findByRole("link", { name: "अपना कारोबार दर्ज करें" })).toBeInTheDocument();
    expect(calls.find((c) => c.url.includes("signup"))!.body).toMatchObject({ login: "98765 43210", lang: "hi", consent: true });
    expect(localStorage.getItem("taiyaar.token")).toBe("tok");
  });

  it("shows one message for a wrong login", async () => {
    fetchRoutes([["/api/config", CONFIG]]);
    const fetchMock = globalThis.fetch as unknown as { mockImplementation: (f: (u: string) => Promise<Response>) => void };
    fetchMock.mockImplementation(async (u: string) =>
      u.includes("/auth/login") ? new Response(JSON.stringify({ error: "bad_credentials" }), { status: 401 }) : new Response(JSON.stringify(CONFIG)),
    );
    renderWithApp(<App />, { route: "/login", lang: "en" });
    await userEvent.type(screen.getByLabelText("Mobile number or email"), "a@b.co");
    await userEvent.type(screen.getByLabelText("Password"), "whatever1");
    await userEvent.click(screen.getByRole("button", { name: "Log in" }));
    expect(await screen.findByText("Wrong mobile number, email or password.")).toBeInTheDocument();
  });
});

describe("dashboard", () => {
  it("before registration shows one main action", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([["/api/config", CONFIG], ["/api/me", ME()]]);
    renderWithApp(<App />);
    expect(await screen.findByTestId("register-cta")).toBeInTheDocument();
    expect(screen.queryByTestId("card-schemes")).toBeNull();
    // top bar: dashboard, four sections, profile, language, logout
    const nav = screen.getByRole("navigation");
    expect(within(nav).getAllByRole("link")).toHaveLength(6);
    expect(screen.getByRole("button", { name: "बाहर निकलें" })).toBeInTheDocument();
  });

  it("after registration shows the verdict and the four cards; the language switch is saved for her", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const project = projectView({ lang: "hi", explanation: "Meena जी, आपकी योजना तैयार है।" });
    const calls = fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME({ registered: true, verdict: "READY" }), "GET"],
      ["/api/me", { lang: "en" }, "PATCH"],
      ["/api/project/", project],
    ]);
    renderWithApp(<App />);
    expect(await screen.findByTestId("verdict")).toHaveTextContent("आप लोन के लिए तैयार हैं");
    for (const id of ["card-schemes", "card-business", "card-growth", "card-practice"]) expect(screen.getByTestId(id)).toBeInTheDocument();
    expect(screen.getByText("₹1,07,635")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "English" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PATCH" && (c.body as { lang: string }).lang === "en")).toBe(true));
    expect(await screen.findByRole("button", { name: "Log out" })).toBeInTheDocument();
  });
});

describe("registration form", () => {
  const catalog = { tailoring: { unit: { hi: "कपड़े", en: "garments" }, items: [{ id: "silai_machine", hi: "सिलाई मशीन", en: "Sewing machines" }] } };

  it("validates section by section and does not submit with errors", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const calls = fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME({ user: { id: "u1", email: "a@b.co", phone: null, lang: "en" } })],
      ["/api/business/", { values: {}, registered: false, complete: false, catalog }, "GET"],
    ]);
    renderWithApp(<App />, { route: "/register?mode=form", lang: "en" });
    await userEvent.click(await screen.findByRole("button", { name: "Submit and see the result" }));
    expect(screen.getAllByText("This is required.").length).toBeGreaterThan(5);
    expect(screen.getByText("Some details are missing or wrong. Check the parts in red.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
  });

  it("shows equipment for the chosen business type and saves a draft", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    const calls = fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME()],
      ["/api/business/", { values: {}, registered: false, complete: false, catalog }, "GET"],
      ["/api/business/", { saved: true, registered: false }, "PUT"],
    ]);
    renderWithApp(<App />, { route: "/register?mode=form", lang: "hi" });
    await userEvent.selectOptions(await screen.findByLabelText("कारोबार का प्रकार"), "tailoring");
    await userEvent.type(screen.getByLabelText("सिलाई मशीन"), "1,80,000");
    await userEvent.type(screen.getByLabelText("नाम"), "Meena");
    await userEvent.click(screen.getByRole("button", { name: "बाद के लिए सहेजें" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    const put = calls.find((c) => c.method === "PUT")!.body as { values: Record<string, unknown>; complete: boolean };
    expect(put.complete).toBe(false);
    expect(put.values).toMatchObject({ name: "Meena", businessType: "tailoring", capex: { silai_machine: 180000 } });
    expect(await screen.findByText(/जानकारी सहेज ली गई/)).toBeInTheDocument();
  });
});

describe("voice is optional", () => {
  it("with VOICE_ENABLED=false there are no voice buttons; typing works", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([
      ["/api/config", CONFIG],
      ["/api/me", ME()],
      ["/api/interview/" + FID + "/start", { reply: { text: "आपका नाम क्या है?", field: "name", kind: "question", expects: "answer" }, progress: { answered: 0, total: 24 }, done: false }],
      ["/api/interview/" + FID + "/answer", { reply: { text: "आपने कहा आपकी उम्र 34 साल है। सही है?", field: "age", kind: "readback", expects: "yesno" }, progress: { answered: 1, total: 24 }, done: false }],
      ["/api/interview/" + FID, { transcript: [{ role: "taiyaar", text: "आपका नाम क्या है?" }] }],
    ]);
    renderWithApp(<App />, { route: "/register?mode=chat" });
    expect(await screen.findByText("आपका नाम क्या है?")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "बोलकर बताइए" })).toBeNull();
    expect(screen.queryByRole("button", { name: "सुनें" })).toBeNull();
    await userEvent.type(screen.getByPlaceholderText("यहाँ लिखिए…"), "Meena");
    await userEvent.click(screen.getByRole("button", { name: "भेजें" }));
    expect(await screen.findByText(/सही है\?/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "हाँ" })).toBeInTheDocument();
  });

  it("with voice on, the mic and listen buttons appear", async () => {
    localStorage.setItem("taiyaar.token", "tok");
    fetchRoutes([
      ["/api/config", { voiceEnabled: true, quotationPhotoEnabled: false }],
      ["/api/me", ME()],
      ["/api/interview/" + FID + "/start", { reply: { text: "आपका नाम क्या है?", field: "name", kind: "question", expects: "answer" }, progress: { answered: 0, total: 24 }, done: false }],
      ["/api/interview/" + FID, { transcript: [{ role: "taiyaar", text: "आपका नाम क्या है?" }] }],
    ]);
    renderWithApp(<App />, { route: "/register?mode=chat" });
    expect(await screen.findByRole("button", { name: "बोलकर बताइए" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "सुनें" })).toBeInTheDocument();
  });
});
