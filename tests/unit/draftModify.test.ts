// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の「なおす」道具(2026-12-12 追加、2D-2): 平行にうつす・のばす・角・丸め・とちゅうをけす・まんなか・等分・うごかす

import { describe, expect, it } from "vitest";
import { makeCircle, makeLine } from "../../src/draft/edit";
import { arcEnds } from "../../src/draft/geometry";
import { chamfer, corner, divideLine, eraseSegment, extendTo, extendToPoint, fillet, midLine, mirrorShapes, moveShapes, offsetShape, rotateShapes } from "../../src/draft/modify";
import type { DraftArc, DraftLine, Vec2 } from "../../src/draft/types";

const L = (a: Vec2, b: Vec2) => makeLine(a, b, "thick")!;
const close = (a: Vec2, b: Vec2, d = 6) => {
  expect(a[0]).toBeCloseTo(b[0], d);
  expect(a[1]).toBeCloseTo(b[1], d);
};

describe("平行にうつす", () => {
  it("線はタップした側へ、円は外側・内側へ", () => {
    const l = offsetShape(L([0, 0], [100, 0]), 10, [50, -3]) as DraftLine;
    close(l.a, [0, -10]);
    close(l.b, [100, -10]);
    const c = makeCircle([0, 0], 20, "thick")!;
    expect((offsetShape(c, 5, [30, 0]) as { r: number }).r).toBe(25);
    expect((offsetShape(c, 5, [1, 0]) as { r: number }).r).toBe(15);
    expect(offsetShape(c, 25, [1, 0])).toBeNull();
  });
});

describe("のばす・ちぢめる", () => {
  it("タップに近い はし が、ほかの線まで のびる・ちぢむ", () => {
    const wall = L([50, -10], [50, 10]);
    close(extendTo(L([0, 0], [30, 0]), [29, 0], wall)!.b, [50, 0]);
    close(extendTo(L([0, 0], [80, 0]), [79, 0], wall)!.b, [50, 0]);
    // 円までのばすときは、近いほうの交わる所
    close(extendTo(L([0, 0], [10, 0]), [9, 0], makeCircle([50, 0], 10, "thin")!)!.b, [40, 0]);
    // 平行な線にはのばせない
    expect(extendTo(L([0, 0], [10, 0]), [9, 0], L([0, 5], [10, 5]))).toBeNull();
  });

  it("点まで のばす", () => {
    close(extendToPoint(L([0, 0], [10, 0]), [9, 0], [40, 7])!.b, [40, 0]);
  });
});

describe("角をつなぐ・丸める・落とす", () => {
  // L字: 横の線と縦の線が、少しはなれている
  const h = L([0, 0], [40, 0]);
  const v = L([50, 10], [50, 60]);

  it("角をつなぐ: とどかない線は のび、はみ出す線は切られる", () => {
    const [a, b] = corner(h, [10, 0], v, [50, 40])!;
    close(a.a, [0, 0]);
    close(a.b, [50, 0]);
    close(b.a, [50, 0]);
    close(b.b, [50, 60]);
    // はみ出している場合
    const [c] = corner(L([0, 0], [70, 0]), [10, 0], v, [50, 40])!;
    close(c.b, [50, 0]);
  });

  it("角を丸める: 半径10 の円弧が、両方の線にぴったりつながる", () => {
    const [a, b, arc] = fillet(h, [10, 0], v, [50, 40], 10)!;
    close(a.b, [40, 0]);
    close(b.a, [50, 10]);
    expect(arc.r).toBe(10);
    close(arc.c, [40, 10]);
    const [e0, e1] = arcEnds(arc);
    const ends = [e0, e1].map((p) => p.map((x) => Math.round(x * 1e6) / 1e6).join(","));
    expect(ends.sort()).toEqual(["40,0", "50,10"]);
    // 大きすぎる丸めはできない
    expect(fillet(h, [10, 0], v, [50, 40], 100)).toBeNull();
  });

  it("角を落とす: 角から 5mm の所で ななめに切る", () => {
    const [a, b, c] = chamfer(h, [10, 0], v, [50, 40], 5)!;
    close(a.b, [45, 0]);
    close(b.a, [50, 5]);
    close(c.a, [45, 0]);
    close(c.b, [50, 5]);
  });
});

describe("とちゅうをけす", () => {
  it("線: タップした所の前後の交点までをけす", () => {
    const l = L([0, 0], [100, 0]);
    const others = [L([30, -10], [30, 10]), L([60, -10], [60, 10])];
    const rest = eraseSegment(l, [45, 0], others) as DraftLine[];
    expect(rest).toHaveLength(2);
    close(rest[0].b, [30, 0]);
    close(rest[1].a, [60, 0]);
    // はしの区間をけすと1本だけ残る
    expect(eraseSegment(l, [80, 0], others)).toHaveLength(1);
    // 交わる所がなければ null
    expect(eraseSegment(l, [50, 0], [])).toBeNull();
  });

  it("円: 2本の線ではさまれた所をけすと、円弧が残る", () => {
    const c = makeCircle([0, 0], 10, "thick")!;
    const others = [L([-20, 5], [20, 5])]; // 円を上で切る横線(交点2つ)
    const [arc] = eraseSegment(c, [0, 10], others) as DraftArc[];
    expect(arc.type).toBe("arc");
    // 残った円弧は下側(真下の点を通る)
    const span = (((arc.a1 - arc.a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    expect(span).toBeGreaterThan(Math.PI);
  });
});

describe("まんなかの線・等分", () => {
  it("平行な2本の まんなか(向きが逆でも)", () => {
    const m = midLine(L([0, 0], [100, 0]), L([100, 20], [0, 20]), "center")!;
    close(m.a, [0, 10]);
    close(m.b, [100, 10]);
  });
  it("3等分", () => {
    const parts = divideLine(L([0, 0], [90, 0]), 3)!;
    expect(parts).toHaveLength(3);
    close(parts[1].a, [30, 0]);
    expect(divideLine(L([0, 0], [90, 0]), 1)).toBeNull();
  });
});

describe("うごかす・回す・反転", () => {
  it("うごかす", () => {
    const [l] = moveShapes([L([0, 0], [10, 0])], [5, 5]) as DraftLine[];
    close(l.a, [5, 5]);
  });
  it("90° 回すと、横の線が縦になる", () => {
    const [l] = rotateShapes([L([10, 0], [20, 0])], [0, 0], 90) as DraftLine[];
    close(l.a, [0, 10]);
    close(l.b, [0, 20]);
  });
  it("縦の線を鏡にすると、右にあるものが左へ。円弧の向きも直る", () => {
    const arc: DraftArc = { id: "a", type: "arc", kind: "thick", c: [10, 0], r: 5, a0: 0, a1: Math.PI / 2 };
    const [l, m] = mirrorShapes([L([10, 0], [20, 5]), arc], [0, -1], [0, 1]);
    close((l as DraftLine).a, [-10, 0]);
    close((l as DraftLine).b, [-20, 5]);
    const [e0, e1] = arcEnds(m as DraftArc);
    // もとの円弧は 右(15,0)→上(10,5)。反転すると 上(-10,5)→左(-15,0) の左回り
    close(e0, [-10, 5]);
    close(e1, [-15, 0]);
  });
});
