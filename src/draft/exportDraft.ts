// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図を SVG(印刷・PDF と同じ見た目)と DXF(Jw_cad などほかの CAD で開く)にする。2026-12-12 追加。
// - SVG は用紙の mm(縮尺をかけたあと)。印刷するとそのままの大きさになる
// - DXF は実物の mm(縮尺をかける前)。CAD では実物の大きさでかくのがふつうなので、Jw_cad でも寸法が合う

import { dxfText } from "../drawing/sheet";
import { escapeXml } from "../util/xml";
import { annotationParts, type AnnoParts } from "./annotate";
import { arcPoints, normAngle, splineShapePoints } from "./geometry";
import { splineSvgPath } from "../math/spline";
import { FRAME_MARGIN, paperSize, scaleFactor, scaleLabel, type DraftDoc, type LineKind, type Vec2 } from "./types";
import { JA_FONT_FAMILY } from "../util/jaFont";

/** 線の太さ(用紙の mm)と点線のかたち。JIS の 太線 0.5・細線 0.25 にそろえる */
export const LINE_STYLE: Record<LineKind, { width: number; dash?: string }> = {
  thick: { width: 0.5 },
  thin: { width: 0.25 },
  hidden: { width: 0.35, dash: "3 1" },
  center: { width: 0.25, dash: "8 1.2 1.2 1.2" },
};

/** 画面・ボタンに出す線の種類の名前 */
export const KIND_LABEL: Record<LineKind, { name: string; use: string }> = {
  thick: { name: "太い線", use: "見える形(外形線)" },
  thin: { name: "細い線", use: "寸法・補助の線" },
  hidden: { name: "かくれ線", use: "見えない所(破線)" },
  center: { name: "中心線", use: "穴や円の中心(一点鎖線)" },
};

const FONT = JA_FONT_FAMILY;
const n2 = (v: number) => String(Math.round(v * 100) / 100);

/** 表題欄に入れること */
export interface TitleInfo {
  /** 学籍番号・氏名(なければ空) */
  author?: string;
  /** 日付(例 2026/12/12) */
  date?: string;
}

/** 表題欄の大きさ(用紙の mm) */
const TB = { w: 110, h: 21 };

/**
 * 表題欄の線と文字(用紙の mm、左下が (0,0))。わくの右下に置く。
 * | 図面の名前(大きく)           | 縮尺 1:2   |
 * | 学籍番号・氏名                 | 日付       |
 */
export function titleBlockParts(d: DraftDoc, info: TitleInfo): { lines: Vec2[][]; texts: { at: Vec2; text: string; size: number }[] } {
  const { width: W } = paperSize(d.orientation);
  const x1 = W - FRAME_MARGIN;
  const x0 = x1 - TB.w;
  const y0 = FRAME_MARGIN;
  const y1 = y0 + TB.h;
  const ym = y0 + 9;
  const xs = x1 - 34;
  return {
    lines: [
      [[x0, y0], [x0, y1], [x1, y1]],
      [[x0, ym], [x1, ym]],
      [[xs, y0], [xs, y1]],
    ],
    texts: [
      { at: [x0 + 2, ym + 3.4], text: d.name, size: 5 },
      { at: [xs + 2, ym + 3.8], text: `尺度 ${scaleLabel(d.scale)}`, size: 3.5 },
      { at: [x0 + 2, y0 + 3], text: info.author || "学籍番号・氏名", size: 3.5 },
      { at: [xs + 2, y0 + 3], text: info.date ?? "", size: 3.5 },
    ],
  };
}

/** 2D図面を SVG の文字列にする(大きさは用紙の mm) */
export function draftToSVG(d: DraftDoc, info: TitleInfo = {}): string {
  const { width: W, height: H } = paperSize(d.orientation);
  const f = scaleFactor(d.scale);
  /** 実物の点 → 用紙の SVG 座標(SVG は下向きが +y) */
  const P = (p: Vec2) => `${n2(p[0] * f)},${n2(H - p[1] * f)}`;
  /** 用紙の点 → SVG 座標 */
  const Q = (p: Vec2) => `${n2(p[0])},${n2(H - p[1])}`;
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xml:lang="ja" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">`,
    `<rect width="${W}" height="${H}" fill="#fff"/>`,
    // わく(用紙のふちから 10mm)
    `<rect x="${FRAME_MARGIN}" y="${FRAME_MARGIN}" width="${W - 2 * FRAME_MARGIN}" height="${H - 2 * FRAME_MARGIN}" fill="none" stroke="#000" stroke-width="0.7"/>`,
  ];
  const tb = d.titleBlock !== false ? titleBlockParts(d, info) : null;
  if (tb) {
    for (const l of tb.lines) out.push(`<polyline fill="none" stroke="#000" stroke-width="0.5" points="${l.map(Q).join(" ")}"/>`);
    for (const t of tb.texts) out.push(`<text x="${n2(t.at[0])}" y="${n2(H - t.at[1])}" font-size="${t.size}" font-family="${FONT}">${escapeXml(t.text)}</text>`);
  } else {
    out.push(`<text x="${W - FRAME_MARGIN - 2}" y="${H - FRAME_MARGIN - 2}" font-size="3.5" text-anchor="end" font-family="${FONT}">${escapeXml(`${d.name}  ${scaleLabel(d.scale)}`)}</text>`);
  }
  out.push('<g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">');
  const annos: AnnoParts[] = [];
  for (const s of d.shapes) {
    if (s.type === "text") continue;
    const parts = annotationParts(s, f);
    if (parts) {
      annos.push(parts);
      continue;
    }
    const st = LINE_STYLE[s.kind];
    const attr = `stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""}`;
    if (s.type === "line") out.push(`<polyline ${attr} points="${P(s.a)} ${P(s.b)}"/>`);
    else if (s.type === "circle") out.push(`<circle ${attr} cx="${n2(s.c[0] * f)}" cy="${n2(H - s.c[1] * f)}" r="${n2(s.r * f)}"/>`);
    else if (s.type === "arc") out.push(`<polyline ${attr} points="${arcPoints(s.c, s.r, s.a0, s.a1, 96).map(P).join(" ")}"/>`);
    else if (s.type === "spline") out.push(`<path ${attr} d="${splineSvgPath(s.points, s.closed, (p) => [p[0] * f, H - p[1] * f])}"/>`);
  }
  // 寸法・斜線は細い線
  for (const a of annos) for (const l of a.lines) out.push(`<polyline stroke-width="0.25" points="${l.map(P).join(" ")}"/>`);
  out.push("</g>", `<g fill="#000" font-family="${FONT}">`);
  for (const a of annos) {
    for (const t of a.arrows) out.push(`<polygon points="${t.map(P).join(" ")}"/>`);
    for (const t of a.texts) {
      const [x, y] = [n2(t.at[0] * f), n2(H - t.at[1] * f)];
      const rot = t.angle ? ` transform="rotate(${n2(-t.angle)} ${x} ${y})"` : "";
      out.push(`<text x="${x}" y="${y}" font-size="${t.size}" text-anchor="${t.anchor}"${rot}>${escapeXml(t.text)}</text>`);
    }
  }
  for (const s of d.shapes) {
    if (s.type !== "text") continue;
    out.push(`<text x="${n2(s.at[0] * f)}" y="${n2(H - s.at[1] * f)}" font-size="${s.size}">${escapeXml(s.text)}</text>`);
  }
  out.push("</g>", "</svg>");
  return out.join("\n");
}

// ---- DXF(AutoCAD R12 形式。Jw_cad・レーザー加工機・多くの CAD で開ける) ----

const DXF_LAYER: Record<LineKind | "frame" | "text" | "dim" | "hatch", { name: string; ltype: string; color: number }> = {
  thick: { name: "OUTLINE", ltype: "CONTINUOUS", color: 7 },
  thin: { name: "THIN", ltype: "CONTINUOUS", color: 3 },
  hidden: { name: "HIDDEN", ltype: "DASHED", color: 8 },
  center: { name: "CENTER", ltype: "CENTER", color: 1 },
  frame: { name: "FRAME", ltype: "CONTINUOUS", color: 7 },
  text: { name: "TEXT", ltype: "CONTINUOUS", color: 7 },
  dim: { name: "DIMENSION", ltype: "CONTINUOUS", color: 3 },
  hatch: { name: "HATCH", ltype: "CONTINUOUS", color: 8 },
};

const n4 = (v: number) => Math.round(v * 1e4) / 1e4;
const deg = (rad: number) => n4((normAngle(rad) * 180) / Math.PI);

/** 2D図面を DXF の文字列にする(実物の mm) */
export function draftToDXF(d: DraftDoc, withFrame = true, info: TitleInfo = {}): string {
  const o: (string | number)[] = [];
  const g = (code: number, value: string | number) => o.push(code, value);
  const f = scaleFactor(d.scale);
  g(0, "SECTION"); g(2, "HEADER");
  g(9, "$ACADVER"); g(1, "AC1009");
  g(9, "$MEASUREMENT"); g(70, 1);
  g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "TABLES");
  g(0, "TABLE"); g(2, "LTYPE"); g(70, 3);
  g(0, "LTYPE"); g(2, "CONTINUOUS"); g(70, 0); g(3, "Solid line"); g(72, 65); g(73, 0); g(40, 0);
  g(0, "LTYPE"); g(2, "DASHED"); g(70, 0); g(3, "Dashed"); g(72, 65); g(73, 2); g(40, 3.7); g(49, 2.5); g(49, -1.2);
  g(0, "LTYPE"); g(2, "CENTER"); g(70, 0); g(3, "Center"); g(72, 65); g(73, 4); g(40, 8); g(49, 5); g(49, -1); g(49, 1); g(49, -1);
  g(0, "ENDTAB");
  const layers = Object.values(DXF_LAYER);
  g(0, "TABLE"); g(2, "LAYER"); g(70, layers.length);
  for (const l of layers) {
    g(0, "LAYER"); g(2, l.name); g(70, 0); g(62, l.color); g(6, l.ltype);
  }
  g(0, "ENDTAB");
  g(0, "ENDSEC");
  g(0, "SECTION"); g(2, "ENTITIES");

  const line = (layer: keyof typeof DXF_LAYER, a: Vec2, b: Vec2) => {
    g(0, "LINE"); g(8, DXF_LAYER[layer].name);
    g(10, n4(a[0])); g(20, n4(a[1])); g(30, 0);
    g(11, n4(b[0])); g(21, n4(b[1])); g(31, 0);
  };
  const text = (layer: keyof typeof DXF_LAYER, at: Vec2, h: number, str: string, angle: number, middle = false) => {
    if (!str) return;
    g(0, "TEXT"); g(8, DXF_LAYER[layer].name);
    g(10, n4(at[0])); g(20, n4(at[1])); g(30, 0);
    g(40, n4(h)); g(1, dxfText(str));
    if (angle) g(50, n4(angle));
    if (middle) {
      g(72, 1);
      g(11, n4(at[0])); g(21, n4(at[1])); g(31, 0);
    }
  };
  if (withFrame) {
    // わくも実物の mm にする(縮尺 1:2 なら 2倍の大きさ)。印刷の用紙と同じ位置になる
    const { width: W, height: H } = paperSize(d.orientation);
    const m = FRAME_MARGIN / f;
    const c: Vec2[] = [[m, m], [W / f - m, m], [W / f - m, H / f - m], [m, H / f - m]];
    c.forEach((p, i) => line("frame", p, c[(i + 1) % 4]));
    if (d.titleBlock !== false) {
      const tb = titleBlockParts(d, info);
      const w = (p: Vec2): Vec2 => [p[0] / f, p[1] / f];
      for (const l of tb.lines) for (let i = 0; i + 1 < l.length; i++) line("frame", w(l[i]), w(l[i + 1]));
      for (const t of tb.texts) text("frame", w(t.at), t.size / f, t.text, 0);
    }
  }
  for (const s of d.shapes) {
    const parts = annotationParts(s, f);
    if (parts) {
      const layer = s.type === "hatch" ? "hatch" : "dim";
      for (const l of parts.lines) for (let i = 0; i + 1 < l.length; i++) line(layer, l[i], l[i + 1]);
      for (const t of parts.arrows) for (let i = 0; i < t.length; i++) line(layer, t[i], t[(i + 1) % t.length]);
      for (const t of parts.texts) text(layer, t.at, t.size / f, t.text, t.angle, t.anchor === "middle");
      continue;
    }
    if (s.type === "line") line(s.kind, s.a, s.b);
    else if (s.type === "circle") {
      g(0, "CIRCLE"); g(8, DXF_LAYER[s.kind].name);
      g(10, n4(s.c[0])); g(20, n4(s.c[1])); g(30, 0); g(40, n4(s.r));
    } else if (s.type === "arc") {
      g(0, "ARC"); g(8, DXF_LAYER[s.kind].name);
      g(10, n4(s.c[0])); g(20, n4(s.c[1])); g(30, 0); g(40, n4(s.r));
      g(50, deg(s.a0)); g(51, deg(s.a1));
    } else if (s.type === "spline") {
      // 曲線は、短い線の集まりにして書き出す(どの CAD でも同じ形で開けるように)
      const pts = splineShapePoints(s, 24);
      for (let i = 0; i + 1 < pts.length; i++) line(s.kind, pts[i], pts[i + 1]);
    } else if (s.type === "text") {
      // 文字の高さは用紙の mm で持っているので、実物の mm にもどす
      text("text", s.at, s.size / f, s.text, 0);
    }
  }
  g(0, "ENDSEC");
  g(0, "EOF");
  return o.join("\r\n") + "\r\n";
}
