// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 部品表と木取り図(2026-12-12 追加)。
// 技術科の「材料と加工」で、本立てなどの板の部品を、市販の板(例 1820×210×15)から どう切り出すかを考える。
// - 部品表: 部品の名前・長さ・はば・あつさ・数
// - 木取り図: 板の上に部品をならべた図(木目は板の長さの向き。部品の長さも木目にそろえる)
// ならべ方は「先に板を横に切り(長さで区切る)、その中で たてに切る(はばで区切る)」順にする。
// のこぎりで切る順と同じで、中学生が実際に切りやすい。いちばんよい並べ方とは限らない。

import type { Vec3 } from "../doc/types";
import { escapeXml } from "../util/xml";
import { JA_FONT_FAMILY } from "../util/jaFont";

/** 部品(同じ大きさのものは count でまとめる) */
export interface CutPart {
  id: string;
  name: string;
  /** 長さ(木目の向き)・はば・あつさ(mm) */
  length: number;
  width: number;
  thickness: number;
  count: number;
}

/** 市販の板(材料) */
export interface Stock {
  length: number;
  width: number;
  thickness: number;
}

export interface CutList {
  stock: Stock;
  /** のこぎりの ひき しろ(切ると なくなる はば mm) */
  kerf: number;
  parts: CutPart[];
}

/** はじめの値: ホームセンターでよく売っている板(1820×210×15)、のこぎりの ひき しろ 2mm */
export function defaultCutList(): CutList {
  return { stock: { length: 1820, width: 210, thickness: 15 }, kerf: 2, parts: [] };
}

/** 板の上に置いた部品の1まい */
export interface Placed {
  part: CutPart;
  /** 板の左下からの位置(mm)。x が長さの向き、y が はばの向き */
  x: number;
  y: number;
}

export interface Layout {
  /** 板ごとの、置いた部品 */
  boards: Placed[][];
  /** 板に入らない部品(大きすぎる・あつさがちがう) */
  misfit: { part: CutPart; reason: string }[];
  /** 使う板の面積に対する、部品の面積のわりあい(0〜1) */
  yieldRate: number;
}

/** 区切り(板を横に切った1つ分)。長さは いちばん長い部品で決まり、その中に部品を たてにつむ */
interface Column {
  x: number;
  length: number;
  usedWidth: number;
  items: Placed[];
}

/**
 * 部品を板にならべる。
 * 1. 部品を長い順にならべる
 * 2. 置ける区切り(長さが足り、はばが のこっている)があれば そこに、なければ新しい区切りを作る
 * 3. 板の長さが足りなければ、次の板へ
 */
export function layoutCutList(list: CutList): Layout {
  const { stock, kerf } = list;
  const misfit: Layout["misfit"] = [];
  const pieces: CutPart[] = [];
  for (const p of list.parts) {
    if (Math.abs(p.thickness - stock.thickness) > 0.01) misfit.push({ part: p, reason: `あつさが板(${stock.thickness}mm)とちがいます` });
    else if (p.length > stock.length || p.width > stock.width) misfit.push({ part: p, reason: "板より大きいので入りません" });
    else for (let i = 0; i < Math.max(0, Math.round(p.count)); i++) pieces.push(p);
  }
  pieces.sort((a, b) => b.length - a.length || b.width - a.width);

  const boards: Column[][] = [];
  for (const p of pieces) {
    let placed = false;
    for (const cols of boards) {
      const col = cols.find((c) => c.length >= p.length && c.usedWidth + (c.items.length ? kerf : 0) + p.width <= stock.width);
      if (col) {
        const y = col.usedWidth + (col.items.length ? kerf : 0);
        col.items.push({ part: p, x: col.x, y });
        col.usedWidth = y + p.width;
        placed = true;
        break;
      }
      const last = cols[cols.length - 1];
      const x = last ? last.x + last.length + kerf : 0;
      if (x + p.length <= stock.length) {
        cols.push({ x, length: p.length, usedWidth: p.width, items: [{ part: p, x, y: 0 }] });
        placed = true;
        break;
      }
    }
    if (!placed) boards.push([{ x: 0, length: p.length, usedWidth: p.width, items: [{ part: p, x: 0, y: 0 }] }]);
  }
  const partArea = pieces.reduce((s, p) => s + p.length * p.width, 0);
  const stockArea = boards.length * stock.length * stock.width;
  return { boards: boards.map((cols) => cols.flatMap((c) => c.items)), misfit, yieldRate: stockArea ? partArea / stockArea : 0 };
}

/**
 * 立体の板の候補(kernel/rebuild.ts の BoardPiece)から部品表を作る。
 * 名前と大きさ(0.1mm まで)が同じものは1行にまとめて数をふやす。
 */
export function partsFromBoards(boards: { name: string; size: Vec3 | [number, number, number] }[]): CutPart[] {
  const out: CutPart[] = [];
  const r = (v: number) => Math.round(v * 10) / 10;
  for (const b of boards) {
    const [t, w, l] = b.size.map(r);
    const same = out.find((p) => p.name === b.name && p.length === l && p.width === w && p.thickness === t);
    if (same) same.count++;
    else out.push({ id: `p${out.length + 1}`, name: b.name, length: l, width: w, thickness: t, count: 1 });
  }
  return out;
}

// ---- 図(SVG)----

/** 部品ごとの色(白黒で印刷しても区別できるよう、うすい色にして名前も書く) */
const COLORS = ["#cfe8dc", "#f6dfb5", "#d6e2f5", "#f3d0cf", "#e2d8f0", "#e9edc4", "#d2ecef", "#f0dccb"];

/** 部品表と木取り図の SVG(A4 よこ 297×210mm の比率。単位は mm) */
export function cutListSvg(list: CutList, layout: Layout, title: string, author: string): string {
  const W = 297;
  const H = 210;
  const M = 10;
  const colorOf = new Map(list.parts.map((p, i) => [p.id, COLORS[i % COLORS.length]]));
  const t = (x: number, y: number, s: string, size = 3.5, anchor = "start", weight = 400) =>
    `<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" font-size="${size}" text-anchor="${anchor}" font-weight="${weight}">${escapeXml(s)}</text>`;
  const out: string[] = [];
  out.push(t(M, M + 5, `部品表と木取り図 「${title}」`, 6, "start", 700));
  if (author) out.push(t(W - M, M + 5, author, 4, "end"));

  // 部品表
  let y = M + 14;
  const cols = [M, M + 8, M + 58, M + 80, M + 100, M + 118];
  const heads = ["", "部品の名前", "長さ", "はば", "あつさ", "数"];
  heads.forEach((h, i) => out.push(t(cols[i], y, h, 3.5, "start", 700)));
  out.push(`<line x1="${M}" y1="${y + 1.5}" x2="${M + 130}" y2="${y + 1.5}" stroke="#14201b" stroke-width="0.3"/>`);
  for (const p of list.parts) {
    y += 5.5;
    out.push(`<rect x="${M}" y="${y - 3.5}" width="5" height="4" fill="${colorOf.get(p.id)}" stroke="#14201b" stroke-width="0.2"/>`);
    out.push(t(cols[1], y, p.name), t(cols[2], y, `${p.length}`), t(cols[3], y, `${p.width}`), t(cols[4], y, `${p.thickness}`), t(cols[5], y, `${p.count}`));
  }
  y += 7;
  const s = list.stock;
  out.push(t(M, y, `材料: 板 ${s.length}×${s.width}×${s.thickness} mm を ${layout.boards.length} まい(のこぎりの ひき しろ ${list.kerf} mm)・使うわりあい ${Math.round(layout.yieldRate * 100)}%`, 3.5));
  for (const m of layout.misfit) {
    y += 5;
    out.push(`<text x="${M}" y="${y}" font-size="3.5" fill="#b42318">${escapeXml(`入らない部品: ${m.part.name}(${m.reason})`)}</text>`);
  }

  // 木取り図: 板を はばいっぱいに横長にかく
  y += 8;
  const scale = (W - 2 * M) / s.length;
  const bh = s.width * scale;
  layout.boards.forEach((items, i) => {
    out.push(t(M, y + 3.5, `板 ${i + 1}`, 3.5, "start", 700));
    const by = y + 5;
    out.push(`<rect x="${M}" y="${by}" width="${(s.length * scale).toFixed(2)}" height="${bh.toFixed(2)}" fill="#fbf7ef" stroke="#14201b" stroke-width="0.4"/>`);
    // 木目(板の長さの向きに、うすい線)
    for (let k = 1; k < 4; k++) out.push(`<line x1="${M}" y1="${(by + (bh * k) / 4).toFixed(2)}" x2="${(M + s.length * scale).toFixed(2)}" y2="${(by + (bh * k) / 4).toFixed(2)}" stroke="#e3d6bd" stroke-width="0.2"/>`);
    for (const it of items) {
      const x = M + it.x * scale;
      const yy = by + bh - (it.y + it.part.width) * scale;
      const w = it.part.length * scale;
      const h = it.part.width * scale;
      out.push(`<rect x="${x.toFixed(2)}" y="${yy.toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${colorOf.get(it.part.id)}" stroke="#14201b" stroke-width="0.3"/>`);
      const fs = Math.min(3.2, h * 0.4, w / Math.max(4, it.part.name.length + 4));
      out.push(t(x + w / 2, yy + h / 2, it.part.name, fs, "middle"), t(x + w / 2, yy + h / 2 + fs * 1.1, `${it.part.length}×${it.part.width}`, fs * 0.85, "middle"));
    }
    y = by + bh + 6;
  });
  out.push(t(M, Math.min(H - 4, y + 2), "木目は板の長さの向き。先に横に切ってから、たてに切ります。", 3));
  const height = Math.max(H, y + 8);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${height}mm" viewBox="0 0 ${W} ${height}" xml:lang="ja" font-family="${JA_FONT_FAMILY}"><rect width="${W}" height="${height}" fill="#fff"/>${out.join("")}</svg>`;
}
