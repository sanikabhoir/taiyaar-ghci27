import { Router } from "express";
import { z } from "zod";
import { parseNumber } from "../lib/hindiNumbers.js";

export const router = Router();
const Schema = z.object({ text: z.string().trim().min(1).max(300) });

/** Spoken or typed Hindi/English number -> value (so number fields can be filled by voice). */
router.post("/util/parse-number", (req, res) => {
  const { text } = Schema.parse(req.body);
  res.json({ value: parseNumber(text) });
});
