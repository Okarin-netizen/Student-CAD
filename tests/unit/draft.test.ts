// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の計算(2026-12-12 追加): 交点・吸いつき・図形を作る・書き出し・ファイルの確かめ

import { describe, expect, it } from "vitest";
import { addShapes, deleteShapes, makeArc, makeCircle, makeLine, makePolygon, makeRect, makeText, pointAtLength, rectCorner, setKind } from "../../src/draft/edit";
import { draftToDXF, draftToSVG } from "../../src/draft/exportDraft";
import { gridPointOnSegment } from "../../src/math/vec";
import { allIntersections, circleCircle, findSnap, intersections, keyPoints, lineCircle, segSeg, straighten } from "../../src/draft/geometry";
import { isDraftDoc, newDraft, paperInWorld, type DraftLine, type Vec2 } from "../../src/draft/types";

const close = (a: Vec2, b: Vec2) => {
  expect(a[0]).toBeCloseTo(b[0], 6);
  expect(a[1]).toBeCloseTo(b[1], 6);
};

describe("交点", () => {
  it("線分どうし: 交わる所を返し、平行・とどかないときは null", () => {
    close(segSeg([0, 0], [10, 10], [0, 10], [10, 0])!, [5, 5]);
    expect(segSeg([0, 0], [10, 0], [0, 1], [10, 1])).toBeNull();
    expect(segSeg([0, 0], [1, 0], [5, -1], [5, 1])).toBeNull();
  });

  it("線分と円: 2つ、接するときは1つ", () => {
    const pts = lineCircle([-10, 0], [10, 0], [0, 0], 5);
    expect(pts).toHaveLength(2);
    close(pts[0], [-5, 0]);
    close(pts[1], [5, 0]);
    expect(lineCircle([-10, 5], [10, 5], [0, 0], 5)).toHaveLength(1);
  });

  it("円と円: 2つ、はなれているときは 0", () => {
    const pts = circleCircle([0, 0], 5, [8, 0], 5);
    expect(pts).toHaveLength(2);
    expect(pts[0][0]).toBeCloseTo(4);
    expect(circleCircle([0, 0], 1, [10, 0], 1)).toHaveLength(0);
  });

  it("円弧は、弧の上にある交点だけ", () => {
    // 上半分の円弧(0°→180°)と横の線 y=-1 は交わらない、y=1 は2つ
    const arc = makeArc([0, 0], [5, 0], [-5, 0], "thick")!;
    expect(intersections(makeLine([-10, -1], [10, -1], "thick")!, arc)).toHaveLength(0);
    expect(intersections(makeLine([-10, 1], [10, 1], "thick")!, arc)).toHaveLength(2);
  });
});

describe("吸いつき", () => {
  const shapes = [makeLine([0, 0], [100, 0], "thick")!, makeLine([50, -50], [50, 50], "thick")!, makeCircle([200, 0], 20, "thin")!];
  const points = [...keyPoints(shapes), ...allIntersections(shapes)];
  const opts = { points, shapes, pointRadius: 3, lineRadius: 1.5, grid: 5 };

  it("近くの はし・まんなか・中心・交点に合う", () => {
    expect(findSnap([1, 1], opts)).toMatchObject({ kind: "end", at: [0, 0] });
    expect(findSnap([51, 1], opts).kind).toMatch(/mid|cross/);
    expect(findSnap([201, 1], opts)).toMatchObject({ kind: "center" });
    expect(findSnap([49, 2], opts).at).toEqual([50, 0]);
  });

  it("点がなければ 線の上、それもなければ 目もり", () => {
    const on = findSnap([30, 1], opts);
    expect(on.kind).toBe("on");
    close(on.at, [30, 0]);
    expect(findSnap([12, 22], opts)).toMatchObject({ kind: "grid", at: [10, 20] });
  });

  it("まっすぐ: 横・縦の近くでは そろえ、「まっすぐ」オンなら必ず横か縦", () => {
    expect(straighten([0, 0], [100, 3], false)).toEqual([100, 0]);
    expect(straighten([0, 0], [100, 40], false)).toEqual([100, 40]);
    expect(straighten([0, 0], [100, 40], true)).toEqual([100, 0]);
    expect(straighten([0, 0], [30, 100], true)).toEqual([0, 100]);
  });
});

describe("図形を作る", () => {
  it("長方形は4本の線、多角形は辺の数の線", () => {
    const rect = makeRect([0, 0], [40, 20], "thick");
    expect(rect).toHaveLength(4);
    const len = rect.reduce((s, l) => s + Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]), 0);
    expect(len).toBeCloseTo(120);
    expect(makePolygon([0, 0], [10, 0], 6, "thick")).toHaveLength(6);
    // つぶれた形は作らない
    expect(makeRect([0, 0], [40, 0], "thick")).toHaveLength(0);
    expect(makeLine([1, 1], [1, 1], "thick")).toBeNull();
  });

  it("数で入れる: 長さは指の向きに、長方形は指のある側に", () => {
    close(pointAtLength([0, 0], [3, 4], 10), [6, 8]);
    close(pointAtLength([0, 0], null, 10), [10, 0]);
    expect(rectCorner([0, 0], [-5, 5], 40, 20)).toEqual([-40, 20]);
  });

  it("けす・線の種類を変える(もとの作品は変えない)", () => {
    const d0 = newDraft();
    const d1 = addShapes(d0, makeRect([0, 0], [10, 10], "thick"));
    expect(d0.shapes).toHaveLength(0);
    const ids = d1.shapes.map((s) => s.id);
    const d2 = setKind(d1, ids.slice(0, 2), "hidden");
    expect(d2.shapes.filter((s) => s.kind === "hidden")).toHaveLength(2);
    expect(deleteShapes(d2, [ids[0]]).shapes).toHaveLength(3);
  });
});

describe("用紙と縮尺", () => {
  it("1:2 なら、用紙におさまる実物の大きさは2倍", () => {
    expect(paperInWorld(newDraft("a", "landscape", { paper: 1, real: 2 }))).toEqual({ width: 594, height: 420 });
    expect(paperInWorld(newDraft("a", "portrait", { paper: 2, real: 1 }))).toEqual({ width: 105, height: 148.5 });
  });
});

describe("書き出し", () => {
  const d = addShapes(newDraft("本立て", "landscape", { paper: 1, real: 2 }), [
    ...makeRect([20, 20], [120, 80], "thick"),
    makeCircle([70, 50], 10, "hidden"),
    makeArc([0, 0], [10, 0], [0, 10], "thin"),
    makeLine([70, 30], [70, 70], "center"),
    makeText([20, 90], "側板", 5),
  ]);

  it("SVG は用紙の mm(1:2 なら半分の大きさ)", () => {
    const svg = draftToSVG(d);
    expect(svg).toContain('viewBox="0 0 297 210"');
    // 実物 (20,20)-(120,20) の線は 用紙の (10, 200)-(60, 200)
    expect(svg).toContain("10,200 60,200");
    expect(svg).toContain('r="5"');
    expect(svg).toContain("stroke-dasharray");
    expect(svg).toContain("側板");
  });

  it("DXF は実物の mm で、線の種類ごとの画層・日本語の文字", () => {
    const dxf = draftToDXF({ ...d, titleBlock: false });
    const lines = dxf.split("\r\n");
    expect(lines.filter((l) => l === "LINE")).toHaveLength(4 + 1 + 4); // 長方形 + 中心線 + わく
    expect(lines.filter((l) => l === "CIRCLE")).toHaveLength(1);
    expect(lines.filter((l) => l === "ARC")).toHaveLength(1);
    expect(dxf).toContain("HIDDEN");
    expect(dxf).toContain("CENTER");
    expect(dxf).toContain("\\U+5074"); // 「側」
    // 半径は実物のまま 10
    const i = lines.indexOf("CIRCLE");
    expect(lines.slice(i, i + 12)).toContain("10");
    expect(lines.at(-2)).toBe("EOF");
  });
});

describe("ファイルの確かめ", () => {
  it("正しい図面は通し、こわれた図面は通さない", () => {
    const d = addShapes(newDraft(), [makeLine([0, 0], [1, 1], "thick")]);
    expect(isDraftDoc(JSON.parse(JSON.stringify(d)))).toBe(true);
    expect(isDraftDoc({ ...d, shapes: [{ id: "x", type: "line", kind: "thick", a: [0, 0] }] })).toBe(false);
    expect(isDraftDoc({ ...d, scale: { paper: 0, real: 1 } })).toBe(false);
    expect(isDraftDoc({ ...d, shapes: [{ ...(d.shapes[0] as DraftLine), kind: "red" }] })).toBe(false);
    expect(isDraftDoc({ format: "student-cad", features: [] })).toBe(false);
  });
});

// 2026-12-22: 線の上でも、きりのいい座標に吸いつく
describe("線の上の吸いつき(きりのいい座標)", () => {
  const line = { id: "l", type: "line", kind: "outline", a: [0, 0], b: [100, 37] } as any;
  const opts = { points: [], shapes: [line], pointRadius: 3, lineRadius: 4, grid: 10 };
  it("ななめの線の上でも、x か y が目もりになり、線からははずれない", () => {
    const s = findSnap([41, 16], opts);
    expect(s.kind).toBe("on");
    const [x, y] = s.at;
    expect(Number.isInteger(x / 10) || Number.isInteger(y / 10)).toBe(true);
    expect(Math.abs(y - (x * 37) / 100)).toBeLessThan(1e-9);
  });
  it("横の線では x が目もりになる", () => {
    const h = { ...line, b: [100, 0] };
    expect(findSnap([33, 1], { ...opts, shapes: [h] }).at).toEqual([30, 0]);
  });
  it("円の上でも、円からははずれない", () => {
    const c = { id: "c", type: "circle", kind: "outline", c: [0, 0], r: 25 } as any;
    const s = findSnap([18, 18], { ...opts, shapes: [c] });
    expect(Math.hypot(s.at[0], s.at[1])).toBeCloseTo(25, 9);
    expect(s.at.some((v) => Math.abs(v / 10 - Math.round(v / 10)) < 1e-9)).toBe(true);
  });
});

describe("gridPointOnSegment", () => {
  it("目もりをまたがない短い線では、いちばん近い点", () => {
    expect(gridPointOnSegment([1.2, 1], [1.1, 0], [1.4, 0], 1)).toEqual([1.2, 0]);
  });
  it("たての線では y が目もり", () => {
    expect(gridPointOnSegment([3.4, 12.2], [3.3, 0], [3.3, 50], 5)).toEqual([3.3, 10]);
  });
});
