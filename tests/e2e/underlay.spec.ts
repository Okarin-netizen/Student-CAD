// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 下絵(紙にかいた構想図の写真を、絵のうしろに出してなぞる)。2026-12-12 追加。

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { docWith, rectSketch } from "../unit/fixtures";

/** よこ 40・たて 20 画素の赤い PNG */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAUCAIAAABwJOjsAAAAJElEQVR4nGM4YWMzIIhh1OJRi0ctHrV41OJRi0ctHrV45FgMAGQL6C7l1KfNAAAAAElFTkSuQmCC", "base64");

test("絵に下絵を置き、大きさ・位置を変えると作品に残り、消すこともできる", async ({ page }) => {
  await page.goto("/?cad");
  const doc = { ...docWith(rectSketch(40, 20), { id: "ex1", type: "extrude", name: "板", sketchId: "sk1", distance: 5, operation: "add", flip: false }), name: "下絵のテスト" };
  await page.getByTestId("open-file-input").setInputFiles({ name: "a.scad.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)) });
  await expect(page.getByTestId("save-state")).toContainText("保存ずみ");
  await page.getByTestId("feature-tree").locator("li").first().locator(".tree-item").dblclick();
  await expect(page.getByTestId("sketch-canvas")).toBeVisible();

  await page.getByTestId("sketch-underlay").click();
  await page.getByTestId("underlay-file").setInputFiles({ name: "kousou.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByTestId("underlay-width")).toHaveValue("100");
  const img = page.getByTestId("sketch-underlay-image");
  await expect(img).toHaveCount(1);
  // よこ 100mm の半分の たて(画像が 2:1 なので 50mm)
  const w1 = Number(await img.getAttribute("width"));
  const h1 = Number(await img.getAttribute("height"));
  expect(h1 / w1).toBeCloseTo(0.5, 2);
  await page.getByLabel("よこの長さ(mm)を大きく").click();
  await expect(page.getByTestId("underlay-width")).toHaveValue("110");
  await page.getByLabel("横に動かす(mm)を大きく").click();
  await expect(page.getByTestId("underlay-x")).toHaveValue("5");
  await page.getByTestId("underlay-close").click();
  expect(Number(await img.getAttribute("width"))).toBeCloseTo(w1 * 1.1, 0);

  // かけた! で作品に入り、ファイルに保存すると下絵も入っている(形はそのまま)
  await page.getByTestId("sketch-done").click();
  await expect(page.getByTestId("save-state")).toContainText("保存ずみ");
  await page.getByTestId("open-file-menu").click();
  const download = page.waitForEvent("download");
  await page.getByTestId("save-file").click();
  const saved = JSON.parse(readFileSync((await (await download).path())!, "utf8"));
  expect(saved.features[0].underlay).toMatchObject({ width: 110, x: 5, y: 0, aspect: 0.5 });
  expect(saved.features[0].underlay.image).toMatch(/^data:image\/jpeg;base64,/);

  // 消す
  await page.getByTestId("feature-tree").locator("li").first().locator(".tree-item").dblclick();
  await page.getByTestId("sketch-underlay").click();
  await page.getByTestId("underlay-remove").click();
  await page.getByTestId("underlay-close").click();
  await expect(page.getByTestId("sketch-underlay-image")).toHaveCount(0);
});
