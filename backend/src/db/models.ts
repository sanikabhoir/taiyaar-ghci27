/**
 * Mongoose models. We store only what the loan file needs: no Aadhaar, PAN or bank account numbers
 * are collected anywhere. A user logs in with an email or a phone number (her choice) and a password
 * (stored only as a scrypt hash); each user owns exactly one founder file.
 */
import mongoose, { Schema } from "mongoose";

const opts = { timestamps: true, minimize: false } as const;

export const User = mongoose.model(
  "User",
  new Schema(
    {
      _id: { type: String, required: true },
      email: { type: String, default: undefined, lowercase: true, trim: true },
      phone: { type: String, default: undefined, trim: true },
      passwordHash: { type: String, required: true },
      lang: { type: String, enum: ["hi", "en"], default: "hi" },
      founderId: { type: String, required: true, unique: true },
    },
    opts,
  )
    .index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: "string" } } })
    .index({ phone: 1 }, { unique: true, partialFilterExpression: { phone: { $type: "string" } } }),
);

export const Founder = mongoose.model(
  "Founder",
  new Schema(
    {
      _id: { type: String, required: true },
      name: { type: String, default: "" },
      lang: { type: String, enum: ["hi", "en"], default: "hi" },
      consentAt: { type: Date, required: true },
      isSample: { type: Boolean, default: false },
    },
    opts,
  ),
);

export const Interview = mongoose.model(
  "Interview",
  new Schema({ founderId: { type: String, required: true, unique: true }, state: { type: Schema.Types.Mixed, required: true } }, opts),
);

export const ProjectFile = mongoose.model(
  "ProjectFile",
  new Schema(
    {
      founderId: { type: String, required: true, unique: true },
      input: { type: Schema.Types.Mixed, required: true },
      profile: { type: Schema.Types.Mixed, default: {} },
      result: { type: Schema.Types.Mixed, required: true },
      verdict: { type: String, required: true },
      /** Changes whenever the result or the chosen plan changes; stored texts belong to one version. */
      profileVersion: { type: String, default: "" },
      /** Texts written once per language: { en?: { verdict?, summary? }, hi?: {...} }. */
      texts: { type: Schema.Types.Mixed, default: {} },
      plan: { type: String, enum: ["full", "suggested"], default: "full" },
      /** The engine version that wrote `result` (see ENGINE_VERSION). */
      engineVersion: { type: String, default: "" },
      schemeChosenBy: { type: String, enum: ["taiyaar", "founder"], default: "taiyaar" },
    },
    opts,
  ),
);

export const CheckIn = mongoose.model(
  "CheckIn",
  new Schema(
    {
      founderId: { type: String, required: true, index: true },
      week: { type: Number, required: true },
      simulated: { type: Boolean, default: false },
      data: { type: Schema.Types.Mixed, required: true },
    },
    opts,
  ),
);

export const Rehearsal = mongoose.model(
  "Rehearsal",
  new Schema({ founderId: { type: String, required: true, unique: true }, state: { type: Schema.Types.Mixed, required: true } }, opts),
);

export const QuotationCheck = mongoose.model(
  "QuotationCheck",
  new Schema(
    { founderId: { type: String, required: true, index: true }, extraction: Schema.Types.Mixed, comparison: Schema.Types.Mixed, sample: Boolean, manual: Boolean },
    opts,
  ),
);

export const SchemeChunk = mongoose.model(
  "SchemeChunk",
  new Schema(
    {
      docId: { type: String, required: true, index: true },
      docTitle: String,
      sourceUrl: String,
      official: Boolean,
      section: String,
      page: { type: Number, default: null },
      text: { type: String, required: true },
      embedding: { type: [Number], required: true },
      embeddingModel: String,
      contentHash: String,
    },
    opts,
  ),
);

/** Provider calls per day, e.g. {_id: "2026-12-18:llm", calls: 120}. No personal data. */
export const Usage = mongoose.model("Usage", new Schema({ _id: String, calls: { type: Number, default: 0 } }, { versionKey: false }));

export const FOUNDER_COLLECTIONS = [Interview, ProjectFile, CheckIn, Rehearsal, QuotationCheck] as const;
