import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api";
import { I18nProvider } from "../lib/i18n";
import { ColumnChart } from "./ColumnChart";
import { HoldToTalkButton } from "./HoldToTalk";

class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob([new Uint8Array(4000)], { type: this.mimeType }) });
    this.onstop?.();
  }
}

function setupMic() {
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(window, "isSecureContext", { value: true, configurable: true });
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) }, configurable: true });
}

describe("voice input", () => {
  it("sends the recording without codec parameters and passes the text on", async () => {
    setupMic();
    const transcribe = vi.fn(async (b: Blob) => (b.type === "audio/webm" ? "तीन हज़ार" : "wrong type"));
    const onText = vi.fn();
    render(
      <I18nProvider initial="hi">
        <HoldToTalkButton onTranscript={onText} transcribe={transcribe} />
      </I18nProvider>,
    );
    const btn = screen.getByRole("button", { name: "बोलकर बताइए" });
    await act(async () => btn.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await act(async () => screen.getByRole("button", { name: "रोकने के लिए दबाइए" }).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await vi.waitFor(() => expect(onText).toHaveBeenCalledWith("तीन हज़ार"));
  });

  it("an empty transcript is reported, never silently ignored", async () => {
    setupMic();
    const onText = vi.fn();
    render(
      <I18nProvider initial="en">
        <HoldToTalkButton onTranscript={onText} transcribe={async () => "   "} />
      </I18nProvider>,
    );
    await act(async () => screen.getByRole("button", { name: "Speak" }).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await act(async () => screen.getByRole("button", { name: "Tap to stop" }).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(await screen.findByText(/No speech was heard/)).toBeInTheDocument();
    expect(onText).not.toHaveBeenCalled();
  });

  it("a server failure keeps the recording and offers a retry", async () => {
    setupMic();
    const transcribe = vi.fn().mockRejectedValueOnce(new ApiError(502, "provider_error", "")).mockResolvedValueOnce("ok text");
    const onText = vi.fn();
    render(
      <I18nProvider initial="en">
        <HoldToTalkButton onTranscript={onText} transcribe={transcribe} />
      </I18nProvider>,
    );
    await act(async () => screen.getByRole("button", { name: "Speak" }).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await act(async () => screen.getByRole("button", { name: "Tap to stop" }).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await userEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await vi.waitFor(() => expect(onText).toHaveBeenCalledWith("ok text"));
    expect(transcribe).toHaveBeenCalledTimes(2);
  });

  it("an insecure address explains why the mic is off", async () => {
    Object.defineProperty(window, "isSecureContext", { value: false, configurable: true });
    render(
      <I18nProvider initial="en">
        <HoldToTalkButton onTranscript={() => {}} />
      </I18nProvider>,
    );
    await act(async () => screen.getByRole("button", { name: "Speak" }).dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(await screen.findByText(/secure address/)).toBeInTheDocument();
  });
});

describe("column chart", () => {
  it("has an accessible description, a focusable column per value and a table with the same numbers", async () => {
    render(
      <I18nProvider initial="hi">
        <ColumnChart title="बचत" data={[{ label: "म1", value: 1200 }, { label: "म2", value: -300 }]} format={(n) => `₹${n}`} labelHeader="महीना" valueHeader="बचत" reference={{ label: "योजना", value: 1000 }} />
      </I18nProvider>,
    );
    expect(screen.getByRole("img")).toHaveAccessibleName(/म1 ₹1200, म2 ₹-300/);
    const col = screen.getByRole("button", { name: "म2: ₹-300" });
    await act(async () => col.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent("म2: ₹-300");
    await userEvent.click(screen.getByText("आँकड़े तालिका में देखें"));
    expect(screen.getAllByRole("row")).toHaveLength(4);
    expect(screen.getAllByText("योजना: ₹1000").length).toBeGreaterThan(0);
  });
});
