// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 中学生と、初めて使う先生の目線で使いやすさを確かめて直したところ(2026-12-22)。

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { emptyDocument } from "../../src/doc/types";
import { makeSubmission } from "../../src/export/submission";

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

test("トップページの「課題を作る(先生用)」から、始まりの形を見ながら課題を作れる", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("top-assignment").click();
  await expect(page.getByTestId("top-page")).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "課題を作る" })).toBeVisible();
  await expect(page.getByTestId("assignment-start")).toContainText("白紙");
});

test("提出のまとめで、できていない条件がマウスをのせなくても見える", async ({ page }) => {
  const when = "2026-12-10T01:00:00Z";
  const bytes = makeSubmission({
    doc: { ...emptyDocument("コースター"), meta: { createdAt: when, updatedAt: when, activeSeconds: 600 } },
    student: { studentId: "2301", name: "技術 花子" },
    stl: null,
    drawingSvg: null,
    image: null,
    checks: [
      { id: "a", label: "はばが 90 mm", ok: true, detail: "" },
      { id: "b", label: "「角を丸める・落とす」を使う", ok: false, detail: "" },
    ],
    measure: { size: [90, 90, 5], volume: 30000 },
    now: new Date(when),
  });
  await page.goto("/");
  await page.getByTestId("top-summary").click();
  await page.getByTestId("summary-file").setInputFiles([{ name: "2301_技術花子_コースター.zip", mimeType: "application/zip", buffer: Buffer.from(bytes) }]);
  const row = page.getByTestId("summary-row");
  await expect(row).toContainText("1 / 2");
  await expect(row.getByTestId("summary-not-yet")).toHaveText("まだ: 「角を丸める・落とす」を使う");
});

test("Chromebook の高さでも、トップページの先生用の入口が見える", async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 657 });
  await page.goto("/");
  await expect(page.getByTestId("top-assignment")).toBeInViewport();
  await expect(page.getByTestId("top-summary")).toBeInViewport();
});

test("課題カードと3D の操作説明が重ならない", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByTestId("top-assignment").click();
  await page.getByTestId("assignment-title").fill("コースターを作ろう");
  await page.getByTestId("assignment-save").click();
  const card = (await page.getByTestId("assignment-card").boundingBox())!;
  const howto = (await page.getByTestId("howto-3d").boundingBox())!;
  const apart = howto.x + howto.width <= card.x || card.x + card.width <= howto.x || howto.y + howto.height <= card.y || card.y + card.height <= howto.y;
  expect(apart).toBe(true);
});
