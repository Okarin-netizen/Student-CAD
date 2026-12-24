// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の図形を作る・けす・線の種類を変える。2026-12-12 追加。
// どの関数も、もとの作品は変えずに、新しい作品を返す(「もどす」のため)。

import { newId } from "../doc/ids";
import { dist, sub } from "./geometry";
import { dedupePoints, enoughPoints } from "../math/spline";
import type { DraftArc, DraftCircle, DraftDoc, DraftLine, DraftShape, DraftSpline, DraftText, LineKind, Vec2 } from "./types";

/** これより短い線・小さい円は作らない(タップがぶれて点のような線ができるのをふせぐ。実物の mm) */
export const MIN_SIZE = 1e-3;

const withShapes = (d: DraftDoc, shapes: DraftShape[]): DraftDoc => ({ ...d, shapes });

export function makeLine(a: Vec2, b: Vec2, kind: LineKind): DraftLine | null {
  return dist(a, b) < MIN_SIZE ? null : { id: newId("dl"), type: "line", kind, a, b };
}

/** 長方形(対角の2点から)。Jw_cad と同じく4本の線にする */
export function makeRect(a: Vec2, b: Vec2, kind: LineKind): DraftLine[] {
  if (Math.abs(a[0] - b[0]) < MIN_SIZE || Math.abs(a[1] - b[1]) < MIN_SIZE) return [];
  const c: Vec2[] = [a, [b[0], a[1]], b, [a[0], b[1]]];
  return c.map((p, i) => makeLine(p, c[(i + 1) % 4], kind)!);
}

export function makeCircle(c: Vec2, r: number, kind: LineKind): DraftCircle | null {
  return r < MIN_SIZE ? null : { id: newId("dc"), type: "circle", kind, c, r };
}

/** 円弧: 中心 → 始まり → 終わり(左回り)。半径は始まりの点で決まる */
export function makeArc(c: Vec2, start: Vec2, end: Vec2, kind: LineKind): DraftArc | null {
  const r = dist(c, start);
  if (r < MIN_SIZE || dist(c, end) < MIN_SIZE) return null;
  const ang = (p: Vec2) => Math.atan2(p[1] - c[1], p[0] - c[0]);
  return { id: newId("da"), type: "arc", kind, c, r, a0: ang(start), a1: ang(end) };
}

/**
 * 曲線: points を順に通る なめらかな線(2026-12-24)。closed なら閉じた形にする。
 * 点が足りないとき(閉じるなら3つ、閉じないなら2つ)は作らない。
 */
export function makeSpline(points: Vec2[], closed: boolean, kind: LineKind): DraftSpline | null {
  if (!enoughPoints(points, closed)) return null;
  return { id: newId("ds"), type: "spline", kind, points: dedupePoints(points, closed), closed };
}

/** 正多角形(中心と、かどの1つから)。辺の数だけ線にする */
export function makePolygon(c: Vec2, vertex: Vec2, sides: number, kind: LineKind): DraftLine[] {
  const r = dist(c, vertex);
  if (r < MIN_SIZE || sides < 3) return [];
  const a0 = Math.atan2(vertex[1] - c[1], vertex[0] - c[0]);
  const pts: Vec2[] = Array.from({ length: sides }, (_, i) => {
    const a = a0 + (i * 2 * Math.PI) / sides;
    return [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a)];
  });
  pts[0] = vertex; // 計算のずれで、タップした点からはなれないように
  return pts.map((p, i) => makeLine(p, pts[(i + 1) % sides], kind)!);
}

export function makeText(at: Vec2, text: string, size: number): DraftText {
  return { id: newId("dt"), type: "text", kind: "thin", at, text, size };
}

export function addShapes(d: DraftDoc, shapes: (DraftShape | null)[]): DraftDoc {
  const ok = shapes.filter((s): s is DraftShape => !!s);
  return ok.length ? withShapes(d, [...d.shapes, ...ok]) : d;
}

export function deleteShapes(d: DraftDoc, ids: string[]): DraftDoc {
  const set = new Set(ids);
  return withShapes(
    d,
    d.shapes.filter((s) => !set.has(s.id)),
  );
}

/** えらんだ図形の線の種類を変える(文字は変えない) */
export function setKind(d: DraftDoc, ids: string[], kind: LineKind): DraftDoc {
  const set = new Set(ids);
  return withShapes(
    d,
    d.shapes.map((s) => (set.has(s.id) && s.type !== "text" ? { ...s, kind } : s)),
  );
}

export function updateText(d: DraftDoc, id: string, text: string, size: number): DraftDoc {
  return withShapes(
    d,
    d.shapes.map((s) => (s.id === id && s.type === "text" ? { ...s, text, size } : s)),
  );
}

/**
 * 数で入れた長さで、線のおわりの点を決める。
 * 向きは、いま指(マウス)がある方。指がまだ始まりの点にあれば右向き。
 */
export function pointAtLength(from: Vec2, toward: Vec2 | null, length: number): Vec2 {
  const d = toward ? sub(toward, from) : ([1, 0] as Vec2);
  const len = Math.hypot(d[0], d[1]);
  const u: Vec2 = len < 1e-9 ? [1, 0] : [d[0] / len, d[1] / len];
  return [from[0] + u[0] * length, from[1] + u[1] * length];
}

/** 数で入れた はば・高さで、長方形の反対の角を決める。向き(右上・左下…)は指がある方 */
export function rectCorner(from: Vec2, toward: Vec2 | null, width: number, height: number): Vec2 {
  const sx = toward && toward[0] < from[0] ? -1 : 1;
  const sy = toward && toward[1] < from[1] ? -1 : 1;
  return [from[0] + sx * width, from[1] + sy * height];
}
