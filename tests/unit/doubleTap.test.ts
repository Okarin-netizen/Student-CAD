// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// ダブルクリック(ダブルタップ)の見分け方(2026-12-22)
import { describe, expect, it } from "vitest";
import { DOUBLE_TAP_MS, DOUBLE_TAP_PX, isDoubleTap } from "../../src/app/sketch/doubleTap";

describe("isDoubleTap", () => {
  it("前のタップがなければダブルではない", () => {
    expect(isDoubleTap(null, { t: 0, p: [0, 0] })).toBe(false);
  });
  it("すぐに同じ所をタップしたらダブル", () => {
    expect(isDoubleTap({ t: 0, p: [10, 10] }, { t: 200, p: [14, 12] })).toBe(true);
  });
  it("時間があいたらダブルではない", () => {
    expect(isDoubleTap({ t: 0, p: [10, 10] }, { t: DOUBLE_TAP_MS + 1, p: [10, 10] })).toBe(false);
  });
  it("はなれた所ならダブルではない(続けて点を置いただけ)", () => {
    expect(isDoubleTap({ t: 0, p: [0, 0] }, { t: 100, p: [DOUBLE_TAP_PX + 1, 0] })).toBe(false);
  });
});
