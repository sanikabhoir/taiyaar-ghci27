/**
 * Quotation check. A photo is read by the AI provider's vision model when one is configured; otherwise
 * (and always as an option) she types the quoted amounts. The comparison itself is deterministic code.
 * The photo is NOT stored: only what was read and the result.
 */
import fs from "node:fs";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { projects, quotations } from "../db/repositories.js";
import { ah, HttpError, notFound } from "../lib/http.js";
import { getLLM } from "../llm/index.js";
import { combineQuotations, compareQuotation } from "../quotation/compare.js";
import { QUOTATION_DIR, readQuotation } from "../quotation/read.js";
import { renderQuotation } from "../quotation/render.js";
import { PLAN_SAMPLE_IDS, SAMPLE_QUOTATIONS, samplesFor } from "../quotation/samples.js";
import { ManualQuotationSchema, manualToExtraction, type QuotationExtraction } from "../quotation/types.js";

export const router = Router();
/** Sample quotation images and their list need no login (they are fictional demo files). */
export const publicRouter = Router();
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });
const Fid = z.uuid();
const SampleId = z.enum(SAMPLE_QUOTATIONS.map((s) => s.id) as [string, ...string[]]);
const PlanSampleId = z.enum(PLAN_SAMPLE_IDS);

/** Every quotation she has entered, checked together against her CURRENT plan (E21). */
async function overview(founderId: string) {
  const file = await projects.require(founderId);
  const all = await quotations.all(founderId);
  const list = all.map((q) => {
    const extraction = q.extraction as QuotationExtraction;
    return { id: q.id, extraction, comparison: compareQuotation(file.input.capexItems, extraction), sample: q.sample, manual: Boolean(q.manual) };
  });
  const combined = combineQuotations(file.input.capexItems, list);
  return { quotations: list, combined, latest: list.at(-1) ?? null };
}

async function save(founderId: string, extraction: QuotationExtraction, opts: { sample: boolean; manual: boolean }) {
  const file = await projects.require(founderId);
  const comparison = compareQuotation(file.input.capexItems, extraction);
  await quotations.add(founderId, extraction, comparison, opts.sample, opts.manual);
  // kept for older clients: the result of this one quotation at the top level
  return { extraction, comparison, sample: opts.sample, manual: opts.manual, simulated: opts.sample, ...(await overview(founderId)) };
}

async function fromImage(founderId: string, image: Buffer, mimeType: string, sample: boolean) {
  await projects.require(founderId);
  const llm = await getLLM();
  if (!llm.supportsVision) throw new HttpError(501, "photo_not_supported", "the AI provider cannot read photos; type the quoted amounts instead");
  let extraction: QuotationExtraction;
  try {
    extraction = await readQuotation(llm, image, mimeType);
  } catch (e) {
    // the photo reader is busy (rate limit) or down: say so clearly; she can type the amounts meanwhile
    console.warn(`quotation photo read failed (${/HTTP (\d{3})/.exec((e as Error).message)?.[1] ?? "error"})`); // status only: provider messages can carry account ids
    throw new HttpError(503, "photo_busy", "the photo could not be read just now; try again in a minute or type the quoted amounts");
  }
  return save(founderId, extraction, { sample, manual: false });
}

publicRouter.get("/quotation/samples", (_req, res) => {
  res.json({
    simulated: true,
    samples: SAMPLE_QUOTATIONS.map((s) => ({ id: s.id, titleHi: s.titleHi, titleEn: s.titleEn, imageUrl: `/api/quotation/samples/${s.id}.png` })),
  });
});

publicRouter.get("/quotation/samples/:file", (req, res) => {
  const id = SampleId.safeParse(req.params.file.replace(/\.png$/, ""));
  if (!id.success) throw notFound("sample");
  const p = path.join(QUOTATION_DIR(), `${id.data}.png`);
  if (!fs.existsSync(p)) throw notFound("sample image (run npm run make-fixtures -w backend)");
  res.type("png").send(fs.readFileSync(p));
});

/** E18: three SAMPLE quotations made from HER plan (fictional shops), with their pictures. */
router.get(
  "/quotation/:fid/samples",
  ah(async (req, res) => {
    const file = await projects.require(Fid.parse(req.params.fid));
    res.json({
      simulated: true,
      samples: samplesFor(file.input.capexItems).map((s) => ({
        id: s.id,
        titleHi: s.titleHi,
        titleEn: s.titleEn,
        image: `data:image/png;base64,${renderQuotation(s).toString("base64")}`,
      })),
    });
  }),
);

router.post(
  "/quotation/:fid/sample/:sid",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    const planSid = PlanSampleId.safeParse(req.params.sid);
    const file = await projects.require(fid);
    // her own plan's samples; the old fixed ids (q1_match...) are the committed images
    const sample = planSid.success
      ? samplesFor(file.input.capexItems).find((s) => s.id === planSid.data)
      : SAMPLE_QUOTATIONS.find((s) => s.id === SampleId.parse(req.params.sid));
    if (!sample) throw notFound("sample");
    const llm = await getLLM();
    // Without a vision model the sample's printed contents are used directly (what the picture shows).
    if (!llm.supportsVision) {
      res.json(await save(fid, sample.extraction, { sample: true, manual: false }));
      return;
    }
    if (planSid.success) {
      try {
        res.json(await fromImage(fid, renderQuotation(sample), "image/png", true));
      } catch (e) {
        // a SAMPLE's contents are known: if the reader is busy, show what the picture says
        if (!(e instanceof HttpError && e.code === "photo_busy")) throw e;
        res.json(await save(fid, sample.extraction, { sample: true, manual: false }));
      }
      return;
    }
    const p = path.join(QUOTATION_DIR(), `${sample.id}.png`);
    if (!fs.existsSync(p)) throw notFound("sample");
    res.json(await fromImage(fid, fs.readFileSync(p), "image/png", true));
  }),
);

/** Typed quotation: the amount quoted for each planned item (empty = not on the quotation). */
router.post(
  "/quotation/:fid/manual",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    const x = manualToExtraction(ManualQuotationSchema.parse(req.body));
    // items left empty are fine (not on this quotation); a quotation with no amount at all is not one
    if (!x.lines.length) throw new HttpError(400, "no_amounts", "type at least one quoted amount");
    res.json(await save(fid, x, { sample: false, manual: true }));
  }),
);

router.post(
  "/quotation/:fid",
  upload.single("photo"),
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    if (!req.file) throw new HttpError(400, "invalid_input", "photo is required (field 'photo')");
    if (!IMAGE_TYPES.includes(req.file.mimetype)) throw new HttpError(415, "unsupported_image", "use a JPEG, PNG or WebP photo");
    res.json(await fromImage(fid, req.file.buffer, req.file.mimetype, false));
  }),
);

router.get(
  "/quotation/:fid",
  ah(async (req, res) => {
    res.json(await overview(Fid.parse(req.params.fid)));
  }),
);

router.delete(
  "/quotation/:fid/:qid",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    await quotations.remove(fid, z.string().max(40).parse(req.params.qid));
    res.json(await overview(fid));
  }),
);

router.delete(
  "/quotation/:fid",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    await quotations.clear(fid);
    res.json(await overview(fid));
  }),
);
