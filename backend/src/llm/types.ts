/** LLM provider interface. Every call names a `task` so the mock can answer deterministically. */
import type { z } from "zod";

export type LlmTask =
  | "interview.extract"
  | "interview.sentence"
  | "verdict.explain"
  | "scheme.answer"
  | "scheme.searchWords"
  | "quotation.read"
  | "summary.audio"
  | "rehearsal.feedback"
  | "checkin.fix";

export interface TextRequest {
  task: LlmTask;
  system: string;
  prompt: string;
  /** Structured context (engine JSON, field ids...). Real providers see it inside `prompt`; the mock reads it directly. */
  context: Record<string, unknown>;
  /** Stops the request (and any waiting to retry) when the time limit is reached. */
  signal?: AbortSignal;
}

export interface StructuredRequest<T> extends TextRequest {
  schema: z.ZodType<T>;
}

export interface VisionRequest<T> extends StructuredRequest<T> {
  image: Buffer;
  mimeType: string;
}

export interface LLMProvider {
  readonly name: string;
  /** Whether quotation photos can be read; when false the quotation check works by typed amounts. */
  readonly supportsVision: boolean;
  text(req: TextRequest): Promise<string>;
  structured<T>(req: StructuredRequest<T>): Promise<T>;
  vision<T>(req: VisionRequest<T>): Promise<T>;
}
