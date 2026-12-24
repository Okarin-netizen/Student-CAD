// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の形の計算(交点・近い点・吸いつき)。2026-12-12 追加。
// 画面(React)を使わないので、tests/unit/draft.test.ts で確かめられる。
//
// 吸いつき(Jw_cad の「読取点」にあたる): 指は線より太いので、ねらった点の近くをタップすれば、
// はし・まんなか・円の中心・交点・目もり にぴたりと合わせる。どれに合ったかを印と言葉で見せる。

import { distToSegment, gridPointOnSegment } from "../math/vec";
import { nearestOnPolyline, splinePolyline } from "../math/spline";
import type { DraftArc, DraftCurve, DraftShape, DraftSpline, Vec2 } from "./types";

const TAU = Math.PI * 2;

export const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
export const add = (a: Vec2, b: Vec2): Vec2 => [a[0] + b[0], a[1] + b[1]];
export const mul = (a: Vec2, s: number): Vec2 => [a[0] * s, a[1] * s];
export const dist = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const midpoint = (a: Vec2, b: Vec2): Vec2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
const pointAt = (c: Vec2, r: number, ang: number): Vec2 => [c[0] + r * Math.cos(ang), c[1] + r * Math.sin(ang)];

/** 角度を 0〜2π にする */
export const normAngle = (a: number) => ((a % TAU) + TAU) % TAU;

/** 角度 ang が、円弧の a0 から左回りに a1 までの間にあるか */
export function onArcSpan(arc: Pick<DraftArc, "a0" | "a1">, ang: number, eps = 1e-9): boolean {
  const span = normAngle(arc.a1 - arc.a0) || TAU;
  return normAngle(ang - arc.a0) <= span + eps;
}

/** 円弧の始まりと終わりの点 */
export function arcEnds(arc: DraftArc): [Vec2, Vec2] {
  return [pointAt(arc.c, arc.r, arc.a0), pointAt(arc.c, arc.r, arc.a1)];
}

/** 円弧のまんなかの点 */
export function arcMid(arc: DraftArc): Vec2 {
  const span = normAngle(arc.a1 - arc.a0) || TAU;
  return pointAt(arc.c, arc.r, arc.a0 + span / 2);
}

/** 曲線を短い線の点列にする(当たり判定・交点・吸いつき・面積に使う。2026-12-24) */
export const splineShapePoints = (s: Pick<DraftSpline, "points" | "closed">, steps = 24): Vec2[] => splinePolyline(s.points, s.closed, steps);

/** 吸いつき・交点の相手になる線か(線・円・円弧・曲線) */
export const isStroke = (s: DraftShape): s is DraftCurve | DraftSpline => isCurve(s) || s.type === "spline";

/** 点 p から図形までの距離(文字は、文字の左下の点からの距離) */
export function distToShape(p: Vec2, s: DraftShape): number {
  switch (s.type) {
    case "line":
      return distToSegment(p, s.a, s.b);
    case "circle":
      return Math.abs(dist(p, s.c) - s.r);
    case "arc": {
      const ang = Math.atan2(p[1] - s.c[1], p[0] - s.c[0]);
      if (onArcSpan(s, ang)) return Math.abs(dist(p, s.c) - s.r);
      const [e0, e1] = arcEnds(s);
      return Math.min(dist(p, e0), dist(p, e1));
    }
    case "spline":
      return nearestOnPolyline(p, splineShapePoints(s)).d;
    case "dim":
    case "dia":
    case "hatch":
    case "text":
      return Infinity; // 文字・寸法・斜線は 画面(DraftEditor の hitShape)で別に調べる(大きさが縮尺で変わるため)
  }
}

// ---- 交点 ----

/** 線分どうしの交点(なければ null) */
export function segSeg(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): Vec2 | null {
  const r = sub(a2, a1);
  const s = sub(b2, b1);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null; // 平行
  const q = sub(b1, a1);
  const t = cross(q, s) / den;
  const u = cross(q, r) / den;
  const eps = 1e-9;
  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return null;
  return add(a1, mul(r, t));
}

/** 直線(線分 a–b を のばした線)と円の交点。onSegment なら線分の上だけ */
export function lineCircle(a: Vec2, b: Vec2, c: Vec2, r: number, onSegment = true): Vec2[] {
  const d = sub(b, a);
  const f = sub(a, c);
  const A = d[0] * d[0] + d[1] * d[1];
  if (A < 1e-18) return [];
  const B = 2 * (f[0] * d[0] + f[1] * d[1]);
  const C = f[0] * f[0] + f[1] * f[1] - r * r;
  const disc = B * B - 4 * A * C;
  if (disc < -1e-9) return [];
  const sq = Math.sqrt(Math.max(0, disc));
  const ts = disc < 1e-12 ? [-B / (2 * A)] : [(-B - sq) / (2 * A), (-B + sq) / (2 * A)];
  return ts.filter((t) => !onSegment || (t >= -1e-9 && t <= 1 + 1e-9)).map((t) => add(a, mul(d, t)));
}

/** 円と円の交点 */
export function circleCircle(c1: Vec2, r1: number, c2: Vec2, r2: number): Vec2[] {
  const d = dist(c1, c2);
  if (d < 1e-12 || d > r1 + r2 + 1e-9 || d < Math.abs(r1 - r2) - 1e-9) return [];
  const a = (r1 * r1 - r2 * r2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, r1 * r1 - a * a));
  const m = add(c1, mul(sub(c2, c1), a / d));
  const off: Vec2 = [(-(c2[1] - c1[1]) * h) / d, ((c2[0] - c1[0]) * h) / d];
  return h < 1e-9 ? [m] : [add(m, off), sub(m, off)];
}

/** 円・円弧の上にある点だけを残す */
const keepOnArc = (s: DraftCurve, pts: Vec2[]) =>
  s.type === "arc" ? pts.filter((p) => onArcSpan(s, Math.atan2(p[1] - s.c[1], p[0] - s.c[0]), 1e-6)) : pts;

/** 2つの図形の交点 */
export function intersections(s1: DraftCurve, s2: DraftCurve): Vec2[] {
  if (s1.type === "line" && s2.type === "line") {
    const p = segSeg(s1.a, s1.b, s2.a, s2.b);
    return p ? [p] : [];
  }
  if (s1.type === "line") return keepOnArc(s2 as DraftCurve, lineCircle(s1.a, s1.b, (s2 as DraftArc).c, (s2 as DraftArc).r));
  if (s2.type === "line") return intersections(s2, s1);
  return keepOnArc(s2, keepOnArc(s1, circleCircle(s1.c, s1.r, s2.c, s2.r)));
}

export function isCurve(s: DraftShape): s is DraftCurve {
  return s.type === "line" || s.type === "circle" || s.type === "arc";
}

/**
 * 曲線と、ほかの線(曲線どうしも)の交点。2026-12-24 追加。
 * 曲線は短い線の集まりにして調べる(交点は 0.01mm くらいの細かさで合う)。
 */
export function strokeIntersections(s1: DraftCurve | DraftSpline, s2: DraftCurve | DraftSpline): Vec2[] {
  if (s1.type !== "spline" && s2.type !== "spline") return intersections(s1, s2);
  if (s1.type !== "spline") return strokeIntersections(s2, s1);
  const poly = splineShapePoints(s1);
  const out: Vec2[] = [];
  const other = s2.type === "spline" ? splineShapePoints(s2) : [];
  for (let i = 0; i + 1 < poly.length; i++) {
    const [a, b] = [poly[i], poly[i + 1]];
    if (s2.type === "spline") {
      for (let j = 0; j + 1 < other.length; j++) {
        const p = segSeg(a, b, other[j], other[j + 1]);
        if (p) out.push(p);
      }
    } else if (s2.type === "line") {
      const p = segSeg(a, b, s2.a, s2.b);
      if (p) out.push(p);
    } else out.push(...keepOnArc(s2, lineCircle(a, b, s2.c, s2.r)));
  }
  // 線のつなぎ目で同じ交点が2回出るので、1つにする
  return out.filter((p, i) => out.findIndex((q) => dist(p, q) < 1e-6) === i);
}

// ---- 吸いつき ----

/** 吸いついた点の種類(画面に出す言葉は SNAP_LABEL) */
export type SnapKind = "end" | "mid" | "center" | "pass" | "cross" | "on" | "grid" | "free";

export const SNAP_LABEL: Record<SnapKind, string> = {
  end: "はし",
  mid: "まんなか",
  center: "中心",
  pass: "曲線の点",
  cross: "交点",
  on: "線の上",
  grid: "目もり",
  free: "",
};

export interface Snap {
  at: Vec2;
  kind: SnapKind;
}

/** 図形の「吸いつく点」(はし・まんなか・中心)を集める */
export function keyPoints(shapes: DraftShape[]): Snap[] {
  const out: Snap[] = [];
  for (const s of shapes) {
    if (s.type === "line") {
      out.push({ at: s.a, kind: "end" }, { at: s.b, kind: "end" }, { at: midpoint(s.a, s.b), kind: "mid" });
    } else if (s.type === "circle") {
      out.push({ at: s.c, kind: "center" });
      // 円の上・下・左・右(四分点)も はしとして吸いつく(直径の線を引きやすくする)
      for (let i = 0; i < 4; i++) out.push({ at: pointAt(s.c, s.r, (i * Math.PI) / 2), kind: "end" });
    } else if (s.type === "arc") {
      const [e0, e1] = arcEnds(s);
      out.push({ at: s.c, kind: "center" }, { at: e0, kind: "end" }, { at: e1, kind: "end" }, { at: arcMid(s), kind: "mid" });
    } else if (s.type === "spline") {
      // 曲線: 閉じていなければ 両はしが「はし」、とちゅうの点は「曲線の点」
      s.points.forEach((p, i) => out.push({ at: p, kind: !s.closed && (i === 0 || i === s.points.length - 1) ? "end" : "pass" }));
    } else if (s.type === "text") {
      out.push({ at: s.at, kind: "end" });
    }
    // 寸法・斜線には吸いつかない(形の線ではないため)
  }
  return out;
}

/** すべての交点。図形が多いと重くなるので、見えている範囲の図形だけを渡す */
export function allIntersections(shapes: DraftShape[]): Snap[] {
  const curves = shapes.filter(isStroke);
  const out: Snap[] = [];
  for (let i = 0; i < curves.length; i++) {
    for (let j = i + 1; j < curves.length; j++) {
      for (const p of strokeIntersections(curves[i], curves[j])) out.push({ at: p, kind: "cross" });
    }
  }
  return out;
}

/** 図形の上で、点 p にいちばん近い点 */
export function nearestOn(p: Vec2, s: DraftCurve): Vec2 {
  if (s.type === "line") {
    const d = sub(s.b, s.a);
    const len2 = d[0] * d[0] + d[1] * d[1];
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - s.a[0]) * d[0] + (p[1] - s.a[1]) * d[1]) / len2));
    return add(s.a, mul(d, t));
  }
  const ang = Math.atan2(p[1] - s.c[1], p[0] - s.c[0]);
  if (s.type === "arc" && !onArcSpan(s, ang)) {
    const [e0, e1] = arcEnds(s);
    return dist(p, e0) < dist(p, e1) ? e0 : e1;
  }
  return pointAt(s.c, s.r, ang);
}

/**
 * 図形の上で、点 p に近く、x か y が目もり(grid の倍数)になる点。2026-12-22 追加。
 * 「線の上」に吸いつくとき、はんぱな数ではなく きりのいい座標に置く(線からは はずれない)。
 * そういう点が 1目もりより近くにないときは、図形の上でいちばん近い点を使う。
 */
export function niceOn(p: Vec2, s: DraftCurve | DraftSpline, grid: number): Vec2 {
  if (s.type === "line") return gridPointOnSegment(p, s.a, s.b, grid);
  // 曲線の上は、きりのいい座標をさがさず、いちばん近い点にする
  if (s.type === "spline") return nearestOnPolyline(p, splineShapePoints(s)).at;
  const near = nearestOn(p, s);
  if (!(grid > 0)) return near;
  let best: Vec2 | null = null;
  let bestD = grid;
  for (const k of [0, 1] as const) {
    const j = 1 - k;
    for (const v of [Math.floor(near[k] / grid) * grid, Math.ceil(near[k] / grid) * grid]) {
      const dx = v - s.c[k];
      if (Math.abs(dx) > s.r) continue;
      const h = Math.sqrt(s.r * s.r - dx * dx);
      for (const w of [s.c[j] + h, s.c[j] - h]) {
        const q: Vec2 = k === 0 ? [v, w] : [w, v];
        if (s.type === "arc" && !onArcSpan(s, Math.atan2(q[1] - s.c[1], q[0] - s.c[0]))) continue;
        const dq = dist(q, near);
        if (dq < bestD) {
          bestD = dq;
          best = q;
        }
      }
    }
  }
  return best ?? near;
}

export interface SnapOptions {
  /** 吸いつく点の候補(keyPoints + allIntersections) */
  points: Snap[];
  shapes: DraftShape[];
  /** 点に吸いつく距離(実物の mm。画面の約 24px) */
  pointRadius: number;
  /** 線の上に吸いつく距離(実物の mm。画面の約 10px) */
  lineRadius: number;
  /** 目もりの間隔(実物の mm)。0 なら目もりには吸いつかない */
  grid: number;
}

/**
 * 点 p に いちばん合う吸いつき先をさがす。
 * 決める順: はし・まんなか・中心・交点 → 線の上(きりのいい座標) → 目もり → そのまま
 */
export function findSnap(p: Vec2, o: SnapOptions): Snap {
  let best: Snap | null = null;
  let bestD = o.pointRadius;
  for (const c of o.points) {
    const d = dist(p, c.at);
    // 同じくらい近いなら、交点より はし、はしより中心…ではなく、近いほうを使う
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  if (best) return best;
  let onBest: DraftCurve | DraftSpline | null = null;
  let onD = o.lineRadius;
  for (const s of o.shapes) {
    if (!isStroke(s)) continue;
    const d = distToShape(p, s);
    if (d < onD) {
      onD = d;
      onBest = s;
    }
  }
  // 線の上: 線からは はずれず、x か y が目もりになる所へ
  if (onBest) return { at: niceOn(p, onBest, o.grid), kind: "on" };
  if (o.grid > 0) return { at: [Math.round(p[0] / o.grid) * o.grid, Math.round(p[1] / o.grid) * o.grid], kind: "grid" };
  return { at: p, kind: "free" };
}

/**
 * 線の向きを まっすぐ(横・縦)にそろえる。
 * force なら必ず横か縦にする。そうでなければ、横・縦から 4° 以内のときだけ そろえる(手のぶれを直す)。
 */
export function straighten(from: Vec2, to: Vec2, force: boolean): Vec2 {
  const d = sub(to, from);
  const ang = Math.abs(Math.atan2(d[1], d[0]));
  const nearH = Math.min(ang, Math.PI - ang);
  const nearV = Math.abs(ang - Math.PI / 2);
  const tol = (4 * Math.PI) / 180;
  if (force ? nearH <= nearV : nearH < tol) return [to[0], from[1]];
  if (force || nearV < tol) return [from[0], to[1]];
  return to;
}

/** 図形が入る四角(文字は左下の点だけ) */
export function shapesBounds(shapes: DraftShape[]): { min: Vec2; max: Vec2 } | null {
  if (!shapes.length) return null;
  const min: Vec2 = [Infinity, Infinity];
  const max: Vec2 = [-Infinity, -Infinity];
  const put = (p: Vec2) => {
    min[0] = Math.min(min[0], p[0]);
    min[1] = Math.min(min[1], p[1]);
    max[0] = Math.max(max[0], p[0]);
    max[1] = Math.max(max[1], p[1]);
  };
  for (const s of shapes) {
    if (s.type === "line") [s.a, s.b].forEach(put);
    else if (s.type === "text") put(s.at);
    else if (s.type === "dim") [s.a, s.b, s.at].forEach(put);
    else if (s.type === "dia") [s.at, [s.c[0] - s.r, s.c[1] - s.r] as Vec2, [s.c[0] + s.r, s.c[1] + s.r] as Vec2].forEach(put);
    else if (s.type === "hatch") s.loop.forEach(put);
    else if (s.type === "spline") splineShapePoints(s).forEach(put);
    else {
      put([s.c[0] - s.r, s.c[1] - s.r]);
      put([s.c[0] + s.r, s.c[1] + s.r]);
    }
  }
  return { min, max };
}

/** 円弧を、画面や DXF のために短い線の点列にする(円は a0=0, a1=2π) */
export function arcPoints(c: Vec2, r: number, a0: number, a1: number, segs = 48): Vec2[] {
  const span = normAngle(a1 - a0) || TAU;
  const n = Math.max(4, Math.ceil((segs * span) / TAU));
  return Array.from({ length: n + 1 }, (_, i) => pointAt(c, r, a0 + (span * i) / n));
}
