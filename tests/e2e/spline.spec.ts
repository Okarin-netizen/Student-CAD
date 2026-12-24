// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 曲線(2026-12-24 追加)。2D製図と 3D の絵で、点をタップしてつなぐ・指でなぞる・閉じた形にする を確かめる。

import { expect, test, type Page } from "@playwright/test";

async function openDraft(page: Page) {
  await page.goto("/");
  await page.getByTestId("top-draft").click();
  await page.getByTestId("draft-scale-1-1").click();
  await page.getByTestId("draft-paper-ok").click();
  const canvas = page.getByTestId("draft-canvas");
  const box = (await canvas.boundingBox())!;
  return { canvas, box };
}

/** マウスで なぞる(押したまま 動かして はなす) */
async function trace(page: Page, pts: [number, number][]) {
  await page.mouse.move(pts[0][0], pts[0][1]);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) await page.mouse.move(x, y, { steps: 4 });
  await page.mouse.up();
}

test("2D製図: 点をタップして曲線をかき、ダブルクリックで終わる。始めの点で閉じる", async ({ page }) => {
  const { canvas, box } = await openDraft(page);
  await page.getByTestId("draft-tool-spline").click();
  const at = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y);

  await at(200, 300);
  await at(300, 200);
  await at(400, 300);
  await expect(canvas.locator('path[data-type="spline"].preview')).toHaveCount(1);
  await page.mouse.dblclick(box.x + 500, box.y + 220);
  await expect(canvas).toHaveAttribute("data-shapes", "1");
  await expect(canvas.locator('path[data-type="spline"]:not(.preview)')).toHaveCount(1);
  await expect(page.getByTestId("draft-line-end")).toHaveCount(0);

  // 閉じた曲線: 始めの点をもう一度タップ
  await at(600, 450);
  await at(700, 400);
  await at(720, 520);
  await at(603, 452);
  await expect(canvas).toHaveAttribute("data-shapes", "2");
  const d = await canvas.locator('path[data-type="spline"]').nth(1).getAttribute("d");
  expect(d).toMatch(/Z$/);

  // 閉じた曲線の中を「斜線でぬる」
  await page.getByTestId("draft-group-finish").click();
  await page.getByTestId("draft-tool-hatch").click();
  await at(665, 460);
  await expect(canvas).toHaveAttribute("data-shapes", "3");
  await page.screenshot({ path: "test-results/spline-draft.png" });
});

test("2D製図: 指(マウス)でなぞると、なめらかな曲線になる", async ({ page }) => {
  const { canvas, box } = await openDraft(page);
  await page.getByTestId("draft-tool-spline").click();
  const pts: [number, number][] = Array.from({ length: 30 }, (_, i) => [box.x + 200 + i * 15, box.y + 300 + 80 * Math.sin(i / 4)]);
  await trace(page, pts);
  await expect(canvas).toHaveAttribute("data-shapes", "1");
  const d = (await canvas.locator('path[data-type="spline"]').getAttribute("d"))!;
  // なぞった 30 点より ずっと少ない区間にへらしてある
  const spans = (d.match(/C/g) ?? []).length;
  expect(spans).toBeGreaterThan(2);
  expect(spans).toBeLessThan(15);
});

test("3D の絵: 閉じた曲線をかくと、押し出せる面になる", async ({ page }) => {
  await page.goto("/?cad");
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-top").click();
  await page.getByTestId("tool-spline").click();
  const box = (await page.getByTestId("sketch-canvas").boundingBox())!;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;

  await page.mouse.click(cx - 120, cy);
  await page.mouse.click(cx, cy - 90);
  await page.mouse.click(cx + 130, cy + 10);
  await page.mouse.click(cx, cy + 80);
  await expect(page.getByTestId("sketch-pending-stop")).toHaveText("曲線をここで終わる");
  await page.mouse.click(cx - 118, cy + 2); // 始めの点 → 閉じる
  await expect(page.getByTestId("sketch-pending-stop")).toHaveCount(0);
  await expect(page.locator("[data-testid='sketch-canvas'] path[data-type='spline']")).toHaveCount(1);
  await expect(page.locator("[data-testid='sketch-canvas'] .sk-region")).toHaveCount(1);
  await expect(page.getByTestId("sketch-issues")).toHaveCount(0);
  await page.screenshot({ path: "test-results/spline-sketch.png" });
});
