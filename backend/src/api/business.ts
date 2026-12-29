/** Register your business: the form and the chat both save to this one profile. */
import { Router } from "express";
import { z } from "zod";
import { interviews, projects } from "../db/repositories.js";
import { ah } from "../lib/http.js";
import { benchLookup } from "../services/bench.js";
import { applyForm, BusinessCompleteSchema, BusinessDraftSchema, catalog, formFromState } from "../services/business.js";
import { buildProjectFile } from "../services/projectFile.js";

export const router = Router();
const Fid = z.uuid();
const SaveSchema = z.object({ values: z.record(z.string(), z.unknown()), complete: z.boolean().default(false) });

router.get(
  "/business/:fid",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    const state = await interviews.get(fid);
    res.json({ values: formFromState(state), registered: (await projects.get(fid)) !== null, complete: state?.done ?? false, catalog: catalog() });
  }),
);

/** Save a draft (any fields) or the complete form (all fields, validated). Complete -> engine runs. */
router.put(
  "/business/:fid",
  ah(async (req, res) => {
    const fid = Fid.parse(req.params.fid);
    const { values, complete } = SaveSchema.parse(req.body);
    const form = complete ? BusinessCompleteSchema.parse(values) : BusinessDraftSchema.parse(values);
    // optional on the form: an empty answer still counts as answered
    if (complete) form.education ??= "";
    if (complete && form.businessType) {
      // equipment left empty means "not needed"
      const capex = { ...(form.capex ?? {}) };
      for (const item of benchLookup(form.businessType).standard_capex_items) capex[item.id] ??= 0;
      form.capex = capex;
    }
    const state = applyForm(await interviews.get(fid), form);
    await interviews.save(fid, state);
    let verdict: string | null = null;
    if (state.done) verdict = (await buildProjectFile(fid, state)).result.verdict;
    res.json({ saved: true, complete: state.done, registered: state.done, verdict, values: formFromState(state) });
  }),
);
