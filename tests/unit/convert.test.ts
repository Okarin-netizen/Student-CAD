// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

import { beforeAll, describe, expect, it } from "vitest";
import opencascade from "replicad-opencascadejs";
import { makeBox, measureVolume, setOC } from "replicad";
import { projectViews } from "../../src/kernel/projection";
import { solidFromViews } from "../../src/kernel/fromViews";
import { guessKind, pictorialPoint, readDrawing } from "../../src/draft/convert/readViews";
import { outlines } from "../../src/draft/convert/outline";
import { sameAsSource, viewsToShapes } from "../../src/draft/convert/toDraft";
import type { DraftShape, Vec2 } from "../../src/draft/types";

beforeAll(async () => {
  setOC(await opencascade());
});

let n = 0;
const line = (a: Vec2, b: Vec2, kind: DraftShape["kind"] = "thick"): DraftShape => ({ id: `t${n++}`, type: "line", kind, a, b });
const poly = (pts: Vec2[], o: Vec2 = [0, 0], kind: DraftShape["kind"] = "thick") =>
  pts.map((p, i) => line([p[0] + o[0], p[1] + o[1]], [pts[(i + 1) % pts.length][0] + o[0], pts[(i + 1) % pts.length][1] + o[1]], kind));
const rect = (w: number, h: number, o: Vec2) => poly([[0, 0], [w, 0], [w, h], [0, h]], o);

/** L字の立体(はば40・奥行き20・高さ30。左の15mm だけ高い)の第三角法 */
function lBlock(): DraftShape[] {
  return [
    ...poly([[0, 0], [40, 0], [40, 10], [15, 10], [15, 30], [0, 30]], [20, 20]),
    ...rect(40, 20, [20, 65]),
    line([35, 65], [35, 85]),
    ...rect(20, 30, [75, 20]),
    line([75, 30], [95, 30]),
  ];
}

describe("りんかく", () => {
  it("中に線がある図でも、外がわのふちを求める", () => {
    const o = outlines(lBlock().slice(0, 6) as never);
    expect(o).toHaveLength(1);
    expect(o[0].outer.area).toBeCloseTo(40 * 10 + 15 * 20, 3);
  });
  it("中の円は穴の候補", () => {
    const o = outlines([...rect(40, 20, [0, 0]), { id: "c", type: "circle", kind: "thick", c: [20, 10], r: 4 }] as never);
    expect(o).toHaveLength(1);
    expect(o[0].inner).toHaveLength(1);
    expect(o[0].inner[0].kind).toBe("circle");
  });
});

describe("第三角法を読む", () => {
  it("L字の第三角法から立体を組み立てる", () => {
    const r = readDrawing(lBlock(), "thirdAngle");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.views.size).toEqual([40, 20, 30]);
    const body = solidFromViews(r.views)!;
    expect(measureVolume(body)).toBeCloseTo((40 * 10 + 15 * 20) * 20, 0);
    expect(sameAsSource(r.source, projectViews(body, "thirdAngle", true))).toBe(true);
    const iso = projectViews(body, "isometric", false);
    const { shapes, size } = viewsToShapes(iso, "isometric", 10);
    expect(shapes.length).toBeGreaterThan(8);
    expect(size[0]).toBeGreaterThan(40);
  });

  it("かくれ線があれば、平面図の円は通りぬける穴", () => {
    const shapes: DraftShape[] = [
      ...rect(40, 10, [0, 0]),
      line([16, 0], [16, 10], "hidden"),
      line([24, 0], [24, 10], "hidden"),
      ...rect(40, 20, [0, 25]),
      { id: "h", type: "circle", kind: "thick", c: [20, 35], r: 4 },
      ...rect(20, 10, [55, 0]),
      line([61, 0], [61, 10], "hidden"),
      line([69, 0], [69, 10], "hidden"),
    ];
    expect(guessKind(shapes)).toBe("thirdAngle");
    const r = readDrawing(shapes, "thirdAngle");
    if (!r.ok) throw new Error(r.reason);
    expect(r.views.holes).toHaveLength(1);
    const body = solidFromViews(r.views)!;
    expect(measureVolume(body)).toBeCloseTo(40 * 20 * 10 - Math.PI * 16 * 10, 0);
    expect(sameAsSource(r.source, projectViews(body, "thirdAngle", true))).toBe(true);
  });

  it("円弧(上が丸い形)・円(円柱)・ななめの線も読める", () => {
    // 上が半円の板(はば40・高さ 20+半径20・厚さ10)
    const arcTop: DraftShape[] = [
      line([0, 20], [0, 0]),
      line([0, 0], [40, 0]),
      line([40, 0], [40, 20]),
      { id: "a", type: "arc", kind: "thick", c: [20, 20], r: 20, a0: 0, a1: Math.PI },
      ...rect(40, 10, [0, 55]),
      ...rect(10, 40, [55, 0]),
      line([55, 20], [65, 20]),
    ];
    const r1 = readDrawing(arcTop, "thirdAngle");
    if (!r1.ok) throw new Error(r1.reason);
    const b1 = solidFromViews(r1.views)!;
    expect(measureVolume(b1)).toBeCloseTo((40 * 20 + (Math.PI * 400) / 2) * 10, -1);
    expect(sameAsSource(r1.source, projectViews(b1, "thirdAngle", true))).toBe(true);

    // 円柱(直径20・高さ30): 正面図と右側面図は長方形、平面図は円
    const cyl: DraftShape[] = [...rect(20, 30, [0, 0]), { id: "c", type: "circle", kind: "thick", c: [10, 50], r: 10 }, ...rect(20, 30, [35, 0])];
    const r2 = readDrawing(cyl, "thirdAngle");
    if (!r2.ok) throw new Error(r2.reason);
    expect(measureVolume(solidFromViews(r2.views)!)).toBeCloseTo(Math.PI * 100 * 30, 0);

    // 角を ななめに切った形(正面図の右上を 10mm 落とす)
    const cham: DraftShape[] = [...poly([[0, 0], [40, 0], [40, 10], [30, 20], [0, 20]], [0, 0]), ...rect(40, 15, [0, 35]), line([30, 35], [30, 50]), ...rect(15, 20, [55, 0]), line([55, 10], [70, 10])];
    const r3 = readDrawing(cham, "thirdAngle");
    if (!r3.ok) throw new Error(r3.reason);
    const b3 = solidFromViews(r3.views)!;
    expect(measureVolume(b3)).toBeCloseTo((40 * 20 - 50) * 15, 0);
    expect(sameAsSource(r3.source, projectViews(b3, "thirdAngle", true))).toBe(true);
  });

  it("図から決まらない所が もとの図とちがうときは、ちがうと分かる", () => {
    // 平面図の円にかくれ線がない(出っぱりかもしれない) → 穴にしないので、かき直すと円がない
    const shapes: DraftShape[] = [...rect(40, 10, [0, 0]), ...rect(40, 20, [0, 25]), { id: "h", type: "circle", kind: "thick", c: [20, 35], r: 4 }, ...rect(20, 10, [55, 0])];
    const r = readDrawing(shapes, "thirdAngle");
    if (!r.ok) throw new Error(r.reason);
    expect(r.views.holes).toHaveLength(0);
    expect(r.notes.join()).toContain("穴にしませんでした");
    expect(sameAsSource(r.source, projectViews(solidFromViews(r.views)!, "thirdAngle", true))).toBe(false);
  });

  it("ならびがないと読めない", () => {
    const r = readDrawing(rect(40, 20, [0, 0]), "thirdAngle");
    expect(r.ok).toBe(false);
  });
});

describe("等角図・キャビネット図を読む", () => {
  /** 立体の見える辺を、等角図・キャビネット図の線にする */
  const pictorialOf = (kind: "isometric" | "cabinet", body: ReturnType<typeof makeBox>, at: Vec2): DraftShape[] =>
    projectViews(body, kind, false)[0].visible.map((l) => line([l[0][0] + at[0], l[0][1] + at[1]], [l[l.length - 1][0] + at[0], l[l.length - 1][1] + at[1]]));

  it("projection.ts の等角図・キャビネット図と、同じ向き・長さで点をうつす", () => {
    for (const kind of ["isometric", "cabinet"] as const) {
      const v = projectViews(makeBox([0, 0, 0], [10, 20, 30]), kind, false)[0];
      const pts = v.visible.flat();
      const want = pictorialPoint(kind, [10, 20, 30]);
      expect(pts.some((p) => Math.hypot(p[0] - want[0], p[1] - want[1]) < 1e-3)).toBe(true);
    }
  });

  for (const kind of ["isometric", "cabinet"] as const) {
    it(`L字の${kind}から立体を組み立てる`, () => {
      const L = makeBox([0, 0, 0], [40, 20, 10]).fuse(makeBox([0, 0, 0], [15, 20, 30]));
      const shapes = pictorialOf(kind, L, [50, 40]);
      expect(guessKind(shapes)).toBe(kind);
      const r = readDrawing(shapes, kind);
      if (!r.ok) throw new Error(r.reason);
      expect(r.views.size.map((v) => Math.round(v))).toEqual([40, 20, 30]);
      const body = solidFromViews(r.views)!;
      expect(measureVolume(body)).toBeCloseTo((40 * 10 + 15 * 20) * 20, 0);
      expect(sameAsSource(r.source, projectViews(body, kind, false))).toBe(true);
    });
  }

  it("かくれ線(破線)の入った等角図も読めて、かき直した図にも かくれ線を入れられる(2026-12-26)", () => {
    const L = makeBox([0, 0, 0], [40, 20, 10]).fuse(makeBox([0, 0, 0], [15, 20, 30]));
    const v = projectViews(L, "isometric", true)[0];
    expect(v.hidden.length).toBeGreaterThan(0);
    const at = (p: Vec2): Vec2 => [p[0] + 50, p[1] + 40];
    const shapes = [...v.visible.map((l) => line(at(l[0]), at(l[l.length - 1]))), ...v.hidden.map((l) => line(at(l[0]), at(l[l.length - 1]), "hidden"))];
    const r = readDrawing(shapes, "isometric");
    if (!r.ok) throw new Error(r.reason);
    const body = solidFromViews(r.views)!;
    expect(measureVolume(body)).toBeCloseTo((40 * 10 + 15 * 20) * 20, 0);
    // もとの図に かくれ線があるので、かくれ線ありで かき直すと同じ
    expect(sameAsSource(r.source, projectViews(body, "isometric", true))).toBe(true);
    // キャビネット図にも かくれ線が入る(破線の線になる)
    const cab = viewsToShapes(projectViews(body, "cabinet", true), "cabinet", 10).shapes;
    expect(cab.some((s) => s.kind === "hidden")).toBe(true);
  });
});
