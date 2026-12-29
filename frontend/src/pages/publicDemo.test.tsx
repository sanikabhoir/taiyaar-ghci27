/** Public link: the demo note on the login page, and a clear message when the demo's limits are reached. */
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import App from "../App";
import { fetchRoutes } from "../test/fetchRoutes";
import { renderWithApp } from "../test/render";

const CONFIG = { voiceEnabled: false, quotationPhotoEnabled: false };

describe("login page on a public link", () => {
  it("says it is a hackathon prototype and asks for no real personal details (both languages)", async () => {
    fetchRoutes([["/api/config", CONFIG]]);
    const { unmount } = renderWithApp(<App />, { route: "/login", lang: "en" });
    expect(await screen.findByTestId("demo-note")).toHaveTextContent(/hackathon prototype.*do not enter real personal details/i);
    unmount();
    renderWithApp(<App />, { route: "/login", lang: "hi" });
    expect((await screen.findByTestId("demo-note")).textContent).not.toMatch(/[A-Za-z]{3,}/);
  });
  it("a 429 shows 'too many requests', not a general failure", async () => {
    fetchRoutes([["/api/config", CONFIG], ["/api/auth/login", { __status: 429, error: "rate_limited" }, "POST"]]);
    renderWithApp(<App />, { route: "/login", lang: "en" });
    await userEvent.type(await screen.findByLabelText(/email/i), "demo@example.com");
    await userEvent.type(screen.getByLabelText(/password/i), "secret123{enter}");
    expect(await screen.findByTestId("busy-banner")).toHaveTextContent("Too many requests");
  });
});
