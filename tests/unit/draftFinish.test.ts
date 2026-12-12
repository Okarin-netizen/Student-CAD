// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の「しあげる」(2026-12-12 追加、2D-3): 寸法・斜線・面積・DXF の読みこみ・3D へ送る

import { describe, expect, it } from "vitest";
import { annotationParts, autoDimMode, dimValue, hatchSegments } from "../../src/draft/annotate";
import { addShapes, makeArc, makeCircle, makeLine, makeRect, makeText } from "../../src/draft/edit";
import { draftFromDxf, decodeDxfText, parseDxfShapes } from "../../src/draft/dxfImport";
import { draftToDXF, draftToSVG } from "../../src/draft/exportDraft";
import { regionArea, regionAt } from "../../src/draft/regions";
import { draftToSketch } from "../../src/draft/to3d";
import { newDraft, type DraftDim } from "../../src/draft/types";
import { findProfiles } from "../../src/sketch/profiles";

const dim = (a: [number, number], b: [number, number], at: [number, number], mode: DraftDim["mode"]): DraftDim => ({ id: "d", type: "dim", kind: "thin", a, b, at, mode });

describe("寸法", () => {
  it("置く所で 横・縦・ななめ が決まる", () => {
    expect(autoDimMode([0, 0], [40, 30], [20, 50])).toBe("h");
    expect(autoDimMode([0, 0], [40, 30], [60, 15])).toBe("v");
    expect(autoDimMode([0, 0], [40, 30], [50, 50])).toBe("aligned");
  });

  it("数字は 横・縦・ななめ の長さ", () => {
    expect(dimValue(dim([0, 0], [40, 30], [0, 0], "h"))).toBe(40);
    expect(dimValue(dim([0, 0], [40, 30], [0, 0], "v"))).toBe(30);
    expect(dimValue(dim([0, 0], [40, 30], [0, 0], "aligned"))).toBe(50);
  });

  it("寸法線・補助線2本・矢印2つ・数字1つ。数字は寸法線のまん中", () => {
    const p = annotationParts(dim([0, 0], [40, 0], [20, 15], "h"), 1)!;
    expect(p.lines).toHaveLength(3);
    expect(p.arrows).toHaveLength(2);
    expect(p.texts[0].text).toBe("40");
    expect(p.texts[0].at[0]).toBeCloseTo(20);
    expect(p.texts[0].at[1]).toBeGreaterThan(15);
  });

  it("直径は φ、半径は R", () => {
    const d = annotationParts({ id: "c", type: "dia", kind: "thin", c: [0, 0], r: 10, at: [30, 30], radius: false }, 1)!;
    expect(d.texts[0].text).toBe("φ20");
    const r = annotationParts({ id: "c", type: "dia", kind: "thin", c: [0, 0], r: 10, at: [3, 3], radius: true }, 1)!;
    expect(r.texts[0].text).toBe("R10");
  });
});

describe("かこまれた所・斜線・面積", () => {
  const shapes = [...makeRect([0, 0], [100, 50], "thick"), makeCircle([50, 25], 10, "thick")!];

  it("長方形の中の、円の外をタップすると、円が穴になる", () => {
    const r = regionAt([10, 10], shapes)!;
    expect(r).not.toBeNull();
    expect(r.holes).toHaveLength(1);
    expect(regionArea(r)).toBeCloseTo(5000 - Math.PI * 100, -1);
  });

  it("円の中をタップすると、円だけ", () => {
    const r = regionAt([50, 25], shapes)!;
    expect(regionArea(r)).toBeCloseTo(Math.PI * 100, -1);
    expect(r.holes).toHaveLength(0);
  });

  it("かこまれていない所は null(すき間がある三角も)", () => {
    expect(regionAt([200, 200], shapes)).toBeNull();
    const open = [makeLine([0, 0], [10, 0], "thick")!, makeLine([10, 0], [5, 8], "thick")!, makeLine([5, 8], [0.5, 0.8], "thick")!];
    expect(regionAt([5, 3], open)).toBeNull();
  });

  it("交わる線で区切られた形もさがせる(十字で4つに分けた正方形)", () => {
    const sq = [...makeRect([0, 0], [20, 20], "thick"), makeLine([10, -5], [10, 25], "thin")!, makeLine([-5, 10], [25, 10], "thin")!];
    expect(regionArea(regionAt([5, 5], sq)!)).toBeCloseTo(100);
  });

  it("斜線は形の中だけ、穴はよける", () => {
    const segs = hatchSegments(
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      0,
      2,
    );
    expect(segs.length).toBeGreaterThanOrEqual(5);
    for (const [a, b] of segs) {
      expect(Math.min(a[0], b[0])).toBeGreaterThanOrEqual(-1e-9);
      expect(Math.max(a[0], b[0])).toBeLessThanOrEqual(10 + 1e-9);
    }
    const withHole = hatchSegments(
      [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ],
      0,
      2,
      [
        [
          [4, 4],
          [6, 4],
          [6, 6],
          [4, 6],
        ],
      ],
    );
    expect(withHole.length).toBeGreaterThan(segs.length); // 穴のある段は2本に分かれる
  });
});

describe("書き出し(寸法・表題欄)", () => {
  const d = addShapes(newDraft("板", "landscape", { paper: 1, real: 2 }), [makeLine([0, 0], [100, 0], "thick"), dim([0, 0], [100, 0], [50, 20], "h")]);
  it("SVG に寸法の数字と表題欄が入る", () => {
    const svg = draftToSVG(d, { author: "1234 技術 太郎", date: "2026/12/12" });
    expect(svg).toContain(">100<");
    expect(svg).toContain("尺度 1:2");
    expect(svg).toContain("1234 技術 太郎");
    expect(svg).toContain("<polygon"); // 矢印
  });
  it("DXF は寸法を DIMENSION の画層に、表題欄は FRAME に", () => {
    const dxf = draftToDXF(d, true, { author: "A" });
    expect(dxf).toContain("DIMENSION");
    expect(dxf).toContain("\\U+5C3A"); // 「尺」
  });
});

describe("DXF の読みこみ", () => {
  it("書き出した DXF を読みもどすと、線・円・円弧・文字が もどる(わく・表題欄は読まない)", () => {
    const src = addShapes(newDraft("t"), [
      ...makeRect([0, 0], [40, 20], "thick"),
      makeCircle([20, 10], 5, "hidden"),
      makeArc([0, 0], [10, 0], [0, 10], "center"),
      makeText([0, 30], "側板", 5),
    ]);
    const { shapes, skipped } = parseDxfShapes(draftToDXF(src));
    expect(skipped).toBe(0);
    expect(shapes.filter((s) => s.type === "line")).toHaveLength(4);
    expect(shapes.find((s) => s.type === "circle")!.kind).toBe("hidden");
    expect(shapes.find((s) => s.type === "arc")!.kind).toBe("center");
    expect(shapes.find((s) => s.type === "text")).toMatchObject({ text: "側板" });
  });

  it("LWPOLYLINE(閉じた)を線にし、大きい形は縮尺を小さくして用紙に入れる", () => {
    const dxf = ["0", "SECTION", "2", "ENTITIES", "0", "LWPOLYLINE", "8", "0", "90", "4", "70", "1", "10", "0", "20", "0", "10", "900", "20", "0", "10", "900", "20", "450", "10", "0", "20", "450", "0", "ENDSEC", "0", "EOF"].join("\n");
    const { doc } = draftFromDxf(dxf, "机");
    expect(doc.shapes).toHaveLength(4);
    expect(doc.scale).toEqual({ paper: 1, real: 5 });
  });

  it("日本語と MTEXT の書式", () => {
    expect(decodeDxfText("\\U+6280\\U+8853")).toBe("技術");
    expect(decodeDxfText("{\\fArial;ABC}\\PDEF")).toBe("ABC DEF");
  });
});

describe("3D へ送る", () => {
  it("長方形と円の穴が、閉じた形として 3D の絵になる(中心が原点)", () => {
    const sk = draftToSketch([...makeRect([100, 100], [140, 120], "thick"), makeCircle([120, 110], 4, "thick")!, makeLine([0, 0], [1, 1], "center")!])!;
    // 点は 4つ(長方形の角)+ 円の中心。中心線は送らない
    expect(sk.entities.filter((e) => e.type === "point")).toHaveLength(5);
    const prof = findProfiles({ entities: sk.entities, constraints: [] });
    expect(prof.regions).toHaveLength(1);
    expect(prof.regions[0].holes).toHaveLength(1);
    const c = sk.entities.find((e) => e.type === "circle")!;
    const center = sk.entities.find((e) => e.type === "point" && e.id === (c as { c: string }).c) as { x: number; y: number };
    expect(center.x).toBeCloseTo(0);
    expect(center.y).toBeCloseTo(0);
  });
});
