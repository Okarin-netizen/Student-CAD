// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 先生用の「提出をまとめる」。2026-12-12 追加。

import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { makeSubmission } from "../../src/export/submission";
import { emptyDocument } from "../../src/doc/types";

function zip(studentId: string, name: string, ideas: string): Buffer {
  const when = "2026-12-10T01:00:00Z";
  const bytes = makeSubmission({
    doc: { ...emptyDocument("名札"), meta: { createdAt: when, updatedAt: when, activeSeconds: 900, memo: { use: "", ideas } } },
    student: { studentId, name },
    stl: null,
    drawingSvg: null,
    image: null,
    checks: [{ id: "a", label: "「文字」を使う", ok: true, detail: "" }],
    measure: { size: [60, 20, 4], volume: 4800 },
    now: new Date(when),
  });
  return Buffer.from(bytes);
}

test("トップページから提出 ZIP をまとめて読み、1人1行の表と CSV にできる", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("top-summary").click();
  await expect(page.getByTestId("summary-screen")).toBeVisible();
  await expect(page.getByTestId("summary-csv")).toBeDisabled();
  await page.getByTestId("summary-file").setInputFiles([
    { name: "2312_技術太郎_名札.zip", mimeType: "application/zip", buffer: zip("2312", "技術 太郎", "文字を太くした") },
    { name: "2301_技術花子_名札.zip", mimeType: "application/zip", buffer: zip("2301", "技術 花子", "") },
  ]);
  await expect(page.getByTestId("summary-count")).toContainText("2 人の提出");
  const rows = page.getByTestId("summary-row");
  await expect(rows.first()).toContainText("2301");
  await expect(rows.nth(1)).toContainText("文字を太くした");
  await expect(rows.nth(1)).toContainText("1 / 1");
  await expect(rows.nth(1)).toContainText("4.8 cm³");

  const download = page.waitForEvent("download");
  await page.getByTestId("summary-csv").click();
  const d = await download;
  expect(d.suggestedFilename()).toMatch(/^提出のまとめ_.*\.csv$/);
  const csv = readFileSync((await d.path())!, "utf8");
  expect(csv).toContain("2312,技術 太郎,名札");

  await page.getByTestId("summary-close").click();
  await expect(page.getByTestId("summary-screen")).toBeHidden();
  await expect(page.getByTestId("top-page")).toBeVisible();
});
