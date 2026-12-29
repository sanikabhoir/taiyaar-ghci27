/**
 * Mock LLM: deterministic, offline, fixture/rule-based. Each feature registers a handler for
 * its task (see the `mock*.ts` files next to each feature). Unknown tasks throw, so a missing
 * handler shows up in tests instead of silently returning nonsense.
 */
import type { LLMProvider, LlmTask, StructuredRequest, TextRequest, VisionRequest } from "./types.js";

type Handler = (req: TextRequest & { image?: Buffer; mimeType?: string }) => unknown;
const handlers = new Map<LlmTask, Handler>();

export function registerMock(task: LlmTask, fn: Handler): void {
  handlers.set(task, fn);
}

/** Test hook: override one task's output (e.g. a deliberately wrong summary). */
export function overrideMock(task: LlmTask, fn: Handler | null): void {
  if (fn) overrides.set(task, fn);
  else overrides.delete(task);
}
const overrides = new Map<LlmTask, Handler>();

function run(req: TextRequest & { image?: Buffer; mimeType?: string }): unknown {
  const fn = overrides.get(req.task) ?? handlers.get(req.task);
  if (!fn) throw new Error(`mock LLM has no handler for task '${req.task}'`);
  return fn(req);
}

export class MockLLM implements LLMProvider {
  readonly name = "mock";
  readonly supportsVision: boolean = true;
  async text(req: TextRequest): Promise<string> {
    return String(run(req));
  }
  async structured<T>(req: StructuredRequest<T>): Promise<T> {
    return req.schema.parse(run(req));
  }
  async vision<T>(req: VisionRequest<T>): Promise<T> {
    return req.schema.parse(run(req));
  }
}
