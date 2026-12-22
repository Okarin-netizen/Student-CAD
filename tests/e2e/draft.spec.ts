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

// ---- 2D-2 なおす(2026-12-12) ----

/** かいた線の n 本目の、t の位置(0=はし a、1=はし b)の画面の点 */
async function onLine(page: Page, n: number, t: number) {
  const l = page.getByTestId("draft-canvas").locator('line[data-type="line"]').nth(n);
  const [x1, y1, x2, y2] = await Promise.all(["x1", "y1", "x2", "y2"].map((a) => l.getAttribute(a).then(Number)));
  const box = (await page.getByTestId("draft-canvas").boundingBox())!;
  return { x: box.x + x1 + (x2 - x1) * t, y: box.y + y1 + (y2 - y1) * t };
}
const clickAt = (page: Page, p: { x: number; y: number }) => page.mouse.click(p.x, p.y);

/** 1本の線をかく(2点目で「ここで終わる」) */
async function line(page: Page, tap: (x: number, y: number) => Promise<void>, a: [number, number], b: [number, number]) {
  await page.getByTestId("draft-group-draw").click();
  await page.getByTestId("draft-tool-line").click();
  await tap(...a);
  await tap(...b);
  await page.getByTestId("draft-line-end").click();
}

test("なおす: 角をつなぐ・角を丸める・平行にうつす", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await line(page, tap, [300, 400], [500, 400]);
  await line(page, tap, [560, 380], [560, 200]);
  await page.getByTestId("draft-group-modify").click();

  // 角をつなぐ: 2本とも のびて、角で1点になる
  await page.getByTestId("draft-tool-corner").click();
  await clickAt(page, await onLine(page, 0, 0.3));
  await clickAt(page, await onLine(page, 1, 0.5));
  await expect(canvas).toHaveAttribute("data-shapes", "2");
  const end0 = await onLine(page, 0, 1);
  const start1 = await onLine(page, 1, 0);
  expect(Math.hypot(end0.x - start1.x, end0.y - start1.y)).toBeLessThan(0.5);

  // 角を丸める: 円弧が1つふえる
  await page.getByTestId("draft-tool-round").click();
  await clickAt(page, await onLine(page, 0, 0.3));
  await clickAt(page, await onLine(page, 1, 0.5));
  await page.getByTestId("numpad-input").fill("10");
  await page.getByTestId("numpad-ok").click();
  await expect(canvas).toHaveAttribute("data-shapes", "3");
  await expect(canvas.locator('[data-type="arc"]')).toHaveCount(1);

  // 平行にうつす: 下の線を 10mm 下へ
  await page.getByTestId("draft-tool-offset").click();
  const mid = await onLine(page, 0, 0.5);
  await clickAt(page, mid);
  await page.getByTestId("numpad-input").fill("10");
  await page.getByTestId("numpad-ok").click();
  await page.mouse.click(mid.x, mid.y + 40);
  await expect(canvas).toHaveAttribute("data-shapes", "4");
});

test("なおす: のばす・とちゅうをけす・等分", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await line(page, tap, [300, 300], [420, 300]); // 横の線(短い)
  await line(page, tap, [500, 200], [500, 400]); // 縦の線(かべ)
  await page.getByTestId("draft-group-modify").click();

  // のばす: 横の線の右はしを、縦の線まで
  await page.getByTestId("draft-tool-trim").click();
  await clickAt(page, await onLine(page, 0, 0.9));
  await clickAt(page, await onLine(page, 1, 0.3));
  const end = await onLine(page, 0, 1);
  const wall = await onLine(page, 1, 0);
  expect(Math.abs(end.x - wall.x)).toBeLessThan(0.5);

  // とちゅうをけす: 縦の線の、横の線より上をけす → 縦の線は下だけ残る
  await page.getByTestId("draft-tool-cut").click();
  await clickAt(page, await onLine(page, 1, 0.1));
  await expect(canvas).toHaveAttribute("data-shapes", "2");

  // 等分: 横の線を 4 つに
  await page.getByTestId("draft-tool-divide").click();
  await clickAt(page, await onLine(page, 0, 0.5));
  await page.getByTestId("numpad-input").fill("4");
  await page.getByTestId("numpad-ok").click();
  await expect(canvas).toHaveAttribute("data-shapes", "5");
});

test("えらんで: かこんでえらぶ・コピー・対称にうつす・うごかす", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await page.getByTestId("draft-tool-rect").click();
  await tap(300, 200);
  await tap(400, 300);
  await line(page, tap, [500, 150], [500, 450]); // 鏡にする線

  // 長方形を かこんでえらぶ
  await page.getByTestId("draft-tool-select").click();
  await page.getByTestId("draft-box-select").click();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + 260, box.y + 160);
  await page.mouse.down();
  await page.mouse.move(box.x + 350, box.y + 250, { steps: 4 });
  await page.mouse.move(box.x + 440, box.y + 340, { steps: 4 });
  await page.mouse.up();
  await expect(canvas.locator(".dr-shape.selected")).toHaveCount(4);

  // コピー: もとの点 → 先の点
  await page.getByTestId("draft-xform-copy").click();
  await tap(300, 200);
  await tap(300, 500);
  await expect(canvas).toHaveAttribute("data-shapes", "9");

  // 対称にうつす: 鏡の線をタップすると、えらんだもの(コピーした長方形)の写しができる
  await page.getByTestId("draft-xform-mirror").click();
  await clickAt(page, await onLine(page, 4, 0.2));
  await expect(canvas).toHaveAttribute("data-shapes", "13");

  // うごかす: 数はふえない
  await page.getByTestId("draft-xform-move").click();
  await tap(300, 200);
  await tap(320, 200);
  await expect(canvas).toHaveAttribute("data-shapes", "13");
});

// ---- 2D-3 しあげる(2026-12-12) ----

test("しあげる: 寸法・斜線・面積をはかる", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await page.getByTestId("draft-tool-rect").click();
  await tap(300, 250);
  await tap(600, 450);
  await page.getByTestId("draft-group-finish").click();

  // 寸法: 上の辺の両はし → 上に置く = 横の長さ
  await page.getByTestId("draft-tool-dimension").click();
  await clickAt(page, await onLine(page, 0, 0));
  await clickAt(page, await onLine(page, 0, 1));
  const top = await onLine(page, 0, 0.5);
  await page.mouse.click(top.x, top.y - 40);
  await expect(canvas.getByTestId("draft-dim")).toHaveCount(1);

  // 斜線: 長方形の中をタップ
  await page.getByTestId("draft-tool-hatch").click();
  await page.mouse.click(top.x, top.y + 60);
  await expect(canvas.getByTestId("draft-hatch")).toHaveCount(1);

  // 面積
  await page.getByTestId("draft-tool-measure").click();
  await page.getByTestId("draft-measure-area").click();
  await page.mouse.click(top.x, top.y + 60);
  await expect(page.getByTestId("draft-measure-result")).toContainText("面積");
});

test("3Dにする: 2D の長方形が 3D の絵になり、そのまま立体にできる", async ({ page }) => {
  const { tap } = await openDraft(page);
  await page.getByTestId("draft-tool-rect").click();
  await tap(300, 250);
  await tap(500, 400);
  await page.getByTestId("draft-file-menu").click();
  await page.getByTestId("draft-to3d").click();
  await expect(page.getByTestId("draft-app")).toHaveCount(0);
  await expect(page.locator(".sk-region")).toHaveCount(1);
  await page.getByTestId("sketch-done").click();
  await expect(page.getByTestId("op-ok")).toBeVisible();
  await page.getByTestId("op-ok").click();
  await expect(page.getByTestId("feature-tree").locator("li")).toHaveCount(2);
});

test("DXF をひらける(書き出した DXF を読みもどす)", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  await page.getByTestId("draft-tool-circle").click();
  await tap(400, 300);
  await tap(450, 300);
  await page.getByTestId("draft-file-menu").click();
  const [dxf] = await Promise.all([page.waitForEvent("download"), page.getByTestId("draft-dxf").click()]);
  const path = await dxf.path();
  await page.getByTestId("draft-file-menu").click();
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByTestId("draft-file-open").click()]);
  await chooser.setFiles({ name: "読みこみ.dxf", mimeType: "application/dxf", buffer: await import("node:fs").then((fs) => fs.readFileSync(path)) });
  await page.getByTestId("draft-open-ok").click();
  await expect(canvas).toHaveAttribute("data-shapes", "1");
  await expect(page.getByTestId("draft-app").locator(".doc-name")).toHaveValue("読みこみ");
});

test("かき始めの点を「もどす」「やめる」Esc で取り消せる(2026-12-12 不具合報告)", async ({ page }) => {
  const { canvas, tap } = await openDraft(page);
  const pendingDots = canvas.locator("circle.sk-pending");
  // まだ何もかいていなくても、始めの点を置くと「もどす」が押せる
  await page.getByTestId("draft-tool-line").click();
  await tap(300, 200);
  await expect(pendingDots).toHaveCount(1);
  await expect(page.getByTestId("draft-undo")).toBeEnabled();
  await page.getByTestId("draft-undo").click();
  await expect(pendingDots).toHaveCount(0);
  await expect(canvas).toHaveAttribute("data-shapes", "0");
  await expect(page.getByTestId("draft-undo")).toBeDisabled();

  // 線でも「やめる」が出る。続けてかいた線は のこる
  await tap(300, 200);
  await tap(500, 200);
  await expect(canvas).toHaveAttribute("data-shapes", "1");
  await page.getByTestId("draft-pending-cancel").click();
  await expect(pendingDots).toHaveCount(0);
  await expect(canvas).toHaveAttribute("data-shapes", "1");

  // 円弧は点を1つずつもどせる。Esc でも やめられる
  await page.getByTestId("draft-tool-arc").click();
  await tap(300, 300);
  await tap(400, 300);
  await expect(pendingDots).toHaveCount(2);
  await page.keyboard.press("Control+z");
  await expect(pendingDots).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(pendingDots).toHaveCount(0);
  // とちゅうの点がないときの「もどす」は、これまでどおり かいた線をもどす
  await page.getByTestId("draft-undo").click();
  await expect(canvas).toHaveAttribute("data-shapes", "0");
});

test("斜眼紙をえらぶと、ななめのマスが出て、線が等角図の向き(30°)と目の交点にそろう", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("top-draft").click();
  await page.getByTestId("draft-sheet-iso").click();
  await page.getByTestId("draft-paper-ok").click();
  const canvas = page.getByTestId("draft-canvas");
  await expect(canvas).toHaveAttribute("data-sheet", "iso");
  await expect(page.getByTestId("draft-open-paper")).toContainText("斜眼紙");
  const box = (await canvas.boundingBox())!;

  // 右上へ だいたい 30° に引く(少しずれていても、軸にそろう)
  await page.getByTestId("draft-tool-line").click();
  await page.mouse.click(box.x + 300, box.y + 400);
  await page.mouse.click(box.x + 500, box.y + 283);
  await page.getByTestId("draft-line-end").click();
  await expect(canvas).toHaveAttribute("data-shapes", "1");
  const l = canvas.locator('line[data-type="line"]').first();
  const [x1, y1, x2, y2] = await Promise.all(["x1", "y1", "x2", "y2"].map(async (k) => Number(await l.getAttribute(k))));
  const ang = (Math.atan2(y1 - y2, x2 - x1) * 180) / Math.PI; // 画面は下が +y
  expect(Math.abs(Math.abs(ang) - 30)).toBeLessThan(0.5);

  // 用紙のダイアログを開くと、斜眼紙がえらばれている。方眼にもどせる
  await page.getByTestId("draft-open-paper").click();
  await expect(page.getByTestId("draft-sheet-iso")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("draft-sheet-square").click();
  await page.getByTestId("draft-paper-ok").click();
  await expect(canvas).toHaveAttribute("data-sheet", "square");
});
