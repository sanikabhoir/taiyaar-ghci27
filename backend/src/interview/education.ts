/**
 * Has she passed class 8? Read from her own words ("12th pass", "पाँचवीं तक", "graduate"), by rules only.
 * null = she did not say, or it is not clear: then she is only told about the rule, never refused.
 */
const HIGHER =
  /graduat|degree|diploma|\biti\b|\bssc\b|\bhsc\b|matric|metric|inter(mediate)?\b|high school|college|\bb\.? ?(a|com|sc|ed|tech)\b|\bm\.? ?(a|com|sc|ed|tech)\b|\bmba\b|eighth|ninth|tenth|eleventh|twelfth|aathvi|nauvi|dasvi|barahvi|आठव|नौव|नव[ीे]ं|दसव|ग्यारहव|बारहव|मैट्रिक|इंटर|स्नातक|ग्रेजु|डिप्लोमा|डिग्री|आईटीआई|कॉलेज/i;
const LOWER =
  /illiterate|no school|not stud|never|did ?n.?t stud|primary|first|second|third|fourth|fifth|sixth|seventh|anpadh|paanchvi|saatvi|अनपढ़|नहीं पढ़|पढ़ी नहीं|पढ़ाई नहीं|प्राथमिक|प्राइमरी|पहली|दूसरी|तीसरी|चौथी|पाँचव|पांचव|छठ|सातव/i;

export function passedClass8(education: string): boolean | null {
  const text = education.normalize("NFC").replace(/[०-९]/g, (d) => String("०१२३४५६७८९".indexOf(d)));
  if (/below 8|under 8|fail\w* (in )?(class )?8|8.{0,8}(fail|फेल|फ़ेल)|आठव.{0,8}(फेल|फ़ेल)/i.test(text)) return false;
  const classes = [...text.matchAll(/(?<!\d)\d{1,2}(?!\d)/g)].map((m) => Number(m[0])).filter((n) => n >= 1 && n <= 12);
  if (HIGHER.test(text)) return true;
  if (classes.length) return Math.max(...classes) >= 8;
  return LOWER.test(text) ? false : null;
}
