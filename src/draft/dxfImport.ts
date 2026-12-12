// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// DXF を読んで 2D の図面にする。2026-12-12 追加(2D-3)。
// おかだ さんがカードで「Jw_cad とは DXF だけでやりとりする」を選んだので、.jww ではなく DXF を読む。
// 読むもの: LINE・CIRCLE・ARC・LWPOLYLINE・POLYLINE(VERTEX)・TEXT・MTEXT。ふくらみ(bulge)は まっすぐにする。
// 寸法(DIMENSION)・ブロック(INSERT)・ハッチは読まない(数を数えて知らせる)。
//
// 線の種類は、線種の名前(DASHED・CENTER など)か、画層の名前(Student-CAD が書き出した THIN・HIDDEN・CENTER)で決める。

import { newId } from "../doc/ids";
import { shapesBounds } from "./geometry";
import { moveShapes } from "./modify";
import { FRAME_MARGIN, SCALES, newDraft, paperSize, scaleFactor, type DraftDoc, type DraftScale, type DraftShape, type LineKind, type PaperOrientation, type Vec2 } from "./types";

/** 読めなかったもの(知らせるため) */
export interface DxfImportResult {
  doc: DraftDoc;
  skipped: number;
}

/** 「コード・値」の組に分ける */
function pairs(text: string): [number, string][] {
  const lines = text.split(/\r\n|\r|\n/);
  const out: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    if (!Number.isFinite(code)) {
      i -= 1; // ずれていたら1行もどす
      continue;
    }
    out.push([code, lines[i + 1].trim()]);
  }
  return out;
}

/** \U+XXXX(R12 の日本語)と MTEXT の書式をふつうの文字にする */
export function decodeDxfText(s: string): string {
  return s
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\P/g, " ")
    .replace(/\\[A-Za-z][^;]*;/g, "")
    .replace(/[{}]/g, "")
    .replace(/%%[cC]/g, "φ")
    .replace(/%%[dD]/g, "°");
}

/** 線種・画層の名前から線の種類を決める */
function kindOf(ltype: string, layer: string): LineKind {
  const t = `${ltype} ${layer}`.toUpperCase();
  if (/CENTER|CHAIN|DASHDOT|一点/.test(t)) return "center";
  if (/HIDDEN|DASH|DOT|破線|点線/.test(t)) return "hidden";
  if (/THIN|DIM|HATCH|細/.test(t)) return "thin";
  return "thick";
}

interface Entity {
  type: string;
  g: [number, string][];
}

/** ENTITIES の中を、図形ごとに分ける */
function entities(p: [number, string][]): { list: Entity[]; layerLtype: Map<string, string> } {
  const layerLtype = new Map<string, string>();
  const list: Entity[] = [];
  let section = "";
  let cur: Entity | null = null;
  let layerName: string | null = null;
  for (let i = 0; i < p.length; i++) {
    const [c, v] = p[i];
    if (c === 0 && v === "SECTION") {
      section = p[i + 1]?.[0] === 2 ? p[i + 1][1] : "";
      continue;
    }
    if (c === 0 && v === "ENDSEC") {
      if (cur) list.push(cur);
      cur = null;
      section = "";
      continue;
    }
    if (section === "TABLES") {
      if (c === 0) layerName = v === "LAYER" ? "" : null;
      else if (layerName !== null && c === 2) layerName = v;
      else if (layerName && c === 6) layerLtype.set(layerName, v);
      continue;
    }
    if (section !== "ENTITIES") continue;
    if (c === 0) {
      if (cur) list.push(cur);
      cur = { type: v, g: [] };
    } else cur?.g.push([c, v]);
  }
  if (cur) list.push(cur);
  return { list, layerLtype };
}

const num = (e: Entity, code: number, def = 0) => {
  const f = e.g.find(([c]) => c === code);
  return f ? Number(f[1]) : def;
};
const str = (e: Entity, code: number) => e.g.find(([c]) => c === code)?.[1] ?? "";
const all = (e: Entity, code: number) => e.g.filter(([c]) => c === code).map(([, v]) => Number(v));

/** DXF の文字列から図形を作る(座標は DXF のまま=実物の mm とみなす) */
export function parseDxfShapes(text: string): { shapes: DraftShape[]; skipped: number } {
  const { list, layerLtype } = entities(pairs(text));
  const shapes: DraftShape[] = [];
  let skipped = 0;
  let poly: { pts: Vec2[]; closed: boolean; kind: LineKind } | null = null;
  const lines = (pts: Vec2[], closed: boolean, kind: LineKind) => {
    const n = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-9) shapes.push({ id: newId("dl"), type: "line", kind, a, b });
    }
  };
  for (const e of list) {
    const layer = str(e, 8);
    if (layer.toUpperCase() === "FRAME") continue; // Student-CAD が書き出した わく・表題欄は読まない
    const kind = kindOf(str(e, 6) || layerLtype.get(layer) || "", layer);
    switch (e.type) {
      case "LINE":
        lines([[num(e, 10), num(e, 20)], [num(e, 11), num(e, 21)]], false, kind);
        break;
      case "CIRCLE":
        if (num(e, 40) > 0) shapes.push({ id: newId("dc"), type: "circle", kind, c: [num(e, 10), num(e, 20)], r: num(e, 40) });
        break;
      case "ARC":
        if (num(e, 40) > 0)
          shapes.push({ id: newId("da"), type: "arc", kind, c: [num(e, 10), num(e, 20)], r: num(e, 40), a0: (num(e, 50) * Math.PI) / 180, a1: (num(e, 51) * Math.PI) / 180 });
        break;
      case "LWPOLYLINE": {
        const xs = all(e, 10);
        const ys = all(e, 20);
        lines(
          xs.map((x, i) => [x, ys[i] ?? 0] as Vec2),
          (num(e, 70) & 1) === 1,
          kind,
        );
        break;
      }
      case "POLYLINE":
        poly = { pts: [], closed: (num(e, 70) & 1) === 1, kind };
        break;
      case "VERTEX":
        poly?.pts.push([num(e, 10), num(e, 20)]);
        break;
      case "SEQEND":
        if (poly) lines(poly.pts, poly.closed, poly.kind);
        poly = null;
        break;
      case "TEXT":
      case "MTEXT": {
        const t = decodeDxfText(e.g.filter(([c]) => c === 1 || c === 3).map(([, v]) => v).join(""));
        if (t.trim() && num(e, 40) > 0) shapes.push({ id: newId("dt"), type: "text", kind: "thin", at: [num(e, 10), num(e, 20)], text: t, size: num(e, 40) });
        break;
      }
      default:
        skipped++;
    }
  }
  return { shapes, skipped };
}

/**
 * DXF から新しい図面を作る。
 * 形が用紙のわくに入る いちばん大きい縮尺をえらび、わくのまん中に動かす。
 * 文字の高さは DXF では実物の mm なので、えらんだ縮尺で用紙の mm にする。
 */
export function draftFromDxf(text: string, name: string): DxfImportResult {
  const { shapes, skipped } = parseDxfShapes(text);
  const bb = shapesBounds(shapes);
  const size: Vec2 = bb ? [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1]] : [0, 0];
  const orientation: PaperOrientation = size[1] > size[0] ? "portrait" : "landscape";
  const p = paperSize(orientation);
  const room: Vec2 = [p.width - 2 * FRAME_MARGIN - 10, p.height - 2 * FRAME_MARGIN - 30];
  const fits = (s: DraftScale) => size[0] * scaleFactor(s) <= room[0] && size[1] * scaleFactor(s) <= room[1];
  const scale = SCALES.find(fits) ?? SCALES[SCALES.length - 1];
  const doc = newDraft(name, orientation, scale);
  if (!bb) return { doc, skipped };
  const f = scaleFactor(scale);
  // わくのまん中に(表題欄の分、少し上に)
  const center: Vec2 = [p.width / 2 / f, (p.height / 2 + 8) / f];
  const moved = moveShapes(shapes, [center[0] - (bb.min[0] + bb.max[0]) / 2, center[1] - (bb.min[1] + bb.max[1]) / 2]);
  return { doc: { ...doc, shapes: moved.map((s) => (s.type === "text" ? { ...s, size: s.size * f } : s)) }, skipped };
}
