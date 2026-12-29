/**
 * Full journey in each language: sign up -> register the business by FORM -> dashboard -> each of the
 * four sections. Every page is checked to be entirely in the chosen language. Mock providers only.
 */
import { expect, test } from "@playwright/test";
import { expectPureLanguage, goTo, signUp, tr } from "./helpers";

const PEOPLE = {
  hi: { name: "मीना", location: "रामनगर", activity: "महिलाओं के कपड़ों की सिलाई" },
  en: { name: "Lata", location: "Rampur", activity: "Stitching women's clothes" },
} as const;

for (const lang of ["hi", "en"] as const) {
  test(`${lang}: sign up, register by form, then the dashboard and all four sections`, async ({ page }) => {
    const p = PEOPLE[lang];
    const L = (k: string, v?: Record<string, string | number>) => tr(lang, k, v);
    await signUp(page, lang);
    await expectPureLanguage(page, lang);

    // --- register by form ---
    await page.getByRole("link", { name: L("dash.registerCta") }).click();
    await page.getByRole("tab", { name: L("reg.byForm") }).click();
    await page.getByLabel(L("form.name"), { exact: true }).fill(p.name);
    await page.getByLabel(L("form.age")).fill("34");
    await page.getByRole("radiogroup", { name: L("form.isWoman") }).getByText(L("common.yes")).click();
    await page.getByLabel(L("form.socialCategory")).selectOption("general");
    await page.getByLabel(L("form.education")).fill(lang === "hi" ? "दसवीं" : "Class 10");
    await page.getByLabel(L("form.businessType")).selectOption("tailoring");
    // B7: no scheme question: Taiyaar recommends the scheme
    await expect(page.getByLabel(L("form.schemeMine"))).toBeHidden();
    await page.getByLabel(L("form.activity")).fill(p.activity);
    await page.getByLabel(L("form.area")).selectOption("rural");
    await page.getByLabel(L("form.location")).fill(p.location);
    const equipment = page.locator("section", { has: page.getByRole("heading", { name: L("form.secEquipment") }) }).locator("input[inputmode=numeric]");
    await expect(equipment.first()).toBeVisible();
    const amounts = ["1,80,000", "44000", "40000"];
    for (let i = 0; i < Math.min(3, await equipment.count()); i++) await equipment.nth(i).fill(amounts[i]);
    await page.getByLabel(L("form.monthlyRent")).fill("3000");
    await page.getByLabel(L("form.monthlyWages")).fill("16000");
    await page.getByLabel(L("form.monthlyUtilities")).fill("2000");
    await page.getByLabel(L("form.monthlyOtherFixed")).fill("1000");
    await page.getByLabel(L("form.monthlyHouseholdDrawings")).fill("15000");
    await page.locator("#f-pricePerUnit").fill("200");
    await page.locator("#f-rawMaterialPerUnit").fill("40");
    await page.locator("#f-dailyCapacity").fill("90");
    await page.locator("#f-expectedUnitsPerDay").fill("14");
    await page.getByRole("radiogroup", { name: L("form.existingLoans") }).getByText(L("common.no")).click();
    await expectPureLanguage(page, lang, [p.name, p.location, p.activity, "Class 10"]);
    await page.getByRole("button", { name: L("form.submit") }).click();

    // --- dashboard ---
    await expect(page.getByTestId("verdict")).toBeVisible({ timeout: 30_000 });
    for (const id of ["card-schemes", "card-business", "card-growth", "card-practice"]) await expect(page.getByTestId(id)).toBeVisible();
    await expectPureLanguage(page, lang, [p.name]);

    // --- a) schemes ---
    await page.getByTestId("card-schemes").click();
    await expect(page.getByTestId("scheme-name")).toContainText("PMEGP");
    await expect(page.getByTestId("documents").getByRole("checkbox").first()).toBeVisible();
    await expect(page.getByTestId("todo").locator("li").first()).toBeVisible();
    await page.getByLabel(L("schemes.askLabel")).fill(lang === "hi" ? "मुद्रा योजना में सब्सिडी है क्या?" : "Is there a subsidy in the Mudra scheme?");
    await page.getByRole("button", { name: L("schemes.askButton") }).click();
    await expect(page.getByTestId("scheme-answer")).toBeVisible({ timeout: 30_000 });
    await expectPureLanguage(page, lang, [p.name, p.location]);

    // --- b) know your business ---
    await goTo(page, L("nav.business"));
    await expect(page.getByTestId("figures")).toBeVisible();
    await expect(page.getByTestId("stress").locator("li")).toHaveCount(2);
    // quotation by typed amounts (photo reading may be unavailable)
    const quote = page.getByTestId("quotation");
    await quote.getByPlaceholder(L("quote.amountPlaceholder")).first().fill("198000");
    await quote.getByRole("button", { name: L("quote.check") }).click();
    await expect(page.getByTestId("quote-result")).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: L("biz.report") }).click();
    expect((await download).suggestedFilename()).toMatch(new RegExp(`project-report-${lang}\\.pdf$`));
    await expectPureLanguage(page, lang, [p.name, p.location]);

    // --- c) growth ---
    await goTo(page, L("nav.growth"));
    await expect(page.getByTestId("chart-monthly").locator("svg")).toBeVisible();
    await expect(page.getByTestId("chart-yearly-sales").locator("svg")).toBeVisible();
    await page.locator("#ci-units").fill("60");
    await page.getByRole("button", { name: L("growth.save") }).click();
    await expect(page.getByTestId("latest-checkin").getByTestId("checkin-status")).toBeVisible();
    await expect(page.getByTestId("latest-checkin")).toContainText(L("growth.fix"));
    await expectPureLanguage(page, lang, [p.name]);

    // --- d) interview practice ---
    await goTo(page, L("nav.practice"));
    await page.getByRole("button", { name: L("practice.start") }).click();
    await expect(page.getByTestId("officer-question")).not.toBeEmpty();
    await page.getByPlaceholder(L("common.typeHere")).fill(lang === "hi" ? "मैं महिलाओं के सूट और ब्लाउज़ सिलूँगी, रोज़ चौदह कपड़े।" : "I will stitch suits and blouses for women, fourteen a day.");
    await page.getByRole("button", { name: L("common.send") }).click();
    await expect(page.getByTestId("practice-rating").first()).toBeVisible();
    await expectPureLanguage(page, lang, [p.name, "मैं महिलाओं के सूट और ब्लाउज़ सिलूँगी, रोज़ चौदह कपड़े।", "I will stitch suits and blouses for women, fourteen a day."]);

    // --- language switch is remembered for her ---
    const other = lang === "hi" ? "en" : "hi";
    await page.getByRole("button", { name: other === "hi" ? "हिंदी" : "English" }).click();
    await expect(page.getByRole("button", { name: tr(other, "nav.logout") })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("button", { name: tr(other, "nav.logout") })).toBeVisible();
  });
}
