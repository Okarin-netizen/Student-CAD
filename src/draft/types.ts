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

/** 文字。at は文字の左下。size は用紙の上の高さ(mm)なので、縮尺を変えても読める大きさのまま */
export interface DraftText extends ShapeBase {
  type: "text";
  at: Vec2;
  text: string;
  size: number;
}

export type DraftShape = DraftLine | DraftCircle | DraftArc | DraftText;
export type DraftCurve = DraftLine | DraftCircle | DraftArc;

/** 用紙。いまは A4 の横・縦 */
export type PaperOrientation = "landscape" | "portrait";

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
  return { format: "student-cad-draft", version: 1, name, orientation, scale, shapes: [] };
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
    case "text":
      return isVec2(s.at) && typeof s.text === "string" && isNum(s.size) && s.size > 0;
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
    Array.isArray(d.shapes) &&
    d.shapes.every(isShape)
  );
}
