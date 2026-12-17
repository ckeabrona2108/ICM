const assert = require("node:assert/strict");
const { createRequire } = require("node:module");
const { chromium, devices, expect } = createRequire(
  process.cwd() + "/package.json",
)("@playwright/test");
const baseURL = "http://localhost:3343";
if (
  !process.env.PARTNER_QA_EMAIL?.endsWith("@example.test") ||
  !process.env.PARTNER_QA_PASSWORD ||
  !process.env.PARTNER_QA_OUTPUT
)
  throw new Error(
    "Provide disposable partner credentials and screenshot directory",
  );
const shots = process.env.PARTNER_QA_OUTPUT;
async function session(browser, label, options) {
  const page = await browser.newPage({ baseURL, ...options });
  const email = process.env.PARTNER_QA_EMAIL;
  const csrf = await page.request.get("/api/auth/csrf", { timeout: 110000 });
  const { csrfToken } = await csrf.json();
  await page.request.post("/api/auth/callback/credentials", {
    form: {
      csrfToken,
      email,
      password: process.env.PARTNER_QA_PASSWORD,
      callbackUrl: baseURL,
      json: "true",
    },
  });
  const data = await (await page.request.get("/api/auth/session")).json();
  assert.equal(data.user?.email, email);
  return page;
}
const fs = require("fs");
const dir = shots;
fs.mkdirSync(dir, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  try {
    const page = await session(browser, "demo", {
      viewport: { width: 1440, height: 900 },
    });
    page.on("pageerror", (e) => console.log(e.message.slice(0, 250)));
    page.on("response", async (r) => {
      if (r.status() >= 400)
        console.log(
          r.status(),
          r.url().slice(0, 120),
          (await r.text().catch(() => "")).slice(0, 150),
        );
    });
    await page.goto("/dashboard/partner?setup=1", { timeout: 100000 });
    const d = page.locator("dialog[open]").last();
    await d.waitFor({ timeout: 30000 });
    const click = async (name) =>
      d
        .getByRole("button", { name, exact: true })
        .first()
        .click({ timeout: 5000 });
    const shot = async (n) => {
      console.log(n, await d.locator("h1").first().innerText());
      for (const [kind, width, height] of [
        ["desktop", 1440, 900],
        ["mobile", 390, 844],
      ]) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(510);
        await page.screenshot({ path: dir + "/" + kind + "-" + n + ".png" });
        if (
          await d.evaluate((x) =>
            [x, ...x.querySelectorAll("section,footer,header")].some(
              (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 3,
            ),
          )
        )
          throw new Error("Horizontal overflow " + kind + " " + n);
      }
      await page.setViewportSize({ width: 1440, height: 900 });
    };
    await shot("00");
    await click("Узнать больше");
    for (let i = 1; i <= 6; i++) {
      await shot("intro" + i);
      await click(
        i === 6
          ? (await d.innerText()).includes("Продолжить настройку")
            ? "Продолжить настройку"
            : "Создать своё пространство"
          : "Дальше",
      );
    }
    for (let i = 1; i <= 15; i++) {
      const h = await d.locator("h1").first().innerText();
      if (h.includes("занимаешься"))
        for (const name of [
          "Студия звукозаписи",
          "Битмейкер",
          "Музыкальный лейбл",
        ]) {
          const b = d
            .getByRole("button", { name: new RegExp("^" + name) })
            .first();
          if ((await b.getAttribute("aria-pressed")) !== "true")
            await b.click();
        }
      if (h.includes("бренде"))
        await d.locator("input").first().fill("North Sound");
      if (h.includes("заказать")) {
        const b = d.getByRole("checkbox").first();
        if ((await b.getAttribute("aria-checked")) === "false") await b.click();
        await d.locator("[inputmode=decimal]").first().fill("1800");
      }
      await shot(String(i).padStart(2, "0"));
      if (h.includes("каким стало")) {
        await click("Готово. Создать моё пространство");
        await page.waitForTimeout(2800);
        console.log((await d.innerText()).slice(-350));
        await expect(
          d.getByRole("button", { name: "Перейти в мой кабинет" }),
        ).toBeVisible();
        await shot("finish");
        break;
      }
      await d.locator("footer button").last().click({ timeout: 5000 });
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
