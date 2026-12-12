// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図を SVG(印刷・PDF と同じ見た目)と DXF(Jw_cad などほかの CAD で開く)にする。2026-12-12 追加。
// - SVG は用紙の mm(縮尺をかけたあと)。印刷するとそのままの大きさになる
// - DXF は実物の mm(縮尺をかける前)。CAD では実物の大きさでかくのがふつうなので、Jw_cad でも寸法が合う

import { dxfText } from "../drawing/sheet";
import { escapeXml } from "../util/xml";
import { arcPoints, normAngle } from "./geometry";
import { FRAME_MARGIN, paperSize, scaleFactor, scaleLabel, type DraftDoc, type LineKind, type Vec2 } from "./types";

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

const FONT = "'BIZ UDPGothic', 'BIZ UDPゴシック', 'Hiragino Sans', 'Noto Sans JP', sans-serif";
const n2 = (v: number) => String(Math.round(v * 100) / 100);

/** 2D図面を SVG の文字列にする(大きさは用紙の mm) */
export function draftToSVG(d: DraftDoc): string {
  const { width: W, height: H } = paperSize(d.orientation);
  const f = scaleFactor(d.scale);
  /** 実物の点 → 用紙の SVG 座標(SVG は下向きが +y) */
  const P = (p: Vec2) => `${n2(p[0] * f)},${n2(H - p[1] * f)}`;
  const out: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="0 0 ${W} ${H}">`,
    `<rect width="${W}" height="${H}" fill="#fff"/>`,
    // わく(用紙のふちから 10mm)
    `<rect x="${FRAME_MARGIN}" y="${FRAME_MARGIN}" width="${W - 2 * FRAME_MARGIN}" height="${H - 2 * FRAME_MARGIN}" fill="none" stroke="#000" stroke-width="0.7"/>`,
    `<text x="${W - FRAME_MARGIN - 2}" y="${H - FRAME_MARGIN - 2}" font-size="3.5" text-anchor="end" font-family="${FONT}">${escapeXml(`${d.name}  ${scaleLabel(d.scale)}`)}</text>`,
    '<g fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round">',
  ];
  for (const s of d.shapes) {
    if (s.type === "text") continue;
    const st = LINE_STYLE[s.kind];
    const attr = `stroke-width="${st.width}"${st.dash ? ` stroke-dasharray="${st.dash}"` : ""}`;
    if (s.type === "line") out.push(`<polyline ${attr} points="${P(s.a)} ${P(s.b)}"/>`);
    else if (s.type === "circle") out.push(`<circle ${attr} cx="${n2(s.c[0] * f)}" cy="${n2(H - s.c[1] * f)}" r="${n2(s.r * f)}"/>`);
    else out.push(`<polyline ${attr} points="${arcPoints(s.c, s.r, s.a0, s.a1, 96).map(P).join(" ")}"/>`);
  }
  out.push("</g>", `<g fill="#000" font-family="${FONT}">`);
  for (const s of d.shapes) {
    if (s.type !== "text") continue;
    out.push(`<text x="${n2(s.at[0] * f)}" y="${n2(H - s.at[1] * f)}" font-size="${s.size}">${escapeXml(s.text)}</text>`);
  }
  out.push("</g>", "</svg>");
  return out.join("\n");
}

// ---- DXF(AutoCAD R12 形式。Jw_cad・レーザー加工機・多くの CAD で開ける) ----

const DXF_LAYER: Record<LineKind | "frame" | "text", { name: string; ltype: string; color: number }> = {
  thick: { name: "OUTLINE", ltype: "CONTINUOUS", color: 7 },
  thin: { name: "THIN", ltype: "CONTINUOUS", color: 3 },
  hidden: { name: "HIDDEN", ltype: "DASHED", color: 8 },
  center: { name: "CENTER", ltype: "CENTER", color: 1 },
  frame: { name: "FRAME", ltype: "CONTINUOUS", color: 7 },
  text: { name: "TEXT", ltype: "CONTINUOUS", color: 7 },
};

const n4 = (v: number) => Math.round(v * 1e4) / 1e4;
const deg = (rad: number) => n4((normAngle(rad) * 180) / Math.PI);

/** 2D図面を DXF の文字列にする(実物の mm) */
export function draftToDXF(d: DraftDoc, withFrame = true): string {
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
  if (withFrame) {
    // わくも実物の mm にする(縮尺 1:2 なら 2倍の大きさ)。印刷の用紙と同じ位置になる
    const { width: W, height: H } = paperSize(d.orientation);
    const m = FRAME_MARGIN / f;
    const c: Vec2[] = [[m, m], [W / f - m, m], [W / f - m, H / f - m], [m, H / f - m]];
    c.forEach((p, i) => line("frame", p, c[(i + 1) % 4]));
  }
  for (const s of d.shapes) {
    if (s.type === "line") line(s.kind, s.a, s.b);
    else if (s.type === "circle") {
      g(0, "CIRCLE"); g(8, DXF_LAYER[s.kind].name);
      g(10, n4(s.c[0])); g(20, n4(s.c[1])); g(30, 0); g(40, n4(s.r));
    } else if (s.type === "arc") {
      g(0, "ARC"); g(8, DXF_LAYER[s.kind].name);
      g(10, n4(s.c[0])); g(20, n4(s.c[1])); g(30, 0); g(40, n4(s.r));
      g(50, deg(s.a0)); g(51, deg(s.a1));
    } else {
      // 文字の高さは用紙の mm で持っているので、実物の mm にもどす
      g(0, "TEXT"); g(8, DXF_LAYER.text.name);
      g(10, n4(s.at[0])); g(20, n4(s.at[1])); g(30, 0);
      g(40, n4(s.size / f)); g(1, dxfText(s.text));
    }
  }
  g(0, "ENDSEC");
  g(0, "EOF");
  return o.join("\r\n") + "\r\n";
}
