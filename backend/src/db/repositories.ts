/** Repository layer: the only module that talks to Mongoose models for user and founder data. */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";
import { loadBenchmark } from "../config/data.js";
import { paramsFromConfig } from "../config/engineParams.js";
import { ENGINE_VERSION } from "../engine/index.js";
import { type ProjectInput, ProjectInputSchema, type ProjectResult } from "../engine/types.js";
import { evaluateProject } from "../engine/verdict.js";
import type { InterviewState } from "../interview/flow.js";
import { notFound } from "../lib/http.js";
import type { Lang } from "../lib/lang.js";
import { getSettings } from "../settings.js";
import { CheckIn, Founder, FOUNDER_COLLECTIONS, Interview, ProjectFile, QuotationCheck, Rehearsal, User } from "./models.js";

export interface UserDoc {
  _id: string;
  email?: string;
  phone?: string;
  passwordHash: string;
  lang: Lang;
  founderId: string;
  createdAt?: Date;
}

export interface FounderDoc {
  _id: string;
  name: string;
  lang: Lang;
  consentAt: Date;
  isSample: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export type TextKind = "verdict" | "summary";
/** A text about the result, written by the LLM, or the template when the LLM could not write one. */
export interface StoredText {
  text: string;
  source: "llm" | "template";
  at: Date;
}
export type StoredTexts = Partial<Record<Lang, Partial<Record<TextKind, StoredText>>>>;

export interface ProjectFileDoc {
  founderId: string;
  input: ProjectInput;
  profile: { name: string; education: string; location: string; existingLoans: boolean };
  result: ProjectResult;
  verdict: string;
  /** Stored texts, valid for `profileVersion` only. */
  texts: StoredTexts;
  profileVersion: string;
  plan: "full" | "suggested";
  /** Who picked the scheme: Taiyaar's recommendation (default) or her own choice in the form's advanced option. */
  schemeChosenBy?: "taiyaar" | "founder";
  engineVersion?: string;
  updatedAt?: Date;
}

export const users = {
  async create(data: { email?: string; phone?: string; passwordHash: string; lang: Lang; founderId: string }): Promise<UserDoc> {
    const doc = await User.create({ _id: crypto.randomUUID(), ...data });
    return doc.toObject() as UserDoc;
  },
  async byId(id: string): Promise<UserDoc | null> {
    return User.findById(id).lean<UserDoc>();
  },
  async byLogin(login: { email?: string; phone?: string }): Promise<UserDoc | null> {
    if (login.email) return User.findOne({ email: login.email.toLowerCase() }).lean<UserDoc>();
    if (login.phone) return User.findOne({ phone: login.phone }).lean<UserDoc>();
    return null;
  },
  async setLang(id: string, lang: Lang) {
    const u = await User.findByIdAndUpdate(id, { lang }, { returnDocument: "after" }).lean<UserDoc>();
    if (u) await Founder.updateOne({ _id: u.founderId }, { lang });
  },
  async remove(id: string) {
    await User.deleteOne({ _id: id });
  },
  async removeByFounder(founderId: string) {
    await User.deleteOne({ founderId });
  },
};

export const founders = {
  async create(lang: Lang, isSample = false, name = ""): Promise<FounderDoc> {
    const doc = await Founder.create({ _id: crypto.randomUUID(), lang, consentAt: new Date(), isSample, name });
    return doc.toObject() as FounderDoc;
  },
  async get(id: string): Promise<FounderDoc> {
    const doc = await Founder.findById(id).lean<FounderDoc>();
    if (!doc) throw notFound("Founder");
    return doc;
  },
  async setName(id: string, name: string) {
    await Founder.updateOne({ _id: id }, { name });
  },
  /** Ids of sample (demo) founders made before `date`. Never a real founder. */
  async samplesBefore(date: Date, limit: number): Promise<string[]> {
    const rows = await Founder.find({ isSample: true, createdAt: { $lt: date } }, { _id: 1 }).limit(limit).lean<Array<{ _id: string }>>();
    return rows.map((r) => r._id);
  },
  async list(): Promise<FounderDoc[]> {
    return Founder.find().sort({ updatedAt: -1 }).lean<FounderDoc[]>();
  },
  /** "Start over": her business profile and everything worked out from it is removed; the account stays. */
  async resetBusiness(id: string): Promise<void> {
    for (const m of FOUNDER_COLLECTIONS) await (m as typeof Interview).deleteMany({ founderId: id });
    await Founder.updateOne({ _id: id }, { name: "" });
    fs.rmSync(path.join(getSettings().outputDir, id), { recursive: true, force: true });
  },
  /** "Delete my data": removes every record and generated file for this founder. */
  async deleteAll(id: string): Promise<void> {
    await Founder.deleteOne({ _id: id });
    for (const m of FOUNDER_COLLECTIONS) await (m as typeof Interview).deleteMany({ founderId: id });
    fs.rmSync(path.join(getSettings().outputDir, id), { recursive: true, force: true });
  },
};

export const interviews = {
  async get(founderId: string): Promise<InterviewState | null> {
    const doc = await Interview.findOne({ founderId }).lean<{ state: InterviewState }>();
    return doc?.state ?? null;
  },
  async save(founderId: string, state: InterviewState) {
    await Interview.updateOne({ founderId }, { state }, { upsert: true });
  },
  async remove(founderId: string) {
    await Interview.deleteOne({ founderId });
  },
};

const newVersion = () => crypto.randomUUID();

export const projects = {
  async get(founderId: string): Promise<ProjectFileDoc | null> {
    const doc = await ProjectFile.findOne({ founderId }).lean<ProjectFileDoc>();
    if (!doc) return null;
    if (doc.engineVersion !== ENGINE_VERSION) return projects.reevaluate(doc);
    return { ...doc, texts: doc.texts ?? {} };
  },
  /** Re-run the current engine on a stored file's input; cached texts are dropped (their numbers may be old). */
  async reevaluate(doc: ProjectFileDoc): Promise<ProjectFileDoc> {
    const input = ProjectInputSchema.parse(doc.input);
    const result = evaluateProject(input, paramsFromConfig(), loadBenchmark(input.businessType));
    const plan = doc.plan === "suggested" && result.suggested ? "suggested" : result.verdict === "READY_WITH_SMALLER_LOAN" ? "suggested" : "full";
    const fresh = { input, result, verdict: result.verdict, texts: {}, profileVersion: newVersion(), plan, engineVersion: ENGINE_VERSION } as const;
    await ProjectFile.updateOne({ founderId: doc.founderId }, fresh);
    return { ...doc, ...fresh };
  },
  async require(founderId: string): Promise<ProjectFileDoc> {
    const p = await projects.get(founderId);
    if (!p) throw notFound("Project file (register your business first)");
    return p;
  },
  async save(founderId: string, data: Omit<ProjectFileDoc, "founderId" | "updatedAt" | "texts" | "profileVersion">): Promise<ProjectFileDoc> {
    const doc = { ...data, texts: {}, profileVersion: newVersion(), engineVersion: ENGINE_VERSION };
    await ProjectFile.updateOne({ founderId }, doc, { upsert: true });
    return { founderId, ...doc };
  },
  /** Words only (demo account): the figures and the plan stay as they are; texts with the old name are dropped. */
  async setProfileWords(founderId: string, words: { name: string; location: string; education: string }, activity: string) {
    const set = { ...Object.fromEntries(Object.entries(words).map(([k, v]) => [`profile.${k}`, v])), "input.activity": activity, texts: {}, profileVersion: newVersion() };
    await ProjectFile.updateOne({ founderId }, { $set: set });
  },
  async setPlan(founderId: string, plan: "full" | "suggested") {
    await ProjectFile.updateOne({ founderId }, { plan, texts: {}, profileVersion: newVersion() });
  },
  /** Store a text, unless her profile or plan has changed since it was started. */
  async setText(founderId: string, profileVersion: string, lang: Lang, kind: TextKind, text: StoredText) {
    await ProjectFile.updateOne({ founderId, profileVersion }, { [`texts.${lang}.${kind}`]: text });
  },
};

export const checkins = {
  async list(founderId: string) {
    return CheckIn.find({ founderId }).sort({ week: 1 }).lean<Array<{ week: number; simulated: boolean; data: Record<string, unknown> }>>();
  },
  async upsert(founderId: string, week: number, simulated: boolean, data: Record<string, unknown>) {
    await CheckIn.updateOne({ founderId, week }, { simulated, data }, { upsert: true });
  },
  async clear(founderId: string) {
    await CheckIn.deleteMany({ founderId });
  },
};

export const rehearsals = {
  async get<T>(founderId: string): Promise<T | null> {
    const doc = await Rehearsal.findOne({ founderId }).lean<{ state: T }>();
    return doc?.state ?? null;
  },
  async save(founderId: string, state: unknown) {
    await Rehearsal.updateOne({ founderId }, { state }, { upsert: true });
  },
  async remove(founderId: string) {
    await Rehearsal.deleteOne({ founderId });
  },
};

export const quotations = {
  async add(founderId: string, extraction: unknown, comparison: unknown, sample: boolean, manual = false) {
    const d = await QuotationCheck.create({ founderId, extraction, comparison, sample, manual });
    return String(d._id);
  },
  /** All her quotations, oldest first (they are checked together). */
  async all(founderId: string) {
    const rows = await QuotationCheck.find({ founderId })
      .sort({ createdAt: 1 })
      .lean<Array<{ _id: unknown; extraction: unknown; comparison: unknown; sample: boolean; manual?: boolean }>>();
    return rows.map(({ _id, ...r }) => ({ id: String(_id), ...r }));
  },
  async remove(founderId: string, id: string) {
    if (!mongoose.isValidObjectId(id)) return;
    await QuotationCheck.deleteOne({ founderId, _id: id });
  },
  async clear(founderId: string) {
    await QuotationCheck.deleteMany({ founderId });
  },
  async latest(founderId: string) {
    return QuotationCheck.findOne({ founderId })
      .sort({ createdAt: -1 })
      .lean<{ extraction: unknown; comparison: unknown; sample: boolean; manual?: boolean }>();
  },
};
