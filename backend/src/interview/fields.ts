/**
 * Interview fields, asked one at a time in this order, in Hindi (Devanagari) or English.
 * The same field ids are used by the registration form, so the chat and the form fill one profile.
 * Privacy: there is deliberately NO field for Aadhaar, PAN or bank account numbers.
 */
import { formatInr, groupIndian, toPaise } from "../engine/money.js";
import type { Lang } from "../lib/lang.js";

export type FieldKind = "text" | "number" | "money" | "enum" | "yesno" | "capex" | "capex_extra";
export type Bi = { hi: string; en: string };

export interface FieldDef {
  id: string;
  kind: FieldKind;
  /** {unit} is replaced with the unit noun ("garment"), {units} with its plural ("garments"), {item} with the equipment name. */
  question: Bi;
  label: Bi;
  options?: Record<string, readonly string[]>;
  min?: number;
  max?: number;
}

/** Words that pick an option from a free answer (Devanagari, romanised Hindi and English). */
export const ENUM_OPTIONS = {
  business_type: {
    tailoring: ["silai", "silaai", "tailor", "tailoring", "stitching", "stitch", "boutique", "kapde", "kapda", "sewing", "blouse", "सिलाई", "दर्जी", "टेलर", "टेलरिंग", "स्टिचिंग", "बुटीक", "कपड़े", "ब्लाउज़"],
    snacks: ["namkeen", "papad", "chakli", "snack", "snacks", "chips", "mathri", "bhujia", "farsan", "नमकीन", "पापड़", "पापड", "चकली", "चिप्स", "मठरी", "भुजिया", "स्नैक्स"],
    beauty_parlour: ["parlour", "parlor", "beauty", "salon", "makeup", "facial", "पार्लर", "ब्यूटी", "सैलून", "मेकअप", "फ़ेशियल"],
  },
  scheme: {
    pmegp: ["pmegp", "pm egp", "subsidy", "kvic", "sarkari subsidy", "dic", "पीएमईजीपी", "सब्सिडी", "सरकारी सहायता", "सहायता वाली"],
    mudra: ["mudra", "shishu", "kishor", "kishore", "tarun", "मुद्रा", "शिशु", "किशोर", "तरुण"],
    unknown: ["pata nahi", "nahi pata", "malum nahi", "maloom nahi", "don't know", "dont know", "not sure", "aap batao", "aap bataiye", "पता नहीं", "नहीं पता", "मालूम नहीं", "आप बताइए", "आप बताओ"],
  },
  area: {
    rural: ["gaon", "gaanv", "gav", "village", "gramin", "rural", "गांव", "गाँव", "ग्रामीण", "देहात"],
    urban: ["shahar", "sheher", "city", "town", "kasba", "qasba", "urban", "nagar", "शहर", "कस्बा", "क़स्बा", "नगर", "शहरी"],
  },
  social_category: {
    sc: ["sc", "anusuchit jati", "scheduled caste", "अनुसूचित जाति", "एससी"],
    st: ["st", "janjati", "adivasi", "scheduled tribe", "जनजाति", "आदिवासी", "एसटी"],
    obc: ["obc", "pichda", "backward", "ओबीसी", "पिछड़ा", "पिछड़ा वर्ग"],
    minority: ["minority", "alpsankhyak", "muslim", "christian", "isai", "sikh", "buddh", "jain", "अल्पसंख्यक", "मुस्लिम", "ईसाई", "सिख", "बौद्ध", "जैन"],
    general: ["general", "samanya", "open", "जनरल", "सामान्य"],
  },
} as const;

export const FIELDS: FieldDef[] = [
  { id: "name", kind: "text", label: { hi: "नाम", en: "name" }, question: { hi: "नमस्ते! मैं तैयार हूँ, आपकी कारोबार साथी। आपका नाम क्या है?", en: "Hello! I am Taiyaar, your business partner. What is your name?" } },
  { id: "business_type", kind: "enum", label: { hi: "काम", en: "business" }, options: ENUM_OPTIONS.business_type, question: { hi: "आप कौन सा काम शुरू करना चाहती हैं: सिलाई, नमकीन या पापड़ बनाना, या ब्यूटी पार्लर?", en: "Which business do you want to start: tailoring, snack-making, or a beauty parlour?" } },
  { id: "area", kind: "enum", label: { hi: "जगह", en: "area" }, options: ENUM_OPTIONS.area, question: { hi: "आपका काम गाँव में होगा या शहर में?", en: "Will the business be in a village or in a town or city?" } },
  { id: "is_woman", kind: "yesno", label: { hi: "महिला उद्यमी", en: "woman entrepreneur" }, question: { hi: "क्या कारोबार आप ख़ुद, एक महिला उद्यमी के रूप में, चलाएँगी? हाँ या नहीं कहिए।", en: "Will you run the business yourself as a woman entrepreneur? Say yes or no." } },
  { id: "age", kind: "number", label: { hi: "उम्र", en: "age" }, min: 10, max: 90, question: { hi: "आपकी उम्र कितनी है?", en: "How old are you?" } },
  { id: "social_category", kind: "enum", label: { hi: "श्रेणी", en: "category" }, options: ENUM_OPTIONS.social_category, question: { hi: "आपकी श्रेणी क्या है: सामान्य, SC, ST, OBC या अल्पसंख्यक?", en: "What is your category: general, SC, ST, OBC or minority?" } },
  { id: "education", kind: "text", label: { hi: "पढ़ाई", en: "education" }, question: { hi: "आपने कहाँ तक पढ़ाई की है?", en: "How far have you studied?" } },
  { id: "location", kind: "text", label: { hi: "जगह का नाम", en: "place" }, question: { hi: "कारोबार किस गाँव या शहर में होगा? सिर्फ़ जगह का नाम बताइए।", en: "Which village or town will the business be in? Just the name of the place." } },
  { id: "capex", kind: "capex", label: { hi: "सामान", en: "equipment" }, question: { hi: "{item} पर कुल कितना ख़र्च होगा? अगर नहीं चाहिए तो 'नहीं चाहिए' कहिए।", en: "How much will the {item} cost in total? Say 'not needed' if you do not need it." } },
  { id: "capex_extra", kind: "capex_extra", label: { hi: "और सामान", en: "other equipment" }, question: { hi: "क्या कोई और मशीन या सामान चाहिए? उसका नाम और दाम बताइए, या 'नहीं' कहिए।", en: "Do you need any other machine or equipment? Tell me its name and price, or say 'no'." } },
  { id: "price_per_unit", kind: "money", label: { hi: "एक {unit} का दाम", en: "the price of one {unit}" }, question: { hi: "एक {unit} के लिए आप ग्राहक से कितने पैसे लेंगी?", en: "How much will you charge the customer for one {unit}?" } },
  { id: "raw_material_per_unit", kind: "money", label: { hi: "एक {unit} का कच्चा माल", en: "the raw material for one {unit}" }, question: { hi: "एक {unit} के लिए कच्चे माल का कितना ख़र्च आता है?", en: "How much does the raw material for one {unit} cost?" } },
  { id: "daily_capacity", kind: "number", label: { hi: "रोज़ की क्षमता", en: "daily capacity" }, min: 1, max: 100000, question: { hi: "आपकी मशीनें और लोग मिलकर रोज़ ज़्यादा से ज़्यादा कितने {units} का काम कर सकते हैं?", en: "At most, how many {units} can your machines and people handle in a day?" } },
  { id: "expected_units_per_day", kind: "number", label: { hi: "रोज़ की बिक्री", en: "daily sales" }, min: 0, max: 100000, question: { hi: "शुरू में रोज़ कितने {units} की बिक्री की उम्मीद है?", en: "At the start, how many {units} do you expect to sell each day?" } },
  { id: "monthly_rent", kind: "money", label: { hi: "महीने का किराया", en: "the monthly rent" }, question: { hi: "दुकान या जगह का महीने का किराया कितना है? अपनी जगह हो तो 'नहीं' कहिए।", en: "What is the monthly rent for the shop or space? Say 'none' if it is your own place." } },
  { id: "monthly_wages", kind: "money", label: { hi: "महीने की तनख़्वाह", en: "the monthly wages" }, question: { hi: "कारीगर या मददगार को महीने में कुल कितनी तनख़्वाह देंगी? कोई न हो तो 'नहीं' कहिए।", en: "What are the total monthly wages for workers or helpers? Say 'none' if there are none." } },
  { id: "monthly_utilities", kind: "money", label: { hi: "बिजली-पानी का ख़र्च", en: "the electricity, water and gas cost" }, question: { hi: "बिजली, पानी और गैस का महीने का ख़र्च कितना होगा?", en: "What will electricity, water and gas cost each month?" } },
  { id: "monthly_other_fixed", kind: "money", label: { hi: "बाक़ी पक्का ख़र्च", en: "the other fixed costs" }, question: { hi: "और कोई पक्का महीने का ख़र्च, जैसे फ़ोन या आना-जाना? न हो तो 'नहीं' कहिए।", en: "Any other fixed monthly cost, like phone or travel? Say 'none' if there is none." } },
  { id: "monthly_household_drawings", kind: "money", label: { hi: "घर ख़र्च के लिए रक़म", en: "the money for household needs" }, question: { hi: "घर चलाने के लिए आपको कारोबार से हर महीने कितने पैसे निकालने होंगे?", en: "How much will you take from the business each month for household needs?" } },
  { id: "existing_loans", kind: "yesno", label: { hi: "पुराना लोन", en: "existing loans" }, question: { hi: "क्या अभी आप पर कोई और लोन चल रहा है? सिर्फ़ हाँ या नहीं बताइए। कोई पहचान नंबर मत बताइए।", en: "Do you have any other running loan? Just yes or no. Please do not share any ID numbers." } },
];

export const fieldDef = (id: string): FieldDef => {
  const base = id.startsWith("capex.") ? "capex" : id;
  const f = FIELDS.find((x) => x.id === base);
  if (!f) throw new Error(`unknown interview field ${id}`);
  return f;
};

export interface ReadbackCtx {
  unit: Bi;
  /** Plural unit noun ("garments" / "कपड़े"). */
  units?: Bi;
  item?: Bi;
  extraName?: string;
}

/** Read-back sentence for a number, e.g. "आपने कहा सिलाई मशीन पर ₹1,80,000 ख़र्च होगा। सही है?" */
/** Puts the unit words in. Hindi nouns in -आ change before का, के, की ...: "एक कपड़ा" but "एक कपड़े का दाम". */
export const withUnit = (text: string, unit: string, units: string) =>
  text
    .replace(/\{units\}/g, units)
    .replace(/\{unit\}(?=\s+(?:का|के|की|को|पर|में|से)(?:\s|$))/g, unit.replace(/ा$/, "े"))
    .replace(/\{unit\}/g, unit);

export function readback(field: string, value: number, ctx: ReadbackCtx, lang: Lang): string {
  const rupees = formatInr(toPaise(value));
  const n = groupIndian(value);
  const unit = ctx.unit[lang];
  const unitN = value === 1 ? unit : (ctx.units ?? ctx.unit)[lang];
  const hi = lang === "hi";
  switch (field) {
    case "age":
      return hi ? `आपने कहा आपकी उम्र ${n} साल है। सही है?` : `You said you are ${n} years old. Is that right?`;
    case "daily_capacity":
      return hi ? `आपने कहा रोज़ ज़्यादा से ज़्यादा ${n} ${unitN} का काम हो सकता है। सही है?` : `You said you can handle at most ${n} ${unitN} a day. Is that right?`;
    case "expected_units_per_day":
      return hi ? `आपने कहा रोज़ ${n} ${unitN} बिकने की उम्मीद है। सही है?` : `You said you expect to sell ${n} ${unitN} a day. Is that right?`;
    case "capex_extra":
      // Her own words are echoed only if they are in the screen's script (no mixed Hindi/English lines).
      if (hi) return /[\u0900-\u097F]/.test(ctx.extraName ?? "") && !/[A-Za-z]/.test(ctx.extraName ?? "") ? `आपने कहा ${ctx.extraName} ${rupees} का है। सही है?` : `आपने कहा यह सामान ${rupees} का है। सही है?`;
      return ctx.extraName && !/[\u0900-\u097F]/.test(ctx.extraName) ? `You said the ${ctx.extraName} costs ${rupees}. Is that right?` : `You said this item costs ${rupees}. Is that right?`;
    default:
      if (field.startsWith("capex.")) return hi ? `आपने कहा ${ctx.item?.hi} पर ${rupees} ख़र्च होगा। सही है?` : `You said the ${ctx.item?.en.toLowerCase()} will cost ${rupees}. Is that right?`;
      return hi
        ? `आपने कहा ${withUnit(fieldDef(field).label.hi, unit, unitN)} ${rupees} है। सही है?`
        : `You said ${withUnit(fieldDef(field).label.en, unit, unitN)} is ${rupees}. Is that right?`;
  }
}

export const bothLangs = (f: (lang: Lang) => string): Bi => ({ hi: f("hi"), en: f("en") });
