// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 先生用の「提出をまとめる」の単体テスト。2026-12-12 追加。

import { describe, expect, it } from "vitest";
import { deflateRawSync } from "node:zlib";
import { makeSubmission } from "../../src/export/submission";
import { summarize, summaryCsv } from "../../src/export/summary";
import { unzip } from "../../src/export/unzip";
import { crc32, makeZip } from "../../src/export/zip";
import { emptyDocument, type CadDocument } from "../../src/doc/types";

const measure = { size: [60, 20, 4] as [number, number, number], volume: 4800 };

function submission(studentId: string, name: string, title: string, when: string, ideas = ""): Uint8Array {
  const doc: CadDocument = {
    ...emptyDocument(title),
    assignment: { title: "名札", instructions: "", checks: [] },
    meta: { createdAt: when, updatedAt: when, activeSeconds: 1500, look: "wood", memo: { use: "", ideas } },
  };
  return makeSubmission({
    doc,
    student: { studentId, name },
    stl: null,
    drawingSvg: null,
    image: "data:image/png;base64,iVBORw0KGgo=",
    checks: [
      { id: "a", label: "はばが 50〜80 mm", ok: true, detail: "" },
      { id: "b", label: "「文字」を使う", ok: false, detail: "" },
    ],
    measure,
    now: new Date(when),
  });
}

/** deflate で圧縮した ZIP(Google ドライブの「まとめてダウンロード」と同じ形)を作る */
function deflatedZip(entries: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.name);
    const packed = new Uint8Array(deflateRawSync(e.data));
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(14, crc32(e.data), true);
    lv.setUint32(18, packed.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(20, packed.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    parts.push(local, packed);
    centrals.push(central);
    offset += local.length + packed.length;
  }
  const size = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...centrals, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

describe("ZIP の読みこみ", () => {
  it("Student-CAD の ZIP(圧縮なし)と deflate の ZIP を読める。フォルダは入れない", async () => {
    const data = new TextEncoder().encode("こんにちは".repeat(50));
    const stored = await unzip(makeZip([{ name: "a.txt", data }]));
    expect(stored.map((f) => f.name)).toEqual(["a.txt"]);
    const deflated = await unzip(deflatedZip([{ name: "2年1組/", data: new Uint8Array() }, { name: "2年1組/b.txt", data }]));
    expect(deflated.map((f) => f.name)).toEqual(["2年1組/b.txt"]);
    expect(new TextDecoder().decode(deflated[0].data)).toBe("こんにちは".repeat(50));
  });

  it("ZIP でないものは例外", async () => {
    await expect(unzip(new TextEncoder().encode("hello"))).rejects.toThrow();
  });
});

describe("提出をまとめる", () => {
  it("提出 ZIP から学籍番号・条件・大きさ・メモ・絵を読み、学籍番号の順にならべる", async () => {
    const r = await summarize([
      { name: "2312_技術太郎_名札.zip", data: submission("2312", "技術 太郎", "名札", "2026-12-10T01:00:00Z", "文字を太く") },
      { name: "2305_技術花子_名札.zip", data: submission("2305", "技術 花子", "名札", "2026-12-10T02:00:00Z") },
    ]);
    expect(r.skipped).toEqual([]);
    expect(r.rows.map((x) => x.studentId)).toEqual(["2305", "2312"]);
    const t = r.rows[1];
    expect(t.name).toBe("技術 太郎");
    expect(t.assignment).toBe("名札");
    expect(t.checks).toEqual([
      { label: "はばが 50〜80 mm", ok: true },
      { label: "「文字」を使う", ok: false },
    ]);
    expect(t.measure?.volume).toBe(4800);
    expect(t.material).toBe("ヒノキ");
    expect(t.ideas).toBe("文字を太く");
    expect(t.image).toMatch(/^data:image\/png;base64,/);
  });

  it("まとめてダウンロードした ZIP(中に生徒の ZIP)を読み、同じ人の提出は新しいものだけ残して回数を数える", async () => {
    const outer = deflatedZip([
      { name: "名札/2312_技術太郎_名札.zip", data: submission("2312", "技術 太郎", "名札", "2026-12-10T01:00:00Z", "1回目") },
      { name: "名札/2312_技術太郎_名札 (1).zip", data: submission("2312", "技術 太郎", "名札", "2026-12-11T01:00:00Z", "2回目") },
      { name: "名札/メモ.txt", data: new TextEncoder().encode("x") },
    ]);
    const r = await summarize([{ name: "名札-20261212.zip", data: outer }, { name: "こわれた.zip", data: new Uint8Array([1, 2, 3]) }]);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0].ideas).toBe("2回目");
    expect(r.rows[0].count).toBe(2);
    expect(r.skipped).toEqual(["こわれた.zip"]);
  });

  it("CSV は BOM つき・CRLF で、「,」や改行をふくむ所は \"\" でかこむ", async () => {
    const r = await summarize([{ name: "a.zip", data: submission("2312", "技術 太郎", "名札", "2026-12-10T01:00:00Z", "底を広く,\n倒れにくく") }]);
    const csv = summaryCsv(r.rows);
    expect(csv.startsWith("﻿学籍番号,氏名,")).toBe(true);
    expect(csv).toContain("\r\n2312,技術 太郎,名札,名札,1 / 2,「文字」を使う,60×20×4,4.8,");
    expect(csv).toContain('"底を広く,\n倒れにくく"');
  });
});
