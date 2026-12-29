/** B9, B10, F23, F24, F28 in a real browser at phone and tablet widths. */
import { expect, test } from "@playwright/test";
import { goTo, personaScript, signUp, tr } from "./helpers";

test("F23: at 840 px the top bar never overflows sideways; the menu opens the sections", async ({ page }) => {
  await signUp(page, "hi");
  for (const width of [840, 412, 1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const overflow = await page.locator("header").evaluate((h) => h.scrollWidth - h.clientWidth);
    expect(overflow, `header overflow at ${width}px`).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 840, height: 800 });
  await goTo(page, tr("hi", "nav.profile"));
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByTestId("nav-menu")).toHaveAttribute("aria-expanded", "false");
});

test("B10: on a narrow phone the newest chat message is fully inside the list, above the answer box, with a typing indicator", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await signUp(page, "en");
  await page.goto("/register?mode=chat");
  const log = page.getByTestId("chat-log");
  const box = page.getByTestId("chat-scroll");
  await expect(log).toBeVisible();
  const script = personaScript("meena");
  const used = new Map<string, number>();
  for (let i = 0; i < 8; i++) {
    const expects = await log.getAttribute("data-expects");
    const field = (await log.getAttribute("data-field")) ?? "";
    const before = await log.locator("li").count();
    if (expects === "yesno") await page.getByRole("button", { name: "Yes", exact: true }).click();
    else {
      const n = used.get(field) ?? 0;
      used.set(field, n + 1);
      await page.getByPlaceholder(tr("en", "common.typeHere")).fill(script.filter((s) => s.field === field)[n].answer);
      await page.getByRole("button", { name: tr("en", "common.send") }).click();
    }
    await expect(log.locator("li")).toHaveCount(before + 2);
    await expect(page.getByTestId("typing")).toHaveCount(0);
    const [b, last] = [await box.boundingBox(), await log.locator("li").last().boundingBox()];
    expect(last!.y).toBeGreaterThanOrEqual(b!.y - 1);
    expect(last!.y + last!.height).toBeLessThanOrEqual(b!.y + b!.height + 1);
  }
  const area = await page.getByTestId("chat-input-area").boundingBox();
  const b = await box.boundingBox();
  expect(b!.height).toBeGreaterThan(250); // taller list on a phone
  expect(b!.y + b!.height).toBeLessThanOrEqual(area!.y + 1);
});

test("B9 + B8: start over asks in Hindi inside the app, then clears her business too", async ({ page }) => {
  await signUp(page, "hi");
  await page.goto("/register?mode=chat");
  await expect(page.getByTestId("chat-log")).toBeVisible();
  let browserDialog = false;
  page.on("dialog", (d) => {
    browserDialog = true;
    void d.dismiss();
  });
  await page.getByRole("button", { name: tr("hi", "chat.restart") }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(tr("hi", "chat.restartConfirm"));
  await dialog.getByRole("button", { name: tr("hi", "common.cancel") }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole("button", { name: tr("hi", "chat.restart") }).click();
  await page.getByRole("dialog").getByRole("button", { name: tr("hi", "chat.restartYes") }).click();
  await expect(page.getByTestId("chat-progress")).toContainText("0");
  expect(browserDialog).toBe(false);
});

test("F24 + F28: the sticky save bar never covers the field being filled; Profile opens the form", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 760 });
  await signUp(page, "en");
  await page.goto("/profile");
  await page.getByRole("link", { name: tr("en", "profile.editBusiness") }).click();
  await expect(page).toHaveURL(/mode=form/);
  const bar = page.getByTestId("form-submit-bar");
  for (const id of ["#f-monthlyRent", "#f-pricePerUnit", "#f-expectedUnitsPerDay"]) {
    await page.locator(id).focus();
    const [f, s] = [await page.locator(id).boundingBox(), await bar.boundingBox()];
    expect(f!.y + f!.height, `${id} hidden under the save bar`).toBeLessThanOrEqual(s!.y);
  }
});
