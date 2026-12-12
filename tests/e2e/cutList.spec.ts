// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 部品表と木取り図。2026-12-12 追加。

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { docWith, rectSketch } from "../unit/fixtures";

test("立体から板を読みこみ、部品を足すと木取り図が変わり、SVG で保存でき、作品に残る", async ({ page }) => {
  await page.goto("/?cad");
  // 300×200 の板(あつさ 15)を ならべるで 2まいにした立体
  const doc = {
    ...docWith(
      rectSketch(300, 200),
      { id: "ex1", type: "extrude", name: "側板", sketchId: "sk1", distance: 15, operation: "add", flip: false },
      { id: "pt1", type: "pattern", name: "側板の2まいめ", source: "ex1", kind: "linear", axis: "z", flip: false, count: 2, spacing: 100, count2: 1, spacing2: 0, axis2: "x", angle: 360 },
    ),
    name: "本立て",
  };
  await page.getByTestId("open-file-input").setInputFiles({ name: "a.scad.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(doc)) });
  await expect(page.getByTestId("save-state")).toContainText("保存ずみ");
  await page.getByTestId("open-export").click();
  await page.getByTestId("export-cutlist").click();
  await expect(page.getByTestId("cutlist-screen")).toBeVisible();
  await expect(page.getByTestId("cutlist-summary")).toContainText("部品を入れると");

  await page.getByTestId("cutlist-from-model").click();
  await expect(page.getByTestId("cutlist-part")).toHaveCount(2);
  await expect(page.getByTestId("cutlist-summary")).toContainText("板 1 まい");
  await expect(page.getByTestId("cutlist-sheet")).toContainText("側板");

  // 部品を足して、長さを 1800 にすると、板が 2まいになる
  await page.getByTestId("cutlist-add").click();
  await expect(page.getByTestId("cutlist-part")).toHaveCount(3);
  await page.getByTestId("cutlist-part").nth(2).getByLabel("部品の長さ").fill("1800");
  await expect(page.getByTestId("cutlist-summary")).toContainText("板 2 まい");

  const download = page.waitForEvent("download");
  await page.getByTestId("cutlist-svg").click();
  const d = await download;
  expect(d.suggestedFilename()).toBe("本立て_木取り図.svg");
  expect(readFileSync((await d.path())!, "utf8")).toContain("部品表と木取り図");

  // とじて開き直しても残っている
  await page.getByTestId("cutlist-close").click();
  await page.getByTestId("open-export").click();
  await page.getByTestId("export-cutlist").click();
  await expect(page.getByTestId("cutlist-part")).toHaveCount(3);
});
