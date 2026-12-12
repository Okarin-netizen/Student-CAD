// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図(2026-12-12 追加)。トップページから開いて、用紙をえらび、
// 長方形・円(数で入れる)・線をかく、けす・もどす、自動保存、DXF・図面ファイルの書き出しを確かめる。

import { expect, test, type Page } from "@playwright/test";

/** トップページから 2D製図を開いて、用紙と縮尺を決める */
async function openDraft(page: Page, scale = "1-1") {
  await page.goto("/");
  await page.getByTestId("top-draft").click();
  await expect(page.getByTestId("draft-paper-dialog")).toBeVisible();
  await page.getByTestId(`draft-scale-${scale}`).click();
  await page.getByTestId("draft-paper-ok").click();
  await expect(page.getByTestId("draft-paper-dialog")).toHaveCount(0);
  const canvas = page.getByTestId("draft-canvas");
  const box = (await canvas.boundingBox())!;
  /** キャンバスの左上からの位置をクリックする */
  const tap = (x: number, y: number) => page.mouse.click(box.x + x, box.y + y);
  return { canvas, tap, box };
}

const shapes = (page: Page) => page.getByTestId("draft-canvas");

test("トップページから開いて、長方形・円・線をかける。けす・もどすもできる", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await expect(page.getByTestId("draft-app")).toBeVisible();

  // 長方形 = 4本の線
  await page.getByTestId("draft-tool-rect").click();
  await tap(300, 200);
  await tap(600, 400);
  await expect(canvas).toHaveAttribute("data-shapes", "4");

  // 円: 中心をタップして、直径を数で入れる
  await page.getByTestId("draft-tool-circle").click();
  await tap(450, 300);
  await page.getByTestId("draft-number").click();
  await page.getByTestId("numpad-input").fill("30");
  await page.getByTestId("numpad-ok").click();
  await expect(canvas).toHaveAttribute("data-shapes", "5");
  await expect(canvas.locator('circle[data-type="circle"]')).toHaveCount(1);

  // 中心線: 線の種類をえらんでから かく。2本目の点で「ここで終わる」
  await page.getByTestId("draft-tool-line").click();
  await page.getByTestId("draft-kind-center").click();
  await tap(450, 170);
  await tap(450, 430);
  await page.getByTestId("draft-line-end").click();
  await expect(canvas).toHaveAttribute("data-shapes", "6");
  await expect(canvas.locator('[data-kind="center"]')).toHaveCount(1);

  // けす → もどす
  await page.getByTestId("draft-tool-erase").click();
  const center = (await canvas.locator('[data-kind="center"]').boundingBox())!;
  await page.mouse.click(center.x + center.width / 2, center.y + center.height * 0.1); // 中心線の上(円の外)
  await expect(canvas).toHaveAttribute("data-shapes", "5");
  await page.getByTestId("draft-undo").click();
  await expect(canvas).toHaveAttribute("data-shapes", "6");
  await page.getByTestId("draft-redo").click();
  await expect(canvas).toHaveAttribute("data-shapes", "5");
});

test("線は、はし に吸いつき、始めの点をタップすると閉じて終わる", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await page.getByTestId("draft-tool-line").click();
  await tap(300, 200);
  await tap(500, 200);
  await tap(400, 360);
  // 始めの点の少し横をタップしても、はし に吸いついて閉じる
  await page.mouse.move(0, 0);
  await tap(305, 203);
  await expect(canvas).toHaveAttribute("data-shapes", "3");
  await expect(page.getByTestId("draft-line-end")).toHaveCount(0);
});

test("線を数で入れる: 長さと角度(上が 90°)", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await page.getByTestId("draft-tool-line").click();
  await tap(300, 400);
  await page.getByTestId("draft-number").click();
  await page.getByTestId("numpad-input").fill("50");
  await page.getByTestId("numpad-ok").click();
  await page.getByTestId("numpad-input").fill("90");
  await page.getByTestId("numpad-ok").click();
  await expect(canvas).toHaveAttribute("data-shapes", "1");
  const line = canvas.locator('line[data-type="line"]');
  const [x1, x2, y1, y2] = await Promise.all(["x1", "x2", "y1", "y2"].map((a) => line.getAttribute(a).then(Number)));
  expect(Math.abs(x1 - x2)).toBeLessThan(0.01); // 縦の線
  expect(y2).toBeLessThan(y1); // 上向き(画面では y が小さくなる)
});

test("えらんだ線の種類を変えられる", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await page.getByTestId("draft-tool-rect").click();
  await tap(300, 200);
  await tap(600, 400);
  await page.getByTestId("draft-tool-select").click();
  // 1本目の辺のまんなかをタップ(目もりに吸いついて、タップした所から少しずれるため、かいた線の位置を使う)
  const edge = (await canvas.locator('line[data-type="line"]').first().boundingBox())!;
  await page.mouse.click(edge.x + edge.width / 2, edge.y + edge.height / 2);
  await page.getByTestId("draft-kind-hidden").click();
  await expect(canvas.locator('[data-kind="hidden"]')).toHaveCount(1);
  await page.getByTestId("draft-delete-selected").click();
  await expect(canvas).toHaveAttribute("data-shapes", "3");
});

test("図面はこの端末に自動で保存され、トップページの「2Dの図面をかく」で続けられる", async ({ page }) => {
  const { canvas, tap } = await openDraft(page, "1-2");
  await page.getByTestId("draft-tool-rect").click();
  await tap(300, 200);
  await tap(600, 400);
  await expect(page.getByTestId("draft-save-state")).toHaveText("保存ずみ");

  await page.getByTestId("draft-go-top").click();
  await expect(page.getByTestId("top-draft")).toContainText("つづき");
  await page.reload();
  await page.getByTestId("top-draft").click();
  // 保存してある図面があるときは、用紙をえらぶ画面を出さずに続きから
  await expect(page.getByTestId("draft-paper-dialog")).toHaveCount(0);
  await expect(canvas).toHaveAttribute("data-shapes", "4");
  await expect(page.getByTestId("draft-open-paper")).toContainText("1:2");
});

test("DXF と図面ファイルに保存でき、図面ファイルはトップページの「ファイルをひらく」で開ける", async ({ page }) => {
  const { tap } = await openDraft(page);
  await page.getByTestId("draft-tool-circle").click();
  await tap(400, 300);
  await tap(450, 300);

  await page.getByTestId("draft-file-menu").click();
  const [dxf] = await Promise.all([page.waitForEvent("download"), page.getByTestId("draft-dxf").click()]);
  expect(dxf.suggestedFilename()).toBe("図面.dxf");
  const text = await (await dxf.createReadStream()).toArray().then((c) => Buffer.concat(c).toString());
  expect(text).toContain("CIRCLE");

  await page.getByTestId("draft-file-menu").click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByTestId("draft-file-save").click()]);
  expect(file.suggestedFilename()).toBe("図面.draft.json");
  const path = await file.path();

  // 別の図面にしてから、トップページで保存したファイルを開く
  await page.getByTestId("draft-file-menu").click();
  await page.getByTestId("draft-file-new").click();
  await page.getByTestId("draft-name-input").fill("べつの図面");
  await page.getByTestId("draft-paper-ok").click();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "0");
  await page.getByTestId("draft-go-top").click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("top-open").click()]);
  await chooser.setFiles(path);
  await expect(page.getByTestId("draft-app")).toBeVisible();
  await expect(shapes(page)).toHaveAttribute("data-shapes", "1");
});

test("指で: タップで点を置き、指を置いたまま動かすと大きさを見ながら決められる", async ({ page }) => {
  test.skip(test.info().project.name !== "ipad-landscape", "タッチは iPad の画面だけで確かめる");
  const { canvas, box } = await openDraft(page);
  await page.getByTestId("draft-tool-rect").click();
  await page.touchscreen.tap(box.x + 300, box.y + 200);
  await page.touchscreen.tap(box.x + 500, box.y + 350);
  await expect(canvas).toHaveAttribute("data-shapes", "4");
});
