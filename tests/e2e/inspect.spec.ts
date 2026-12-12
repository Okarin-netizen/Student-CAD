// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 確かめる道具(はかる・断面・3Dプリント前の点検)。2026-12-12 追加。

import { expect, test, type Page } from "@playwright/test";
import { docWith, rectSketch } from "../unit/fixtures";

/** 40×40×30 の箱に、直径 12 の穴があいた立体を開く */
async function openHoleBlock(page: Page) {
  await page.goto("/?cad");
  const doc = {
    ...docWith(rectSketch(40, 40, 12), { id: "ex1", type: "extrude", name: "ブロック", sketchId: "sk1", distance: 30, operation: "add", flip: false }),
    name: "穴あきブロック",
  };
  await page.getByTestId("open-file-input").setInputFiles({ name: "block.scad.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)) });
  await expect(page.getByTestId("save-state")).toContainText("保存ずみ");
  await expect(page.getByTestId("tool-measure")).toBeEnabled();
}

/** 3D の画面の上の点(0〜1 の割合)をタップ */
async function tapViewer(page: Page, fx: number, fy: number) {
  const box = (await page.getByTestId("viewer-3d").boundingBox())!;
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
}

test("はかる: 面をタップすると面積、面を2つで角度が出て、3つ目ではかり直す", async ({ page }, info) => {
  // タップする場所は、iPad 横向きの はじめの向きで立体がうつる所にあわせてある
  test.skip(info.project.name !== "ipad-landscape", "立体の画面の位置が端末でちがうため");
  await openHoleBlock(page);
  await page.getByTestId("tool-measure").click();
  await expect(page.getByTestId("measure-panel")).toBeVisible();
  const result = page.getByTestId("measure-result");
  // 前の面のまん中
  await tapViewer(page, 0.6, 0.65);
  await expect(result).toContainText("面の面積 1,200 mm²");
  await page.getByTestId("measure-clear").click();
  await expect(result).toBeHidden();
  // 前の面と右の面のまん中あたり(2つの平らな面)。2つ目のタップで長さと、2つの面の角度が出る。
  // 立体のふち(外がわの線)の上はタップしない。CI と手元のわずかな画面のちがいで、ふちの上だと
  // 立体の外にあたることがあった(2026-12-12)。かど・辺へのすいつきは unit/meshCheck などで確かめる
  await tapViewer(page, 0.6, 0.65);
  await expect(result).toContainText("1つ目: 面の上");
  await tapViewer(page, 0.82, 0.66);
  await expect(result).toContainText("2つの面の角度 90°");
  await expect(result).toContainText("1つ目: 面の上 ・ 2つ目: 面の上");
  // 3つ目は、はかり直し
  await tapViewer(page, 0.6, 0.65);
  await expect(result).toContainText("面の面積");
  await page.getByTestId("inspect-close").click();
  await expect(page.getByTestId("measure-panel")).toBeHidden();
});

test("断面: 切る向きと位置を変えられ、おわると元にもどる", async ({ page }) => {
  await openHoleBlock(page);
  await page.getByTestId("tool-section").click();
  await expect(page.getByTestId("section-panel")).toBeVisible();
  await expect(page.getByTestId("section-axis-1")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("section-panel")).toContainText("切る位置 20 mm");
  await page.getByTestId("section-axis-2").click();
  await expect(page.getByTestId("section-panel")).toContainText("切る位置 15 mm");
  await page.getByTestId("tool-section").click();
  await expect(page.getByTestId("section-panel")).toBeHidden();
});

test("3Dプリント前の点検: 台に入るか・材料・時間が出て、プリンターをえらぶと覚えている", async ({ page }) => {
  await openHoleBlock(page);
  await page.getByTestId("open-export").click();
  await page.getByTestId("export-check").click();
  const panel = page.getByTestId("print-panel");
  await expect(panel).toBeVisible();
  await expect(page.getByTestId("print-fit")).toContainText("台(150×150×150 mm)に入ります");
  await expect(page.getByTestId("print-overhang")).toContainText("宙に浮いた所はありません");
  await expect(page.getByTestId("print-estimate")).toContainText(/約 [0-9.]+ g/);
  await page.getByTestId("print-printer").selectOption("a1");
  await expect(page.getByTestId("print-fit")).toContainText("256×256×256");
  await page.getByTestId("inspect-close").click();
  await page.getByTestId("open-export").click();
  await page.getByTestId("export-check").click();
  await expect(page.getByTestId("print-printer")).toHaveValue("a1");
  const download = page.waitForEvent("download");
  await page.getByTestId("print-export").click();
  expect((await download).suggestedFilename()).toBe("穴あきブロック.stl");
});
