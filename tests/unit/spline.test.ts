// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 曲線(2026-12-24 追加)の計算・2D製図・3D のスケッチと立体のテスト。

import { beforeAll, describe, expect, it } from "vitest";
import opencascade from "replicad-opencascadejs";
import { measureVolume, setOC } from "replicad";
import { make_gcs_wrapper, type GcsWrapper } from "@salusoft89/planegcs";
import { bezierPoint, simplifyStroke, splineBeziers, splinePolyline } from "../../src/math/spline";
import { makeLine, makeSpline } from "../../src/draft/edit";
import { allIntersections, distToShape, findSnap, keyPoints } from "../../src/draft/geometry";
import { regionArea, regionAt } from "../../src/draft/regions";
import { mirrorShapes, offsetShape } from "../../src/draft/modify";
import { draftToDXF, draftToSVG } from "../../src/draft/exportDraft";
import { draftToSketch } from "../../src/draft/to3d";
import { isDraftDoc, newDraft, type DraftShape, type Vec2 } from "../../src/draft/types";
import { findProfiles } from "../../src/sketch/profiles";
import { checkSketch } from "../../src/sketch/sketchCheck";
import { addSpline, deleteItems } from "../../src/sketch/edit";
import { rebuild } from "../../src/kernel/rebuild";
import { docWith } from "./fixtures";
import type { ExtrudeFeature, RevolveFeature, SketchFeature } from "../../src/doc/types";

const near = (a: Vec2, b: Vec2, eps = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1]) < eps;
/** 半径 r の円の上の n 個の点(左回り) */
const ring = (r: number, n: number): Vec2[] => Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);

describe("曲線の計算", () => {
  it("置いた点を必ず通る", () => {
    const pts: Vec2[] = [[0, 0], [10, 8], [20, 0], [35, 5]];
    const bz = splineBeziers(pts, false);
    expect(bz).toHaveLength(3);
    bz.forEach((b, i) => {
      expect(near(b[0], pts[i])).toBe(true);
      expect(near(b[3], pts[i + 1])).toBe(true);
    });
  });

  it("つなぎ目で向きがそろう(なめらか)", () => {
    const bz = splineBeziers([[0, 0], [10, 8], [20, 0], [35, 5]], false);
    for (let i = 0; i + 1 < bz.length; i++) {
      const inDir = [bz[i][3][0] - bz[i][2][0], bz[i][3][1] - bz[i][2][1]];
      const outDir = [bz[i + 1][1][0] - bz[i + 1][0][0], bz[i + 1][1][1] - bz[i + 1][0][1]];
      expect(inDir[0] * outDir[1] - inDir[1] * outDir[0]).toBeCloseTo(0, 6);
      expect(inDir[0] * outDir[0] + inDir[1] * outDir[1]).toBeGreaterThan(0);
    }
  });

  it("閉じた曲線は 点の数だけ区間があり、円の上の点なら ほぼ円になる", () => {
    const bz = splineBeziers(ring(10, 8), true);
    expect(bz).toHaveLength(8);
    for (const b of bz) for (const t of [0.25, 0.5, 0.75]) expect(Math.hypot(...bezierPoint(b, t))).toBeCloseTo(10, 0);
  });

  it("同じ所の点が重なっても こわれない", () => {
    const poly = splinePolyline([[0, 0], [0, 0], [10, 0], [10, 0], [20, 5]], false);
    expect(poly.every((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]))).toBe(true);
  });

  it("なぞった線の ゆれを けずって、少ない点にする", () => {
    const wobbly: Vec2[] = Array.from({ length: 50 }, (_, i) => [i, (i % 2) * 0.5]);
    expect(simplifyStroke(wobbly, 1)).toEqual([[0, 0], [49, 0.5]]);
    const corner: Vec2[] = [[0, 0], [5, 0.1], [10, 0], [10, 5], [10, 10]];
    expect(simplifyStroke(corner, 1)).toEqual([[0, 0], [10, 0], [10, 10]]);
  });
});

describe("2D製図の曲線", () => {
  const wave = makeSpline([[0, 0], [10, 10], [20, 0], [30, 10]], false, "thick")!;

  it("点が足りないときは作らない", () => {
    expect(makeSpline([[0, 0]], false, "thick")).toBeNull();
    expect(makeSpline([[0, 0], [5, 5]], true, "thick")).toBeNull();
    expect(makeSpline([[0, 0], [5, 5], [10, 0]], true, "thick")?.closed).toBe(true);
  });

  it("はし・曲線の点に吸いつき、線の上にも吸いつく", () => {
    const kp = keyPoints([wave]);
    expect(kp.filter((k) => k.kind === "end")).toHaveLength(2);
    expect(kp.filter((k) => k.kind === "pass")).toHaveLength(2);
    expect(distToShape([10, 10], wave)).toBeCloseTo(0, 6);
    const s = findSnap([15, 5.3], { points: [], shapes: [wave], pointRadius: 0.1, lineRadius: 2, grid: 0 });
    expect(s.kind).toBe("on");
    expect(distToShape(s.at, wave)).toBeLessThan(1e-6);
  });

  it("線と交わる所に「交点」として吸いつける", () => {
    const cross = allIntersections([wave, makeLine([0, 5], [30, 5], "thin")!]);
    expect(cross.length).toBe(3);
    for (const c of cross) expect(c.at[1]).toBeCloseTo(5, 6);
  });

  it("閉じた曲線の中をタップすると、斜線・面積の形が見つかる", () => {
    const blob = makeSpline(ring(10, 8), true, "thick")!;
    const region = regionAt([0, 0], [blob]);
    expect(region).not.toBeNull();
    expect(regionArea(region!)).toBeCloseTo(Math.PI * 100, -1);
  });

  it("平行にうつすと、タップした側へ はなれる。対称にうつすと点も うつる", () => {
    const up = offsetShape(wave, 2, [15, 10]) as DraftShape & { points: Vec2[] };
    expect(up.type).toBe("spline");
    // はしの点は、はしの向きと直角に 2mm
    expect(Math.hypot(up.points[0][0] - 0, up.points[0][1] - 0)).toBeCloseTo(2, 6);
    expect(distToShape(up.points[1], wave)).toBeGreaterThan(1.5);
    const m = mirrorShapes([wave], [0, -5], [30, -5])[0] as typeof wave;
    expect(m.points[1]).toEqual([10, -20]);
  });

  it("ファイルの確かめ・SVG・DXF に出る", () => {
    const d = { ...newDraft(), shapes: [wave] };
    expect(isDraftDoc(JSON.parse(JSON.stringify(d)))).toBe(true);
    expect(isDraftDoc({ ...d, shapes: [{ ...wave, points: [[0, 0]] }] })).toBe(false);
    expect(draftToSVG(d)).toContain("<path");
    expect((draftToDXF(d).match(/\r\nLINE\r\n/g) ?? []).length).toBeGreaterThan(20);
  });

  it("3D にすると、同じ点を通る 3D の曲線になる", () => {
    const arch = makeSpline([[0, 0], [10, 8], [20, 9], [30, 0]], false, "thick")!;
    const sk = draftToSketch([arch, makeLine([0, 0], [30, 0], "thick")!])!;
    const sp = sk.entities.find((e) => e.type === "spline")!;
    const line = sk.entities.find((e) => e.type === "line")!;
    if (sp.type !== "spline" || line.type !== "line") throw new Error("形がちがう");
    expect(sp.points).toHaveLength(4);
    // 線のはしと曲線のはしは 同じ点(つながっている)
    expect([line.p1, line.p2].sort()).toEqual([sp.points[0], sp.points[3]].sort());
    expect(findProfiles(sk).regions.length).toBeGreaterThan(0);
  });
});

/** 曲線のスケッチ(点は寸法なしの自由な点) */
function splineSketch(pts: Vec2[], closed: boolean, extra: SketchFeature["entities"] = []): SketchFeature {
  const base = { entities: extra, constraints: [] };
  const { sketch } = addSpline(base, pts.map((xy) => ({ xy })), closed);
  return { id: "sk1", type: "sketch", name: "スケッチ1", plane: { kind: "base", name: "top" }, ...sketch };
}

describe("3D のスケッチの曲線", () => {
  let gcs: GcsWrapper;
  beforeAll(async () => {
    gcs = await make_gcs_wrapper();
    setOC(await opencascade());
  });
  const extrude: ExtrudeFeature = { id: "ex1", type: "extrude", name: "押し出し1", sketchId: "sk1", distance: 5, operation: "add", flip: false };

  it("閉じた曲線は、それだけで押し出せる面になる", () => {
    const sk = splineSketch(ring(10, 6), true);
    const { regions, openChains } = findProfiles(sk);
    expect(regions).toHaveLength(1);
    expect(openChains).toBe(0);
    const out = rebuild(docWith(sk, extrude), gcs);
    expect(out.statuses.every((s) => s.ok)).toBe(true);
    // 円の上の6点を通る曲線なので、体積は 半径10の円柱(5mm)に近い
    expect(measureVolume(out.body!)).toBeCloseTo(Math.PI * 100 * 5, -2);
  });

  it("閉じていない曲線と線で かこんだ形も押し出せる(線と曲線のはしは同じ点)", () => {
    const sk = splineSketch([[0, 0], [10, 8], [20, 0]], false);
    const [a, , c] = sk.entities.filter((e) => e.type === "point").map((e) => e.id);
    sk.entities.push({ id: "l1", type: "line", p1: c, p2: a });
    expect(findProfiles(sk).regions).toHaveLength(1);
    expect(checkSketch(sk).looseEnds).toHaveLength(0);
    const out = rebuild(docWith(sk, extrude), gcs);
    expect(out.statuses.every((s) => s.ok)).toBe(true);
  });

  it("閉じていない曲線だけなら、はしが「閉じていない」と出る", () => {
    const issues = checkSketch(splineSketch([[0, 0], [10, 8], [20, 0]], false));
    expect(issues.looseEnds).toHaveLength(2);
    expect(issues.openCurves).toHaveLength(1);
  });

  it("曲線の形を回転させて、つぼのような立体にできる", () => {
    // y 軸(たての軸)の右側に、底・曲線のふち・上・軸の線で かこむ形
    const sk = splineSketch([[8, 0], [12, 10], [6, 20], [9, 30]], false);
    const ids = sk.entities.filter((e) => e.type === "point").map((e) => e.id);
    sk.entities.push(
      { id: "p0", type: "point", x: 0, y: 0 },
      { id: "p1", type: "point", x: 0, y: 30 },
      { id: "l1", type: "line", p1: ids[3], p2: "p1" },
      { id: "l2", type: "line", p1: "p1", p2: "p0" },
      { id: "l3", type: "line", p1: "p0", p2: ids[0] },
    );
    const revolve: RevolveFeature = { id: "rv1", type: "revolve", name: "回転1", sketchId: "sk1", axis: { kind: "y" }, angle: 360, operation: "add", flip: false };
    const out = rebuild(docWith(sk, revolve), gcs);
    expect(out.statuses.every((s) => s.ok)).toBe(true);
    expect(out.body!.boundingBox.bounds[1][1]).toBeCloseTo(30, 3);
  });

  it("曲線の とちゅうの点を けすと、その点だけ曲線から外れる", () => {
    const sk = splineSketch([[0, 0], [10, 8], [20, 0], [30, 8]], false);
    const ids = sk.entities.filter((e) => e.type === "point").map((e) => e.id);
    const after = deleteItems(sk, [ids[1]]);
    const sp = after.entities.find((e) => e.type === "spline");
    expect(sp?.type === "spline" && sp.points).toEqual([ids[0], ids[2], ids[3]]);
    // 点が足りなくなったら曲線も けす
    const gone = deleteItems(after, [ids[0], ids[2]]);
    expect(gone.entities.some((e) => e.type === "spline")).toBe(false);
  });
});
