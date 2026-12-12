// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 部品表と木取り図(drawing/cutList.ts)と、立体からの板の読みこみの単体テスト。2026-12-12 追加。

import { beforeAll, describe, expect, it } from "vitest";
import opencascade from "replicad-opencascadejs";
import { setOC } from "replicad";
import { make_gcs_wrapper, type GcsWrapper } from "@salusoft89/planegcs";
import { cutListSvg, defaultCutList, layoutCutList, partsFromBoards, type CutList } from "../../src/drawing/cutList";
import { rebuild } from "../../src/kernel/rebuild";
import { docWith, rectSketch } from "./fixtures";

let gcs: GcsWrapper;
beforeAll(async () => {
  gcs = await make_gcs_wrapper();
  setOC(await opencascade());
});

/** 本立て: 側板 2・底板 1・天板 1・背板 1 */
function bookshelf(): CutList {
  return {
    ...defaultCutList(),
    parts: [
      { id: "p1", name: "側板", length: 280, width: 200, thickness: 15, count: 2 },
      { id: "p2", name: "底板", length: 400, width: 200, thickness: 15, count: 1 },
      { id: "p3", name: "天板", length: 400, width: 150, thickness: 15, count: 1 },
      { id: "p4", name: "背板", length: 430, width: 60, thickness: 15, count: 1 },
    ],
  };
}

describe("木取り", () => {
  it("1まいの板に、長い順・のこぎりの ひき しろ をあけて ならべる", () => {
    const l = layoutCutList(bookshelf());
    expect(l.boards).toHaveLength(1);
    expect(l.misfit).toEqual([]);
    const placed = l.boards[0];
    expect(placed).toHaveLength(5);
    // いちばん長い背板が左はし。天板(はば150)は背板の区切りには入らないので、次の区切り
    expect(placed[0]).toMatchObject({ x: 0, y: 0 });
    expect(placed[0].part.name).toBe("背板");
    // どれも板の中にあり、重ならない
    for (const a of placed) {
      expect(a.x + a.part.length).toBeLessThanOrEqual(1820);
      expect(a.y + a.part.width).toBeLessThanOrEqual(210);
      for (const b of placed) {
        if (a === b) continue;
        const apart = a.x + a.part.length <= b.x || b.x + b.part.length <= a.x || a.y + a.part.width <= b.y || b.y + b.part.width <= a.y;
        expect(apart).toBe(true);
      }
    }
    // となりの部品の間は 2mm(ひき しろ)
    const xs = [...new Set(placed.map((p) => p.x))].sort((a, b) => a - b);
    expect(xs[1]).toBe(432);
  });

  it("はばの せまい部品は、同じ区切りに たてに つむ", () => {
    const l = layoutCutList({ ...defaultCutList(), parts: [{ id: "a", name: "棚", length: 300, width: 100, thickness: 15, count: 2 }] });
    expect(l.boards[0].map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [0, 102],
    ]);
  });

  it("板に入らない部品・あつさのちがう部品は入れずに知らせ、足りなければ板をふやす", () => {
    const l = layoutCutList({
      ...defaultCutList(),
      parts: [
        { id: "a", name: "長い", length: 2000, width: 100, thickness: 15, count: 1 },
        { id: "b", name: "うすい", length: 100, width: 100, thickness: 9, count: 1 },
        { id: "c", name: "板", length: 900, width: 200, thickness: 15, count: 3 },
      ],
    });
    expect(l.misfit.map((m) => m.part.name)).toEqual(["長い", "うすい"]);
    expect(l.boards).toHaveLength(2);
    expect(l.yieldRate).toBeCloseTo((3 * 900 * 200) / (2 * 1820 * 210), 5);
  });

  it("SVG に部品表・板の数・部品の名前が入る", () => {
    const list = bookshelf();
    const svg = cutListSvg(list, layoutCutList(list), "本立て", "2312 技術 太郎");
    expect(svg.startsWith("<svg")).toBe(true);
    for (const s of ["部品表と木取り図 「本立て」", "2312 技術 太郎", "側板", "板 1820×210×15 mm を 1 まい", "板 1"]) expect(svg).toContain(s);
  });
});

describe("立体から板を読みこむ", () => {
  it("名前と大きさが同じ板は1行にまとめ、あつさ・はば・長さの順にする", () => {
    const parts = partsFromBoards([
      { name: "側板", size: [15, 200, 300] },
      { name: "側板", size: [15, 200, 300.04] },
      { name: "底板", size: [15, 200, 400] },
    ]);
    expect(parts).toEqual([
      { id: "p1", name: "側板", length: 300, width: 200, thickness: 15, count: 2 },
      { id: "p2", name: "底板", length: 400, width: 200, thickness: 15, count: 1 },
    ]);
  });

  it("くっつけた押し出しの1つ1つが板になり、ならべるで写した板も数える。けずった形は入れない", () => {
    const doc = docWith(
      rectSketch(300, 200, 0, "sk1"),
      { id: "ex1", type: "extrude", name: "側板", sketchId: "sk1", distance: 15, operation: "add", flip: false },
      rectSketch(30, 30, 0, "sk2"),
      { id: "ex2", type: "extrude", name: "穴", sketchId: "sk2", distance: 15, operation: "cut", flip: false },
      { id: "pt1", type: "pattern", name: "ならべる", source: "ex1", kind: "linear", axis: "z", flip: false, count: 3, spacing: 100, count2: 1, spacing2: 0, axis2: "x", angle: 360 },
    );
    const out = rebuild(doc, gcs);
    expect(out.statuses.every((s) => s.ok)).toBe(true);
    const sizes = out.boards.map((b) => b.size.map((v) => Math.round(v)));
    expect(out.boards.filter((b) => b.name === "側板")).toHaveLength(1);
    expect(out.boards.filter((b) => b.name === "ならべる")).toHaveLength(2);
    for (const s of sizes) expect(s).toEqual([15, 200, 300]);
  });
});
