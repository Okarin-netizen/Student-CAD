// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 作品について(材料と見た目・作品メモ)の単体テスト。2026-12-12 追加。

import { describe, expect, it } from "vitest";
import { LOOKS, lookOf } from "../../src/doc/looks";
import { reportHTML } from "../../src/export/submission";
import { emptyDocument, type CadDocument, type LookId } from "../../src/doc/types";
import { boxUv } from "../../src/app/lookMaterial";

const student = { studentId: "2312", name: "技術 太郎" };
const meta = { createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", activeSeconds: 600 };

describe("材料と見た目", () => {
  it("えらんでいない・知らない見た目は、白い紙(いままでの見た目)", () => {
    expect(lookOf(undefined).id).toBe("paper");
    expect(lookOf("gold" as LookId).id).toBe("paper");
    expect(LOOKS[0].material).toBe("");
  });

  it("見た目の名前はかさならず、材料の名前は白い紙のほかは入っている", () => {
    expect(new Set(LOOKS.map((l) => l.id)).size).toBe(LOOKS.length);
    for (const l of LOOKS.slice(1)) expect(l.material).not.toBe("");
    expect(lookOf("acrylic").opacity).toBeLessThan(1);
  });

  it("木目の UV は面の向きで投影の軸を変える(上の面は x・y、右の面は y・z)", () => {
    const pos = [10, 20, 30, 10, 20, 30];
    const nor = [0, 0, 1, 1, 0, 0];
    const uv = Array.from(boxUv(pos, nor)).map((v) => Math.round(v * 120));
    expect(uv).toEqual([10, 20, 20, 30]);
  });
});

describe("作品メモと提出カード", () => {
  it("材料・だれが何に使う・工夫した点が提出カードにのる", () => {
    const doc: CadDocument = { ...emptyDocument("ペン立て"), meta: { ...meta, look: "wood", memo: { use: "弟が机で使う", ideas: "底を広く\nした" } } };
    const html = reportHTML({ doc, student, stl: null, drawingSvg: null, image: null, checks: [], measure: null }, new Date());
    expect(html).toContain("<th>材料</th><td>ヒノキ</td>");
    expect(html).toContain("弟が机で使う");
    expect(html).toContain("底を広く\nした");
  });

  it("メモがない・白い紙のときは、その行を出さない", () => {
    const doc: CadDocument = { ...emptyDocument("名札"), meta };
    const html = reportHTML({ doc, student, stl: null, drawingSvg: null, image: null, checks: [], measure: null }, new Date());
    expect(html).not.toContain("材料");
    expect(html).not.toContain("工夫した点");
  });
});
