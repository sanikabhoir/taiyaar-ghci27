import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

configure({ asyncUtilTimeout: 5000 }); // a busy computer must not fail a test

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
