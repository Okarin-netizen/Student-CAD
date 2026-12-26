// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の「図をかえる」(2026-12-25 追加)。
// 第三角法でかいた L字の立体を読んで、等角図・キャビネット図にかき直す。かき直した等角図を、さらに第三角法にもどす。

import { expect, test, type Page } from "@playwright/test";

type V = [number, number];
let n = 0;
const line = (a: V, b: V, kind = "thick") => ({ id: `e${n++}`, type: "line", kind, a, b });
const poly = (pts: V[], o: V) => pts.map((p, i) => line([p[0] + o[0], p[1] + o[1]], [pts[(i + 1) % pts.length][0] + o[0], pts[(i + 1) % pts.length][1] + o[1]]));

/** L字の立体(はば60・奥行き30・高さ45)の第三角法 */
const lBlock = {
  format: "student-cad-draft",
  version: 1,
  name: "L字のブロック",
  orientation: "landscape",
  scale: { paper: 1, real: 1 },
  titleBlock: true,
  shapes: [
    ...poly([[0, 0], [60, 0], [60, 15], [22, 15], [22, 45], [0, 45]], [30, 40]),
    ...poly([[0, 0], [60, 0], [60, 30], [0, 30]], [30, 100]),
    line([52, 100], [52, 130]),
    ...poly([[0, 0], [30, 0], [30, 45], [0, 45]], [105, 40]),
    line([105, 55], [135, 55]),
  ],
};

async function openWith(page: Page, doc: object) {
  await page.goto("/");
  await page.getByTestId("top-draft").click();
  await page.getByTestId("draft-paper-ok").click();
  await page.getByTestId("draft-file-menu").click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("draft-file-open").click()]);
  await chooser.setFiles({ name: "L.draft.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)) });
  const canvas = page.getByTestId("draft-canvas");
  await expect(canvas).toHaveAttribute("data-shapes", String(lBlock.shapes.length));
  return canvas;
}

test("第三角法を等角図とキャビネット図にかき直し、等角図を第三角法にもどせる", async ({ page }) => {
  const canvas = await openWith(page, lBlock);
  await page.getByTestId("draft-file-menu").click();
  await page.getByTestId("draft-convert").click();
  const dialog = page.getByTestId("draft-convert-dialog");
  await expect(dialog).toBeVisible();
  // かいてある図の種類を 見当つけて えらんである
  await expect(page.getByTestId("draft-convert-from-thirdAngle")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("draft-convert-to-both").click();
  await page.getByTestId("draft-convert-ok").click();
  await expect(page.getByTestId("draft-convert-result")).toContainText("となり");
  await expect(page.getByTestId("draft-convert-differs")).toHaveCount(0);
  const after = Number(await canvas.getAttribute("data-shapes"));
  expect(after).toBeGreaterThan(lBlock.shapes.length + 15);
  await page.getByTestId("draft-convert-close").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId("draft-undo")).toBeEnabled();

  // もどすで もとにもどる
  await page.getByTestId("draft-undo").click();
  await expect(canvas).toHaveAttribute("data-shapes", String(lBlock.shapes.length));
});

test("等角図だけの図面を、第三角法におきかえられる", async ({ page }) => {
  const canvas = await openWith(page, lBlock);
  // まず等角図に おきかえる
  await page.getByTestId("draft-file-menu").click();
  await page.getByTestId("draft-convert").click();
  await page.getByTestId("draft-convert-to-isometric").click();
  await page.getByTestId("draft-convert-replace").click();
  await page.getByTestId("draft-convert-ok").click();
  await expect(page.getByTestId("draft-convert-result")).toContainText("もとの図を消して");
  await page.getByTestId("draft-convert-close").click();
  // 第三角法の線は消えて、等角図だけ(ななめの線がある)
  await expect(canvas.locator('[data-kind="hidden"]')).toHaveCount(0);

  // 等角図 → 第三角法
  await page.getByTestId("draft-file-menu").click();
  await page.getByTestId("draft-convert").click();
  await expect(page.getByTestId("draft-convert-from-isometric")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("draft-convert-to-thirdAngle").click();
  await page.getByTestId("draft-convert-ok").click();
  await expect(page.getByTestId("draft-convert-result")).toBeVisible();
  await expect(page.getByTestId("draft-convert-differs")).toHaveCount(0);
  await page.getByTestId("draft-convert-close").click();
});

test("ならびが合わない図は、直し方を出す", async ({ page }) => {
  await openWith(page, lBlock);
  // 右側面図と平面図を消すかわりに、1つの図だけを えらんで読む
  await page.getByTestId("draft-file-menu").click();
  await page.getByTestId("draft-convert").click();
  await page.getByTestId("draft-convert-from-cabinet").click();
  await page.getByTestId("draft-convert-ok").click();
  await expect(page.getByTestId("draft-convert-error")).toBeVisible();
  await page.getByTestId("draft-convert-cancel").click();
});

test("等角図・キャビネット図にも かくれ線をかける(2026-12-26)", async ({ page }) => {
  const canvas = await openWith(page, lBlock);
  await page.getByTestId("draft-file-menu").click();
  await page.getByTestId("draft-convert").click();
  await page.getByTestId("draft-convert-to-both").click();
  await page.getByTestId("draft-convert-replace").click();
  // はじめは かかない(学校の等角図・キャビネット図では ふつう かかない)
  await expect(page.getByTestId("draft-convert-hidden")).not.toBeChecked();
  await page.getByTestId("draft-convert-hidden").check();
  await page.getByTestId("draft-convert-ok").click();
  await page.getByTestId("draft-convert-close").click();
  // L字のうしろの辺が 破線になる
  await expect(canvas.locator('[data-kind="hidden"]').first()).toBeAttached();
});
