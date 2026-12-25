// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 漢字を日本語の字の形で出す(2026-12-26 追加)。
// system-ui が入っていると、日本語の書体がない端末で中国語の書体が選ばれ、漢字が中国語の形になる。
// 書き出す SVG は、<img> で見たときなど ページの lang="ja" がとどかないので、SVG 自身に xml:lang="ja" を入れる。
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { JA_FONT_FAMILY } from "../../src/util/jaFont";
import { markerSheetSvg } from "../../src/app/ar/markerSheet";
import { draftToSVG } from "../../src/draft/exportDraft";
import { newDraft } from "../../src/draft/types";
import { cutListSvg, defaultCutList, layoutCutList } from "../../src/drawing/cutList";

describe("日本語の字の形", () => {
  it("書体の並びに system-ui を入れず、最後は sans-serif", () => {
    expect(JA_FONT_FAMILY).not.toMatch(/system-ui|-apple-system/);
    expect(JA_FONT_FAMILY.endsWith("sans-serif")).toBe(true);
    // SVG の属性(font-family="…")の中に入れるので " を使わない
    expect(JA_FONT_FAMILY).not.toContain('"');
  });

  it("画面の CSS にも system-ui がない", () => {
    const css = readFileSync("src/app/app.css", "utf8");
    expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(/system-ui|-apple-system/);
  });

  it("書き出す SVG に xml:lang=\"ja\" が入る", () => {
    const list = defaultCutList();
    for (const svg of [draftToSVG(newDraft("本立て")), markerSheetSvg(), cutListSvg(list, layoutCutList(list), "本立て", "2312 技術 太郎")]) {
      expect(svg).toMatch(/^<svg[^>]* xml:lang="ja"/);
    }
  });
});
