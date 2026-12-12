// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 3D: 基本の立体を置く・うごかす・回す(2026-12-12)

import { expect, test, type Page } from "@playwright/test";

async function enterNumber(page: Page, testid: string, value: string) {
  await page.getByTestId(testid).click();
  await page.getByTestId("numpad-input").fill(value);
  await page.getByTestId("numpad-ok").click();
}

test("絵をかかずに直方体を置き、円柱でけずって穴をあける", async ({ page }) => {
  await page.goto("/?cad");
  await page.getByTestId("open-primitive").click();
  await page.getByTestId("new-box").click();
  const panel = page.getByRole("dialog", { name: "基本の立体" });
  await expect(panel).toBeVisible();
  // 立体がまだないので「くっつける / けずる」は出ない
  await expect(page.getByTestId("op-cut")).toHaveCount(0);
  await enterNumber(page, "op-width", "40");
  await enterNumber(page, "op-depth", "30");
  await page.getByTestId("op-ok").click();
  const tree = page.getByTestId("feature-tree");
  await expect(tree.locator("li")).toHaveCount(1);
  await expect(tree).toContainText("直方体 40×30×10");

  // 円柱を置くと、はじめは立体の上(高さ 10)にのる。けずるにして高さ 0 にもどす
  await page.getByTestId("open-primitive").click();
  await page.getByTestId("new-cylinder").click();
  await expect(page.getByTestId("op-place")).toContainText("Z10");
  await page.getByTestId("op-cut").click();
  await page.getByTestId("op-place").click();
  await enterNumber(page, "op-z", "0");
  await enterNumber(page, "op-height", "10");
  await expect(page.getByTestId("op-error")).toHaveCount(0);
  await page.getByTestId("op-ok").click();
  await expect(tree.locator("li")).toHaveCount(2);
  await expect(tree).toContainText("円柱 φ20 高さ10 ・ けずる");
  await expect(tree.locator("li.bad")).toHaveCount(0);
});

test("形を切りかえると名前も変わり、回して置ける", async ({ page }) => {
  await page.goto("/?cad");
  await page.getByTestId("open-primitive").click();
  await page.getByTestId("new-box").click();
  await page.getByTestId("op-shape-cone").click();
  await expect(page.getByTestId("op-diameter2")).toBeVisible();
  await page.getByTestId("op-place").click();
  await enterNumber(page, "op-rx", "90");
  await expect(page.getByTestId("op-place")).toContainText("X90°");
  await page.getByTestId("op-ok").click();
  await expect(page.getByTestId("feature-tree")).toContainText("円すい1");
  await expect(page.getByTestId("feature-tree").locator("li.bad")).toHaveCount(0);
});

test("立体ぜんぶを うごかす・回す", async ({ page }) => {
  await page.goto("/?cad");
  await page.getByTestId("open-primitive").click();
  await page.getByTestId("new-sphere").click();
  await page.getByTestId("op-ok").click();
  await page.getByTestId("open-more").click();
  await page.getByTestId("new-move").click();
  await expect(page.getByRole("dialog", { name: "うごかす・回す" })).toBeVisible();
  await enterNumber(page, "op-dx", "15");
  await page.getByTestId("op-axis").selectOption("y");
  await enterNumber(page, "op-angle", "45");
  await page.getByTestId("op-ok").click();
  const tree = page.getByTestId("feature-tree");
  await expect(tree).toContainText("X+15 ・ Y のまわりに 45°");
  await expect(tree.locator("li.bad")).toHaveCount(0);
});
