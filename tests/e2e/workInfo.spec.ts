// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 作品について(材料と見た目・作品メモ)。2026-12-12 追加。

import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

async function startTemplate(page: Page, id: string) {
  await page.goto("/?cad");
  await page.getByTestId("open-file-menu").click();
  await page.getByTestId("file-new").click();
  await page.getByTestId(`template-${id}`).click();
}

/** 3D の画面で「赤い」点の割合。画面の写真をとって、ブラウザで色を読む */
async function redShare(page: Page): Promise<number> {
  const png = (await page.getByTestId("viewer-3d").screenshot()).toString("base64");
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let red = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > d[i + 1] + 50 && d[i] > d[i + 2] + 50) red++;
    return red / (d.length / 4);
  }, png);
}

test("材料をえらぶと立体の色が変わり、メモは次に開いても残っていて、提出カードにのる", async ({ page }) => {
  await startTemplate(page, "nameplate");
  await expect(page.getByTestId("save-state")).toContainText("保存ずみ");
  expect(await redShare(page)).toBeLessThan(0.01);
  await page.getByTestId("open-file-menu").click();
  await page.getByTestId("file-work-info").click();
  await expect(page.getByTestId("look-paper")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("look-plaRed").click();
  await expect(page.getByTestId("look-plaRed")).toHaveAttribute("aria-checked", "true");
  await page.getByTestId("memo-use").fill("自分の かばんにつける");
  await page.getByTestId("memo-ideas").fill("文字を太くして読みやすくした");
  await page.getByTestId("work-info-close").click();
  await expect(page.getByTestId("work-info")).toBeHidden();

  // 立体が赤くなった(画面の 2% より多くが赤い。軸の赤い線だけでは、そこまでにならない)
  await expect.poll(() => redShare(page)).toBeGreaterThan(0.02);

  // 開き直しても残っている(端末に自動で保存)
  await page.waitForTimeout(600);
  await page.reload();
  await page.getByTestId("open-file-menu").click();
  await page.getByTestId("file-work-info").click();
  await expect(page.getByTestId("look-plaRed")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("memo-ideas")).toHaveValue("文字を太くして読みやすくした");
  await page.getByTestId("work-info-close").click();

  // 提出の画面にも同じメモが出て、提出カードにのる
  await page.getByTestId("open-submit").click();
  await expect(page.getByTestId("submit-memo-use")).toHaveValue("自分の かばんにつける");
  await page.getByTestId("submit-student-id").fill("2301");
  await page.getByTestId("submit-name").fill("技術 花子");
  const download = page.waitForEvent("download");
  await page.getByTestId("submit-ok").click();
  const bytes = readFileSync((await (await download).path())!);
  const text = bytes.toString("utf8");
  expect(text).toContain("文字を太くして読みやすくした");
  expect(text).toContain("PLA(赤)");
});

test("材料をえらぶと、図面の表題欄の材料にも入る", async ({ page }) => {
  await startTemplate(page, "nameplate");
  await page.getByTestId("open-file-menu").click();
  await page.getByTestId("file-work-info").click();
  await page.getByTestId("look-wood").click();
  await page.getByTestId("work-info-close").click();
  await page.getByTestId("open-drawing").click();
  await expect(page.getByTestId("drawing-sheet")).toContainText("ヒノキ");
});
