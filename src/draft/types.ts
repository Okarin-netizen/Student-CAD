// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図(用紙に自由にかく図面)の作品のかたち。2026-12-12 追加。
// 道具の考え方は Jw_cad を参考にし、中学生向けに少なくしている(見た目・名前は写していない)。
//
// - 座標は「実物の mm」。用紙の左下のかどを (0, 0) にし、上を +y にする
// - 用紙の上の大きさ = 実物の大きさ × 縮尺(1:2 なら 半分)
// - 長方形・多角形は、Jw_cad と同じく「線の集まり」として持つ(あとで1本ずつ のばす・けす ため)

import type { Vec2 } from "../doc/types";

export type { Vec2 };

/**
 * 線の種類。JIS の製図で使う4つだけにする。
 * - thick: 太い実線(外形線。見える形)
 * - thin: 細い実線(寸法線・補助の線・ハッチング)
 * - hidden: 破線(かくれ線。見えない所)
 * - center: 一点鎖線(中心線)
 */
export type LineKind = "thick" | "thin" | "hidden" | "center";

export const LINE_KINDS: LineKind[] = ["thick", "thin", "hidden", "center"];

interface ShapeBase {
  id: string;
  kind: LineKind;
}

export interface DraftLine extends ShapeBase {
  type: "line";
  a: Vec2;
  b: Vec2;
}

export interface DraftCircle extends ShapeBase {
  type: "circle";
  c: Vec2;
  r: number;
}

/** 円弧。a0 から a1 へ左回り(ラジアン) */
export interface DraftArc extends ShapeBase {
  type: "arc";
  c: Vec2;
  r: number;
  a0: number;
  a1: number;
}

/**
 * 曲線(2026-12-24 追加)。points を順に通る なめらかな線(src/math/spline.ts)。
 * closed なら、最後の点から始めの点へも つないで、閉じた形にする。
 */
export interface DraftSpline extends ShapeBase {
  type: "spline";
  points: Vec2[];
  closed: boolean;
}

/** 文字。at は文字の左下。size は用紙の上の高さ(mm)なので、縮尺を変えても読める大きさのまま */
export interface DraftText extends ShapeBase {
  type: "text";
  at: Vec2;
  text: string;
  size: number;
}

/**
 * 長さの寸法(2D-3)。a・b は はかる2点、at は寸法線を置く所。
 * mode: h = 横の長さ、v = 縦の長さ、aligned = 2点を結ぶ ななめの長さ
 */
export interface DraftDim extends ShapeBase {
  type: "dim";
  a: Vec2;
  b: Vec2;
  at: Vec2;
  mode: "h" | "v" | "aligned";
}

/** 円・円弧の寸法(2D-3)。radius なら「R10」、そうでなければ「φ20」。at は数字を置く所 */
export interface DraftDiaDim extends ShapeBase {
  type: "dia";
  c: Vec2;
  r: number;
  at: Vec2;
  radius: boolean;
}

/** 斜線でぬる(ハッチング。2D-3)。loop は ぬる形のふち。angle は線の向き(度)、pitch は線の間(用紙の mm) */
export interface DraftHatch extends ShapeBase {
  type: "hatch";
  loop: Vec2[];
  /** 中の穴(円の穴など)。斜線は穴をよける */
  holes?: Vec2[][];
  angle: number;
  pitch: number;
}

export type DraftShape = DraftLine | DraftCircle | DraftArc | DraftSpline | DraftText | DraftDim | DraftDiaDim | DraftHatch;
export type DraftCurve = DraftLine | DraftCircle | DraftArc;

/** 用紙。いまは A4 の横・縦 */
export type PaperOrientation = "landscape" | "portrait";

/**
 * 用紙のマス目(2026-12-22 追加)。
 * - square: 四角い方眼(前からのもの。ないときも これ)
 * - iso: 斜眼紙(30° ななめの方眼。等角図をかくため。src/draft/isoGrid.ts)
 * マス目は かくときの目安と吸いつきだけに使い、印刷・書き出しには出さない。
 */
export type PaperSheet = "square" | "iso";

/**
 * 縮尺。「用紙:実物」で持つ(1:2 なら { paper: 1, real: 2 })。
 * 学校の製図でよく使うものだけ出す: 2:1・1:1・1:2・1:5・1:10
 */
export interface DraftScale {
  paper: number;
  real: number;
}

export const SCALES: DraftScale[] = [
  { paper: 2, real: 1 },
  { paper: 1, real: 1 },
  { paper: 1, real: 2 },
  { paper: 1, real: 5 },
  { paper: 1, real: 10 },
];

export interface DraftDoc {
  format: "student-cad-draft";
  version: 1;
  name: string;
  orientation: PaperOrientation;
  scale: DraftScale;
  shapes: DraftShape[];
  /** 表題欄(名前・縮尺・学籍番号・氏名)をつけるか(2D-3。前のファイルにはないので、ないときは つける) */
  titleBlock?: boolean;
  /** 用紙のマス目(2026-12-22 追加。前のファイルにはないので、ないときは 四角い方眼) */
  sheet?: PaperSheet;
}

/** 用紙の大きさ(用紙の上の mm) */
export function paperSize(o: PaperOrientation): { width: number; height: number } {
  return o === "landscape" ? { width: 297, height: 210 } : { width: 210, height: 297 };
}

/** 実物の 1mm が、用紙の上で何 mm か */
export const scaleFactor = (s: DraftScale) => s.paper / s.real;

/** 縮尺の表示(例「1:2」) */
export const scaleLabel = (s: DraftScale) => `${s.paper}:${s.real}`;

/** 用紙の大きさを、実物の mm で(この中にかくと用紙におさまる) */
export function paperInWorld(d: Pick<DraftDoc, "orientation" | "scale">): { width: number; height: number } {
  const p = paperSize(d.orientation);
  const f = scaleFactor(d.scale);
  return { width: p.width / f, height: p.height / f };
}

/** 用紙のふちから わくまでの はば(用紙の上の mm)。JIS の A4 は 10mm */
export const FRAME_MARGIN = 10;

export function newDraft(name = "図面", orientation: PaperOrientation = "landscape", scale: DraftScale = { paper: 1, real: 1 }): DraftDoc {
  return { format: "student-cad-draft", version: 1, name, orientation, scale, shapes: [], titleBlock: true };
}

const isVec2 = (v: unknown): v is Vec2 => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === "number" && Number.isFinite(n));
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function isShape(v: unknown): v is DraftShape {
  if (!v || typeof v !== "object") return false;
  const s = v as DraftShape;
  if (typeof s.id !== "string" || !LINE_KINDS.includes(s.kind)) return false;
  switch (s.type) {
    case "line":
      return isVec2(s.a) && isVec2(s.b);
    case "circle":
      return isVec2(s.c) && isNum(s.r) && s.r > 0;
    case "arc":
      return isVec2(s.c) && isNum(s.r) && s.r > 0 && isNum(s.a0) && isNum(s.a1);
    case "spline":
      return Array.isArray(s.points) && s.points.length >= 2 && s.points.every(isVec2) && typeof s.closed === "boolean";
    case "text":
      return isVec2(s.at) && typeof s.text === "string" && isNum(s.size) && s.size > 0;
    case "dim":
      return isVec2(s.a) && isVec2(s.b) && isVec2(s.at) && (s.mode === "h" || s.mode === "v" || s.mode === "aligned");
    case "dia":
      return isVec2(s.c) && isNum(s.r) && s.r > 0 && isVec2(s.at) && typeof s.radius === "boolean";
    case "hatch":
      return (
        Array.isArray(s.loop) &&
        s.loop.length >= 3 &&
        s.loop.every(isVec2) &&
        (s.holes === undefined || (Array.isArray(s.holes) && s.holes.every((h) => Array.isArray(h) && h.every(isVec2)))) &&
        isNum(s.angle) &&
        isNum(s.pitch) &&
        s.pitch > 0
      );
    default:
      return false;
  }
}

/**
 * Student-CAD の2D図面ファイルか。
 * こわれたファイルを開いて画面が止まらないよう、図形を1つずつ確かめる。
 */
export function isDraftDoc(v: unknown): v is DraftDoc {
  if (!v || typeof v !== "object") return false;
  const d = v as DraftDoc;
  return (
    d.format === "student-cad-draft" &&
    typeof d.name === "string" &&
    (d.orientation === "landscape" || d.orientation === "portrait") &&
    !!d.scale &&
    isNum(d.scale.paper) &&
    isNum(d.scale.real) &&
    d.scale.paper > 0 &&
    d.scale.real > 0 &&
    (d.sheet === undefined || d.sheet === "square" || d.sheet === "iso") &&
    Array.isArray(d.shapes) &&
    d.shapes.every(isShape)
  );
}
