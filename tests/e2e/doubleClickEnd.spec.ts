// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 続けて線をかいているとき、ダブルクリックした点が最後の点になり、そこで線をかき終える(2026-12-22)。

import { expect, test } from "@playwright/test";

test("2D製図: ダブルクリックした点で線をかき終える", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("top-draft").click();
  await page.getByTestId("draft-scale-1-1").click();
  await page.getByTestId("draft-paper-ok").click();
  const canvas = page.getByTestId("draft-canvas");
  const box = (await canvas.boundingBox())!;
  await page.getByTestId("draft-tool-line").click();

  await page.mouse.click(box.x + 200, box.y + 200);
  await page.mouse.click(box.x + 350, box.y + 200);
  await page.mouse.dblclick(box.x + 350, box.y + 320);
  // 2本かけて、とちゅうの点は のこらない
  await expect(canvas).toHaveAttribute("data-shapes", "2");
  await expect(page.getByTestId("draft-line-end")).toHaveCount(0);

  // 次のクリックは新しい線の始まりで、前の線とつながらない
  await page.mouse.click(box.x + 450, box.y + 320);
  await expect(canvas).toHaveAttribute("data-shapes", "2");
  await expect(page.getByTestId("draft-line-end")).toHaveCount(1);
});

test("絵をかく画面: ダブルクリックした点で線をかき終える", async ({ page }) => {
  await page.goto("/?cad");
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-top").click();
  await page.getByTestId("tool-line").click();
  const box = (await page.getByTestId("sketch-canvas").boundingBox())!;
  const cx = box.x + box.width * 0.5;
  const cy = box.y + box.height * 0.5;

  await page.mouse.click(cx - 120, cy - 80);
  await page.mouse.click(cx + 60, cy - 80);
  await expect(page.getByTestId("sketch-pending-stop")).toHaveCount(1);
  await page.mouse.dblclick(cx + 60, cy + 70);
  await expect(page.getByTestId("sketch-pending-stop")).toHaveCount(0);
  // 線は2本(ダブルクリックの2回目で長さ0の線や、新しい線のはじまりはできない)
  await expect(page.locator("[data-testid='sketch-canvas'] line[data-id]")).toHaveCount(2);
});
