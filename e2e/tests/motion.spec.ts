import { test, expect, open, sidebar, bars, scrubber, settled, stepForward } from "./fixtures";
import type { Locator, Page } from "@playwright/test";

/** The start time (ms) an element's entrance is scheduled for. */
const delayOf = (l: Locator) => l.evaluate((e) => parseFloat(getComputedStyle(e).animationDelay) * 1000);
const animOf = (l: Locator) => l.evaluate((e) => getComputedStyle(e).animationName);

test.describe("first visit", () => {
  test("regions enter as one loose cascade: chrome, then the lesson, then the picture", async ({ page }) => {
    await page.goto("/algorithms/bubble-sort", { waitUntil: "commit" });
    await page.locator("[data-testid=bar-body]").first().waitFor({ state: "attached" });
    const order = {
      topbar: await delayOf(page.locator("header").first()),
      title: await delayOf(page.getByRole("heading", { level: 1 })),
      bezel: await delayOf(page.locator(".bezel").first()),
      rail: await delayOf(page.getByTestId("telemetry-rail")),
      transport: await delayOf(page.getByTestId("transport")),
      firstBar: await delayOf(page.getByTestId("bar-body").first()),
      lastBar: await delayOf(page.getByTestId("bar-body").last()),
    };
    expect(order.topbar).toBeLessThan(order.title);
    expect(order.title).toBeLessThan(order.bezel);
    expect(order.bezel).toBeLessThan(order.rail);
    expect(order.rail).toBeLessThan(order.transport);
    expect(order.transport).toBeLessThan(order.firstBar);
    expect(order.firstBar).toBeLessThan(order.lastBar); // bars rise left to right
    expect(order.lastBar).toBeLessThan(1600); // the whole sequence stays brisk
    await expect(page.getByTestId("crt-boot")).toBeAttached();
  });

  test("once settled, everything is fully shown and in place", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort"); // open() waits for one-shot animations to finish
    for (const l of [page.locator("header").first(), page.getByRole("heading", { level: 1 }), page.locator(".bezel").first(), page.getByTestId("telemetry-rail"), page.getByTestId("bar-body").first()]) {
      // strictly none: a held end-transform (fill-mode both) keeps a compositor layer and
      // re-antialiases the text — that regression showed up as screenshot diffs
      expect(await l.evaluate((e) => [getComputedStyle(e).opacity, getComputedStyle(e).transform])).toEqual(["1", "none"]);
    }
    await expect(page.getByTestId("crt-boot")).toBeHidden();
  });

  test("the server HTML already shows the requested lesson (no flash of Bubble Sort)", async ({ request }) => {
    const html = await (await request.get("/algorithms/dijkstra")).text();
    expect(html).toMatch(/<h1[^>]*>Dijkstra<\/h1>/);
    expect(html).not.toMatch(/<h1[^>]*>Bubble Sort<\/h1>/);
  });
});

test.describe("after the first visit", () => {
  const settle = (page: Page) => page.waitForFunction(() => document.getAnimations().every((a) =>
    a.playState !== "running" || a.effect?.getTiming().iterations === Infinity));

  test("switching lessons changes channel instead of replaying the intro", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort");
    await sidebar(page).getByRole("link", { name: "Insertion Sort" }).click();
    await expect(page).toHaveURL(/insertion-sort$/);
    await expect(page.getByTestId("crt-channel")).toContainText(/ch 01\.2 · Insertion Sort/i);
    await expect(page.getByTestId("crt-boot")).toHaveCount(0);
    expect(await page.locator("header").first().getAttribute("class")).not.toMatch(/\benter\b/);
    expect(await page.getByTestId("telemetry-rail").getAttribute("class")).not.toMatch(/enter-module/);
    await settle(page);
    await expect(page.getByTestId("crt-channel")).toBeHidden();
  });

  test("new input bursts static over the glass and the bars rise again", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort");
    await page.getByRole("button", { name: "Shuffle input" }).click();
    await expect(page.getByTestId("crt-static")).toBeAttached();
    await expect(page.getByTestId("crt-channel")).toHaveCount(0);
    expect(await animOf(page.getByTestId("bar-body").first())).toBe("bar-rise");
    await settle(page);
    await expect(bars(page)).toHaveCount(7);
  });

  test("stepping through a lesson never replays an entrance", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort");
    for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
    const running = await page.evaluate(() => document.getAnimations()
      .filter((a) => a.playState === "running" && a.effect?.getTiming().iterations !== Infinity)
      .map((a) => (a as CSSAnimation).animationName));
    expect(running.filter((n) => /enter|bar-rise|node-pop|crt-on|boot|channel|static/.test(n))).toEqual([]);
  });
});

// ---------------------------------------------------------------- phosphor persistence

test.describe("afterglow", () => {
  const ghosts = (page: Page) => page.getByTestId("bar-ghost");
  const opacity = (l: Locator) => l.evaluate((e) => Number(getComputedStyle(e).opacity));

  test("a swap leaves both old bars where they stood, and they die away", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort"); // 5 3 8 4 2 7 1
    await stepForward(page, 1); // compare (0,1)
    await expect(ghosts(page)).toHaveCount(0); // nothing moved
    await stepForward(page, 1); // swap (0,1): 5 and 3 trade places
    await expect(ghosts(page)).toHaveCount(2);
    expect(await ghosts(page).evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.slot, (e as HTMLElement).dataset.value]))).toEqual([["0", "5"], ["1", "3"]]);
    // each ghost keeps the height the bar had, in the column it left
    await settled(page);
    const box = (l: Locator) => l.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.left), Math.round(r.height)]));
    // the live bars slide on a spring (not a CSS animation), so wait until they sit in their columns:
    // same columns as the ghosts, with the heights the other way round
    await expect.poll(async () => {
      const [live, old] = [await box(page.getByTestId("bar-body")), await box(ghosts(page))];
      return [old[0][0] === live[0][0], old[1][0] === live[1][0], old[0][1] === live[1][1], old[1][1] === live[0][1]];
    }).toEqual([true, true, true, true]);
    expect(await opacity(ghosts(page).first())).toBe(0);
    // a ghost is decoration: hidden from assistive tech, and it never takes a click
    expect(await ghosts(page).first().evaluate((e) => [e.closest("[aria-hidden=true]") !== null, getComputedStyle(e).pointerEvents])).toEqual([true, "none"]);
  });

  test("stepping back over the swap leaves the mirror image", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort");
    await stepForward(page, 2);
    await page.keyboard.press("ArrowLeft");
    await expect(scrubber(page)).toHaveValue("1");
    expect(await ghosts(page).evaluateAll((els) => els.map((e) => [(e as HTMLElement).dataset.slot, (e as HTMLElement).dataset.value]))).toEqual([["0", "3"], ["1", "5"]]);
  });

  test("a scrub that jumps several steps leaves no trace", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort");
    await scrubber(page).fill("9"); // lands on a swap frame, but the beam was never on the frames between
    await expect(bars(page).first()).toHaveAttribute("data-value", "3");
    await expect(ghosts(page)).toHaveCount(0);
    await stepForward(page, 2); // adjacent again: 10 compare, 11 swap
    await expect(ghosts(page)).toHaveCount(2);
  });

  test("new input wipes the glass: nothing persists across a retune", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort");
    await stepForward(page, 2);
    await expect(ghosts(page)).toHaveCount(2);
    await page.getByRole("button", { name: "Shuffle input" }).click();
    await expect(ghosts(page)).toHaveCount(0);
    await settled(page);
    await stepForward(page, 1);
    await expect(ghosts(page)).toHaveCount(0);
  });

  test("a bar the beam has left cools slowly; one it lands on lights at once", async ({ page }) => {
    await open(page, "/algorithms/quick-sort"); // compares walk along against the pivot
    await stepForward(page, 1); // compare (0,6)
    await settled(page);
    const halo = (i: number) => page.getByTestId("bar-halo").nth(i);
    expect(await opacity(halo(0))).toBe(1);
    expect(await opacity(halo(1))).toBe(0);
    const ms = (l: Locator) => l.evaluate((e) => parseFloat(getComputedStyle(e).transitionDuration) * 1000);
    await page.keyboard.press("ArrowRight"); // compare (1,6): bar 0 goes dark, bar 1 lights
    await expect(halo(0)).toHaveAttribute("data-lit", "false");
    await expect(halo(1)).toHaveAttribute("data-lit", "true");
    expect(await ms(halo(0))).toBeGreaterThanOrEqual(600); // the decay
    expect(await ms(halo(1))).toBeLessThanOrEqual(200); // the strike
    await settled(page);
    expect(await opacity(halo(0))).toBe(0);
    expect(await opacity(halo(1))).toBe(1);
  });

  test("graphs: the edge just examined keeps a trace, and a node cools from the colour it glowed in", async ({ page }) => {
    await open(page, "/algorithms/dijkstra");
    let seenEdge = false, seenCooling = false;
    const max = Number(await scrubber(page).getAttribute("max"));
    for (let i = 0; i < max && !(seenEdge && seenCooling); i++) {
      const before = await page.getByTestId("node-halo").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.lit));
      await page.keyboard.press("ArrowRight");
      await expect(scrubber(page)).toHaveValue(String(i + 1));
      if (await page.getByTestId("edge-ghost").count()) seenEdge = true;
      const after = await page.getByTestId("node-halo").evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.lit));
      if (before.length === after.length && before.some((b, k) => b === "true" && after[k] === "false")) seenCooling = true;
    }
    expect(seenEdge).toBe(true);
    expect(seenCooling).toBe(true);
    await settled(page);
    for (const o of await page.getByTestId("edge-ghost").evaluateAll((els) => els.map((e) => getComputedStyle(e).opacity))) expect(o).toBe("0");
  });

  test("a trace never replays an entrance, and a settled frame carries none", async ({ page }) => {
    await open(page, "/algorithms/bubble-sort");
    await stepForward(page, 2);
    const running = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").map((a) => (a as CSSAnimation).animationName).filter(Boolean));
    expect(running.every((n) => n === "afterglow" || n === "led-pulse")).toBe(true);
    await settled(page);
    const visible = await page.evaluate(() => [...document.querySelectorAll(".ghost")].filter((e) => getComputedStyle(e).opacity !== "0").length);
    expect(visible).toBe(0);
  });

  test("reduced motion: no ghosts, and the glow switches without lingering", async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: "reduce" });
    const page = await ctx.newPage();
    await page.goto("/algorithms/bubble-sort");
    await expect(scrubber(page)).toBeVisible();
    await page.waitForFunction(() => Object.keys(document.querySelector('input[aria-label="Execution step scrubber"]') as object).some((k) => k.startsWith("__react")));
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(scrubber(page)).toHaveValue("2");
    await expect(ghosts(page)).toHaveCount(2); // in the DOM, but not drawn
    expect(await ghosts(page).evaluateAll((els) => els.map((e) => getComputedStyle(e).display))).toEqual(["none", "none"]);
    expect(await page.getByTestId("bar-halo").first().evaluate((e) => parseFloat(getComputedStyle(e).transitionDuration))).toBeLessThan(0.001);
    await ctx.close();
  });
});

test("phone: opening the course drawer does not replay the entrance on its rows @responsive", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "the course is a drawer only on phones");
  await open(page, "/algorithms/bubble-sort");
  await page.getByRole("button", { name: "Course" }).click();
  const row = sidebar(page).getByRole("button", { name: /Searching/ });
  await expect(row).toBeVisible();
  expect(await row.evaluate((e) => [getComputedStyle(e.parentElement!).animationName, getComputedStyle(e.parentElement!).opacity])).toEqual(["none", "1"]);
});
