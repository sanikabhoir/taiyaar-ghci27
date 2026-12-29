/** "Your work in a few words", from a longer chat message: "Making namkeen packets", never the message itself. */
import { paramsFromConfig } from "../config/engineParams.js";
import { matchExcludedActivity } from "../engine/eligibility.js";
import type { BusinessType } from "../engine/types.js";
import type { Bi } from "./fields.js";
import { wholeWords } from "./ruleExtract.js";

const PRODUCTS: Record<BusinessType, Array<[string[], Bi]>> = {
  snacks: [
    [["namkeen", "farsan", "नमकीन"], { en: "namkeen", hi: "नमकीन" }],
    [["papad", "पापड़", "पापड"], { en: "papad", hi: "पापड़" }],
    [["chakli", "चकली"], { en: "chakli", hi: "चकली" }],
    [["chips", "चिप्स"], { en: "chips", hi: "चिप्स" }],
    [["mathri", "मठरी"], { en: "mathri", hi: "मठरी" }],
    [["bhujia", "भुजिया"], { en: "bhujia", hi: "भुजिया" }],
  ],
  tailoring: [
    [["blouse", "blouses", "ब्लाउज़"], { en: "blouses", hi: "ब्लाउज़" }],
    [["uniform", "uniforms", "यूनिफ़ॉर्म", "वर्दी"], { en: "uniforms", hi: "वर्दी" }],
    [["kurti", "kurtis", "कुर्ती"], { en: "kurtis", hi: "कुर्ती" }],
    [["women's clothes", "ladies clothes", "mahilaon ke kapde", "महिलाओं के कपड़े"], { en: "women's clothes", hi: "महिलाओं के कपड़े" }],
  ],
  beauty_parlour: [],
};
const PACKETS = wholeWords(["packet", "packets", "पैकेट"]);
const GENERAL: Record<BusinessType, Bi> = {
  snacks: { en: "Making snacks", hi: "नमकीन और नाश्ता बनाना" },
  tailoring: { en: "Stitching clothes", hi: "कपड़ों की सिलाई" },
  beauty_parlour: { en: "Beauty parlour", hi: "ब्यूटी पार्लर" },
};

export function describeWork(message: string, type: BusinessType): string {
  const t = message.normalize("NFC").toLowerCase().replace(/[.,!?।]/g, " ");
  const lang = /[\u0900-\u097F]/.test(message) ? "hi" : "en";
  const found = PRODUCTS[type].filter(([w]) => wholeWords(w).test(t)).map(([, name]) => name[lang]);
  let out = GENERAL[type][lang];
  if (found.length) {
    const list = found.length > 1 ? `${found.slice(0, -1).join(", ")} ${lang === "hi" ? "और" : "and"} ${found[found.length - 1]}` : found[0];
    if (type === "tailoring") out = lang === "hi" ? `${list} की सिलाई` : `Stitching ${list}`;
    else if (PACKETS.test(t)) out = lang === "hi" ? `${list} के पैकेट बनाना` : `Making ${list} packets`;
    else out = lang === "hi" ? `${list} बनाना` : `Making ${list}`;
  }
  // work that a scheme does not allow must stay visible to the eligibility check
  const excluded = matchExcludedActivity(message, paramsFromConfig().pmegp.excludedActivities);
  return excluded ? `${out} (${excluded})` : out;
}
