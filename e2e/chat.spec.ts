/** Register through the CHAT (Hindi): typed answers, read-backs confirmed with the "हाँ" button. */
import { expect, test } from "@playwright/test";
import { personaScript, signUp, tr } from "./helpers";

test("hi: register by chat, then the dashboard shows the verdict", async ({ page }) => {
  await signUp(page, "hi");
  await page.getByRole("link", { name: tr("hi", "dash.registerCta") }).click();
  await page.getByRole("tab", { name: tr("hi", "reg.byChat") }).click();
  const log = page.getByTestId("chat-log");
  await expect(log).toBeVisible();
  const script = personaScript("meena");
  const used = new Map<string, number>();
  for (let i = 0; i < 120; i++) {
    if (await page.getByRole("link", { name: tr("hi", "chat.toDashboard") }).isVisible()) break;
    const expects = await log.getAttribute("data-expects");
    const field = (await log.getAttribute("data-field")) ?? "";
    const before = await log.locator("li").count();
    if (expects === "yesno") {
      await page.getByRole("button", { name: tr("hi", "common.yes"), exact: true }).click();
    } else {
      const n = used.get(field) ?? 0;
      const answers = script.filter((s) => s.field === field);
      const answer = answers[n]?.answer;
      if (!answer) throw new Error(`no scripted answer for ${field}`);
      used.set(field, n + 1);
      await page.getByPlaceholder(tr("hi", "common.typeHere")).fill(answer);
      await page.getByRole("button", { name: tr("hi", "common.send") }).click();
    }
    await expect(log.locator("li")).toHaveCount(before + 2);
  }
  await page.getByRole("link", { name: tr("hi", "chat.toDashboard") }).click();
  await expect(page.getByTestId("verdict")).toHaveText(tr("hi", "verdict.READY_WITH_SMALLER_LOAN"));
  // the form now shows what the chat collected (one shared profile)
  await page.getByRole("link", { name: tr("hi", "dash.editBusiness") }).click();
  await expect(page.locator("#f-name")).toHaveValue("Meena");
  await expect(page.locator("#f-age")).toHaveValue("34");
});

/** Answer Meena's script in the chat until it asks `stopAt` (or until `turns` answers were given). */
async function answerUntil(page: import("@playwright/test").Page, lang: "hi" | "en", stopAt: string | null, turns = 200) {
  const log = page.getByTestId("chat-log");
  const script = personaScript("meena");
  const used = new Map<string, number>();
  for (let i = 0; i < turns; i++) {
    const expects = await log.getAttribute("data-expects");
    const field = (await log.getAttribute("data-field")) ?? "";
    if (field === stopAt && expects !== "yesno") return;
    const before = await log.locator("li").count();
    if (expects === "yesno") await page.getByRole("button", { name: tr(lang, "common.yes"), exact: true }).click();
    else {
      const n = used.get(field) ?? 0;
      const answer = script.filter((s) => s.field === field)[n]?.answer;
      if (!answer) throw new Error(`no scripted answer for ${field}`);
      used.set(field, n + 1);
      await page.getByPlaceholder(tr(lang, "common.typeHere")).fill(answer);
      await page.getByRole("button", { name: tr(lang, "common.send") }).click();
    }
    await expect(log.locator("li")).toHaveCount(before + 2);
  }
}

test("en: 'no' to other equipment ends the list: no ₹0 item, no read-back, the chat moves on", async ({ page }) => {
  await signUp(page, "en");
  await page.goto("/register?mode=chat");
  const log = page.getByTestId("chat-log");
  await expect(log).toBeVisible();
  await answerUntil(page, "en", "capex_extra");
  await page.getByPlaceholder(tr("en", "common.typeHere")).fill("no");
  await page.getByRole("button", { name: tr("en", "common.send") }).click();
  await expect(log).not.toHaveAttribute("data-field", "capex_extra");
  await expect(log).toHaveAttribute("data-expects", "answer");
  await expect(log).not.toContainText("₹0");
  await expect(log.locator("li").last()).toContainText("equipment list is complete");
});

test("en: typing in the chat never scrolls the page; the input stays in view and keeps focus", async ({ page }) => {
  await signUp(page, "en");
  await page.goto("/register?mode=chat");
  const log = page.getByTestId("chat-log");
  await expect(log).toBeVisible();
  await answerUntil(page, "en", null, 10); // enough messages for the chat log to scroll
  const input = page.getByPlaceholder(tr("en", "common.typeHere"));
  await input.click();
  const before = await page.evaluate(() => window.scrollY);
  const long = "My business will make blouses, suits and school uniforms for the girls of our village and the next two villages, ".repeat(3);
  await page.keyboard.type(long);
  await expect(input).toHaveValue(long);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThanOrEqual(1);
  await expect(input).toBeFocused();
  await expect(input).toBeInViewport();
  // sending: the input clears, keeps focus and stays visible; only the chat log scrolls to the newest message
  const count = await log.locator("li").count();
  await page.keyboard.press("Enter");
  await expect(log.locator("li")).toHaveCount(count + 2);
  await expect(input).toHaveValue("");
  await expect(input).toBeFocused();
  await expect(input).toBeInViewport();
  const atBottom = await page.getByTestId("chat-scroll").evaluate((el) => Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) <= 2);
  expect(atBottom).toBe(true);
  await expect(log.locator("li").last()).toBeInViewport();
});
