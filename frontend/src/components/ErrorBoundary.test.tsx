import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider } from "../lib/i18n";
import { ErrorBoundary } from "./ErrorBoundary";

afterEach(() => vi.restoreAllMocks());

it("a crashed page shows a message and a way back, in her language", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const Broken = () => {
    throw new Error("boom");
  };
  render(
    <I18nProvider initial="hi">
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>
    </I18nProvider>,
  );
  expect(screen.getByRole("button")).toHaveTextContent(/[\u0900-\u097F]/);
  expect(screen.queryByText(/boom/)).toBeNull();
});
