// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 斜眼紙(2026-12-22 追加): ななめの目の交点への吸いつき・等角図の向きへのそろえ・線の数

import { describe, expect, it } from "vitest";
import { isoGridLines, isoStraighten, nearestIsoPoint } from "../../src/draft/isoGrid";
import { isDraftDoc, newDraft, type Vec2 } from "../../src/draft/types";

const close = (a: Vec2, b: Vec2) => {
  expect(a[0]).toBeCloseTo(b[0], 6);
  expect(a[1]).toBeCloseTo(b[1], 6);
};
const C = Math.cos(Math.PI / 6);

describe("ななめの目の交点", () => {
  it("近くの交点に吸いつく。交点どうしは 1マス(s)ずつ はなれている", () => {
    close(nearestIsoPoint([0.3, 0.2], 10), [0, 0]);
    // 右上 30° に1マス
    close(nearestIsoPoint([10 * C + 0.5, 5.4], 10), [10 * C, 5]);
    // たてに2マス
    close(nearestIsoPoint([0.4, 19.2], 10), [0, 20]);
    // 左上 150° に1マス
    close(nearestIsoPoint([-10 * C, 4.6], 10), [-10 * C, 5]);
  });

  it("どこをタップしても、いちばん近い交点をえらぶ", () => {
    const s = 5;
    for (let k = 0; k < 200; k++) {
      const p: Vec2 = [(k * 7.31) % 100, (k * 3.77) % 80];
      const q = nearestIsoPoint(p, s);
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      // 正三角形のマスなので、交点からいちばん遠くても s/√3
      expect(d).toBeLessThanOrEqual(s / Math.sqrt(3) + 1e-9);
    }
  });
});

describe("等角図の向きにそろえる", () => {
  it("30°・90°・150° の近くなら そろえ、はなれていれば そのまま", () => {
    const to = isoStraighten([0, 0], [10, 6], false); // 約 31°
    expect((Math.atan2(to[1], to[0]) * 180) / Math.PI).toBeCloseTo(30, 6);
    const v = isoStraighten([0, 0], [0.3, 10], false);
    close(v, [0, v[1]]);
    expect(isoStraighten([0, 0], [10, 0], false)).toEqual([10, 0]); // 横(0°)は どの軸からも 30° はなれている
  });

  it("「まっすぐ」がオンなら必ず軸にそろえ、step で長さを1マスごとにする", () => {
    const to = isoStraighten([0, 0], [10, 0], true, 5);
    const ang = (Math.atan2(to[1], to[0]) * 180) / Math.PI;
    expect([30, -150]).toContainEqual(Math.round(ang));
    expect(Math.hypot(to[0], to[1]) % 5).toBeCloseTo(0, 6);
  });
});

describe("斜眼紙の線", () => {
  it("たて・30°・150° の3つの向きで、用紙からはみ出さない", () => {
    const lines = isoGridLines(297, 210, 10);
    const dirs = new Set(lines.map((l) => Math.round((Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0]) * 180) / Math.PI)));
    expect([...dirs].sort((a, b) => a - b)).toEqual([-30, 30, 90]);
    for (const l of lines) for (const p of [l.a, l.b]) {
      expect(p[0]).toBeGreaterThanOrEqual(-1e-9);
      expect(p[0]).toBeLessThanOrEqual(297 + 1e-9);
      expect(p[1]).toBeGreaterThanOrEqual(-1e-9);
      expect(p[1]).toBeLessThanOrEqual(210 + 1e-9);
    }
    expect(lines.some((l) => l.major)).toBe(true);
  });

  it("線が多すぎるときは かかない", () => {
    expect(isoGridLines(3000, 2000, 0.5)).toEqual([]);
  });
});

describe("ファイル", () => {
  it("マス目は ないとき・方眼・斜眼紙 を受けつけ、それ以外はこわれたファイルとみなす", () => {
    const d = newDraft();
    expect(isDraftDoc(d)).toBe(true);
    expect(isDraftDoc({ ...d, sheet: "iso" })).toBe(true);
    expect(isDraftDoc({ ...d, sheet: "square" })).toBe(true);
    expect(isDraftDoc({ ...d, sheet: "dots" })).toBe(false);
  });
});
