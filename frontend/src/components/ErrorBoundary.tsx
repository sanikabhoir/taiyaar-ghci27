/** If a page crashes she sees a message and a button, never a white screen. */
import { Component, type ReactNode } from "react";
import { LoadError } from "./ui";

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto max-w-md p-4">
        <LoadError onRetry={() => window.location.assign("/")} />
      </main>
    );
  }
}
