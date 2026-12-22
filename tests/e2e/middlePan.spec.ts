// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// マウスのホイールを押したままドラッグすると、画面が動く(2026-12-22)。
// 線の道具をえらんでいても、点は置かずに画面だけが動くことを確かめる。

import { expect, test, type Page } from "@playwright/test";

/** キャンバスの (x, y) からホイールを押したまま dx, dy 動かす */
async function middleDrag(page: Page, x: number, y: number, dx: number, dy: number) {
  await page.mouse.move(x, y);
  await page.mouse.down({ button: "middle" });
  await page.mouse.move(x + dx / 2, y + dy / 2);
  await page.mouse.move(x + dx, y + dy);
  await page.mouse.up({ button: "middle" });
}

const num = async (page: Page, selector: string, attr: string) => Number(await page.locator(selector).first().getAttribute(attr));

test("2D製図: 線の道具のまま、ホイールを押してドラッグすると用紙が動き、線はふえない", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("top-draft").click();
  await page.getByTestId("draft-scale-1-1").click();
  await page.getByTestId("draft-paper-ok").click();
  const canvas = page.getByTestId("draft-canvas");
  const box = (await canvas.boundingBox())!;
  await page.getByTestId("draft-tool-line").click();

  const x0 = await num(page, ".dr-paper", "x");
  const y0 = await num(page, ".dr-paper", "y");
  await middleDrag(page, box.x + 300, box.y + 250, 120, 60);
  expect(await num(page, ".dr-paper", "x")).toBeCloseTo(x0 + 120, 0);
  expect(await num(page, ".dr-paper", "y")).toBeCloseTo(y0 + 60, 0);
  await expect(canvas).toHaveAttribute("data-shapes", "0");

  // そのあと、ふつうにクリックすれば線がかける
  await page.mouse.click(box.x + 300, box.y + 250);
  await page.mouse.click(box.x + 450, box.y + 250);
  await expect(canvas).toHaveAttribute("data-shapes", "1");
});

test("絵をかく画面: 線の道具のまま、ホイールを押してドラッグすると方眼が動き、点は置かれない", async ({ page }) => {
  await page.goto("/?cad");
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-top").click();
  await page.getByTestId("tool-line").click();
  const box = (await page.getByTestId("sketch-canvas").boundingBox())!;

  const ax = await num(page, ".sk-axis-y", "x1");
  const ay = await num(page, ".sk-axis-x", "y1");
  await middleDrag(page, box.x + box.width * 0.5, box.y + box.height * 0.5, -80, 40);
  expect(await num(page, ".sk-axis-y", "x1")).toBeCloseTo(ax - 80, 0);
  expect(await num(page, ".sk-axis-x", "y1")).toBeCloseTo(ay + 40, 0);
  // 線のとちゅう(始めの点)ができていなければ、「やめる」は出ない
  await expect(page.getByTestId("sketch-pending-stop")).toHaveCount(0);
});
