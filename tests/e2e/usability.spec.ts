// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 中学生と、初めて使う先生の目線で使いやすさを確かめて直したところ(2026-12-22)。

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("何もかかずに「かけた!」を押しても、からの絵は作業のれきしに残らない", async ({ page }) => {
  await page.goto("/?cad");
  await page.getByTestId("new-sketch").click();
  await page.getByTestId("plane-top").click();
  await expect(page.getByTestId("sketch-canvas")).toBeVisible();
  await page.getByTestId("sketch-done").click();
  await expect(page.getByText("何もかいていないので、絵は作りませんでした")).toBeVisible();
  await expect(page.getByTestId("feature-tree").locator("li")).toHaveCount(0);
});

test("課題ファイルは作品名が課題の名前になり、数を入れていない大きさの条件は入らない", async ({ page }) => {
  await page.goto("/?cad");
  await page.getByTestId("open-file-menu").click();
  await page.getByTestId("file-assignment").click();
  await page.getByTestId("assignment-title").fill("コースターを作ろう");
  await page.getByTestId("add-size-check").click(); // 下限も上限も空のまま
  await page.getByTestId("add-uses-check").click();
  const download = page.waitForEvent("download");
  await page.getByTestId("assignment-export").click();
  const saved = JSON.parse(readFileSync((await (await download).path())!, "utf8"));
  expect(saved.name).toBe("コースターを作ろう");
  expect(saved.assignment.checks).toHaveLength(1);
  expect(saved.assignment.checks[0]).toMatchObject({ kind: "uses" });
  await expect(page.getByTestId("assignment-card")).not.toContainText("いくつでもよい");
});

test("背の低い画面でも、図面の用紙をえらぶ画面のボタンが見える", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 657 });
  await page.goto("/");
  await page.getByTestId("top-draft").click();
  await expect(page.getByRole("button", { name: "この用紙でかく" })).toBeInViewport();
});
