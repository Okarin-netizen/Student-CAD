// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の「なおす」道具の計算。2026-12-12 追加(2D-2)。
// Jw_cad の 複線・伸縮・コーナー・面取り・部分消し・中心線・分割・移動・複写・回転・反転 にあたる。
// どの関数も、もとの図形は変えずに、新しい図形を返す。うまくできないときは null を返す。

import { newId } from "../doc/ids";
import { MIN_SIZE } from "./edit";
import { add, circleCircle, dist, isCurve, lineCircle, midpoint, mul, normAngle, onArcSpan, sub } from "./geometry";
import { nearestOnPolyline, splineBeziers, splinePolyline } from "../math/spline";
import type { DraftArc, DraftCircle, DraftCurve, DraftLine, DraftShape, DraftSpline, Vec2 } from "./types";

const TAU = Math.PI * 2;
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const len = (a: Vec2) => Math.hypot(a[0], a[1]);
const unit = (a: Vec2): Vec2 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l];
};
const angleOf = (c: Vec2, p: Vec2) => Math.atan2(p[1] - c[1], p[0] - c[0]);
const withId = <T extends DraftShape>(s: T): T => ({ ...s, id: newId("d") });

/** 線分の上の点の位置(a が 0、b が 1) */
export function paramOn(l: Pick<DraftLine, "a" | "b">, p: Vec2): number {
  const d = sub(l.b, l.a);
  const l2 = dot(d, d);
  return l2 === 0 ? 0 : dot(sub(p, l.a), d) / l2;
}

/** 直線どうし(のばした線)の交点。平行なら null */
export function lineLine(a1: Vec2, a2: Vec2, b1: Vec2, b2: Vec2): Vec2 | null {
  const r = sub(a2, a1);
  const s = sub(b2, b1);
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-12 * len(r) * len(s)) return null;
  const q = sub(b1, a1);
  const t = (q[0] * s[1] - q[1] * s[0]) / den;
  return add(a1, mul(r, t));
}

// ---- 平行にうつす(複線) ----

/**
 * 図形を d mm はなして写した図形を作る。side はタップした側の点。
 * 線は同じ長さで横に、円・円弧は 半径を大きく(外側)か小さく(内側)する。
 */
export function offsetShape(s: DraftShape, d: number, side: Vec2): DraftShape | null {
  if (d <= 0) return null;
  if (s.type === "line") {
    const n = unit([-(s.b[1] - s.a[1]), s.b[0] - s.a[0]]);
    const sign = dot(sub(side, s.a), n) >= 0 ? 1 : -1;
    const off = mul(n, d * sign);
    return withId({ ...s, a: add(s.a, off), b: add(s.b, off) });
  }
  if (s.type === "circle" || s.type === "arc") {
    const r = dist(side, s.c) >= s.r ? s.r + d : s.r - d;
    return r < MIN_SIZE ? null : withId({ ...s, r });
  }
  if (s.type === "spline") return offsetSpline(s, d, side);
  return null;
}

/**
 * 曲線を平行にうつす(2026-12-24)。通る点を、曲線と直角の向きに d mm ずつ動かす。
 * まがりが ゆるい曲線なら ほぼ同じ間に うつる(きつく まがった所では少しずれる。だいたいの形をかくため)。
 */
function offsetSpline(s: DraftSpline, d: number, side: Vec2): DraftSpline | null {
  const bz = splineBeziers(s.points, s.closed);
  if (!bz.length) return null;
  // 通る点ごとの向き(接線)。点 i から出るベジェの ひかえの点の向き。閉じていない曲線の最後の点は、入ってくる向き
  const pts = bz.map((b) => b[0]);
  const tangents = bz.map((b) => sub(b[1], b[0]));
  if (!s.closed) {
    const last = bz[bz.length - 1];
    pts.push(last[3]);
    tangents.push(sub(last[3], last[2]));
  }
  // タップした側: 曲線の上の いちばん近い所で、左(+)か右(−)か
  const poly = splinePolyline(s.points, s.closed, 32);
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) {
    const near = nearestOnPolyline(side, [poly[i], poly[i + 1]]);
    if (near.d < bestD) [bestD, best] = [near.d, i];
  }
  const segDir = sub(poly[best + 1], poly[best]);
  const sign = dot(sub(side, poly[best]), [-segDir[1], segDir[0]]) >= 0 ? 1 : -1;
  const moved = pts.map((p, i) => {
    const n = unit([-tangents[i][1], tangents[i][0]]);
    return add(p, mul(n, d * sign));
  });
  return withId({ ...s, points: moved });
}

// ---- のばす・ちぢめる(伸縮) ----

/** 図形(のばした線・円ぜんたい)と、のばした直線 a–b の交点 */
function crossInfinite(a: Vec2, b: Vec2, boundary: DraftShape): Vec2[] {
  if (boundary.type === "line") {
    const p = lineLine(a, b, boundary.a, boundary.b);
    return p ? [p] : [];
  }
  if (boundary.type === "circle" || boundary.type === "arc") return lineCircle(a, b, boundary.c, boundary.r, false);
  return [];
}

/**
 * 線の はし を、ほかの線(または円)まで のばす・ちぢめる。
 * tap に近いほうの はし が動く。交わる所が2つあれば(円)、動くはし に近いほう。
 */
export function extendTo(line: DraftLine, tap: Vec2, boundary: DraftShape): DraftLine | null {
  const moveB = dist(tap, line.b) < dist(tap, line.a);
  const fixed = moveB ? line.a : line.b;
  const moving = moveB ? line.b : line.a;
  const pts = crossInfinite(line.a, line.b, boundary);
  if (!pts.length) return null;
  const to = pts.reduce((best, p) => (dist(p, moving) < dist(best, moving) ? p : best));
  if (dist(to, fixed) < MIN_SIZE) return null;
  return moveB ? { ...line, b: to } : { ...line, a: to };
}

/** 線の はし を、指定した点まで のばす(点と同じ向きの所まで。線の向きは変えない) */
export function extendToPoint(line: DraftLine, tap: Vec2, p: Vec2): DraftLine | null {
  const t = paramOn(line, p);
  const at = add(line.a, mul(sub(line.b, line.a), t));
  const moveB = dist(tap, line.b) < dist(tap, line.a);
  const fixed = moveB ? line.a : line.b;
  if (dist(at, fixed) < MIN_SIZE) return null;
  return moveB ? { ...line, b: at } : { ...line, a: at };
}

// ---- 角をつなぐ(コーナー)・角を丸める・角を落とす ----

/**
 * 2本の線の交わる所 P と、それぞれの線の「残す側」の はし。
 * 残す側 = P から見て、タップした所がある側。
 */
function cornerParts(l1: DraftLine, tap1: Vec2, l2: DraftLine, tap2: Vec2) {
  const p = lineLine(l1.a, l1.b, l2.a, l2.b);
  if (!p) return null;
  const keep = (l: DraftLine, tap: Vec2): Vec2 => {
    const tp = paramOn(l, p);
    const tt = paramOn(l, tap);
    const side = Math.sign(tt - tp) || 1;
    const ends: [Vec2, number][] = [
      [l.a, 0],
      [l.b, 1],
    ];
    const same = ends.filter(([, t]) => Math.sign(t - tp) === side);
    // 線が P までとどいていない(両はしとも同じ側)なら、遠いほうの はし を残す
    const pick = same.length ? same.reduce((x, y) => (Math.abs(y[1] - tp) > Math.abs(x[1] - tp) ? y : x)) : ends.reduce((x, y) => (dist(y[0], p) > dist(x[0], p) ? y : x));
    return pick[0];
  };
  const k1 = keep(l1, tap1);
  const k2 = keep(l2, tap2);
  if (dist(k1, p) < MIN_SIZE || dist(k2, p) < MIN_SIZE) return null;
  return { p, k1, k2 };
}

/** 2本の線を、交わる所でつなぐ(はみ出した所は切り、とどかない所はのばす) */
export function corner(l1: DraftLine, tap1: Vec2, l2: DraftLine, tap2: Vec2): [DraftLine, DraftLine] | null {
  const c = cornerParts(l1, tap1, l2, tap2);
  if (!c) return null;
  return [
    { ...l1, a: c.k1, b: c.p },
    { ...l2, a: c.p, b: c.k2 },
  ];
}

/** 角を丸める: 2本の線の角を、半径 r の円弧でつなぐ */
export function fillet(l1: DraftLine, tap1: Vec2, l2: DraftLine, tap2: Vec2, r: number): [DraftLine, DraftLine, DraftArc] | null {
  const c = cornerParts(l1, tap1, l2, tap2);
  if (!c || r <= 0) return null;
  const u1 = unit(sub(c.k1, c.p));
  const u2 = unit(sub(c.k2, c.p));
  const theta = Math.acos(Math.max(-1, Math.min(1, dot(u1, u2))));
  if (theta < 1e-6 || Math.PI - theta < 1e-6) return null;
  const t = r / Math.tan(theta / 2);
  // 丸めが線より長くなるときは できない
  if (t > dist(c.k1, c.p) - MIN_SIZE || t > dist(c.k2, c.p) - MIN_SIZE) return null;
  const t1 = add(c.p, mul(u1, t));
  const t2 = add(c.p, mul(u2, t));
  const center = add(c.p, mul(unit(add(u1, u2)), r / Math.sin(theta / 2)));
  let a0 = angleOf(center, t1);
  let a1 = angleOf(center, t2);
  // 左回りで短いほうの弧にする
  if (normAngle(a1 - a0) > Math.PI) [a0, a1] = [a1, a0];
  return [
    { ...l1, a: c.k1, b: t1 },
    { ...l2, a: t2, b: c.k2 },
    { id: newId("da"), type: "arc", kind: l1.kind, c: center, r, a0, a1 },
  ];
}

/** 角を落とす: 2本の線の角を、角から d mm の所で ななめに切る */
export function chamfer(l1: DraftLine, tap1: Vec2, l2: DraftLine, tap2: Vec2, d: number): [DraftLine, DraftLine, DraftLine] | null {
  const c = cornerParts(l1, tap1, l2, tap2);
  if (!c || d <= 0) return null;
  if (d > dist(c.k1, c.p) - MIN_SIZE || d > dist(c.k2, c.p) - MIN_SIZE) return null;
  const t1 = add(c.p, mul(unit(sub(c.k1, c.p)), d));
  const t2 = add(c.p, mul(unit(sub(c.k2, c.p)), d));
  return [
    { ...l1, a: c.k1, b: t1 },
    { ...l2, a: t2, b: c.k2 },
    { id: newId("dl"), type: "line", kind: l1.kind, a: t1, b: t2 },
  ];
}

// ---- とちゅうをけす(部分消し) ----

/** 図形どうしの交わる所(のばさない) */
function crossings(s: DraftCurve, others: DraftShape[]): Vec2[] {
  const out: Vec2[] = [];
  for (const o of others) {
    if (o.id === s.id || !isCurve(o)) continue;
    if (s.type === "line" && o.type === "line") {
      const p = lineLine(s.a, s.b, o.a, o.b);
      if (p) {
        const t = paramOn(s, p);
        const u = paramOn(o, p);
        if (t > -1e-9 && t < 1 + 1e-9 && u > -1e-9 && u < 1 + 1e-9) out.push(p);
      }
    } else if (s.type === "line") {
      const pts = lineCircle(s.a, s.b, (o as DraftCircle).c, (o as DraftCircle).r);
      out.push(...(o.type === "arc" ? pts.filter((p) => onArcSpan(o, angleOf(o.c, p), 1e-6)) : pts));
    } else if (o.type === "line") {
      const pts = lineCircle(o.a, o.b, s.c, s.r);
      out.push(...(s.type === "arc" ? pts.filter((p) => onArcSpan(s, angleOf(s.c, p), 1e-6)) : pts));
    } else {
      let pts = circleCircle(s.c, s.r, o.c, o.r);
      if (s.type === "arc") pts = pts.filter((p) => onArcSpan(s, angleOf(s.c, p), 1e-6));
      if (o.type === "arc") pts = pts.filter((p) => onArcSpan(o, angleOf(o.c, p), 1e-6));
      out.push(...pts);
    }
  }
  return out;
}

/**
 * タップした所の前後の交わる所までを けす。
 * 返すのは、けしたあとに残る図形(0〜2こ)。交わる所がなければ null(ふつうの「けす」を使う)。
 */
export function eraseSegment(s: DraftCurve, tap: Vec2, others: DraftShape[]): DraftCurve[] | null {
  const pts = crossings(s, others);
  if (s.type === "line") {
    const ts = [...new Set(pts.map((p) => paramOn(s, p)).filter((t) => t > 1e-6 && t < 1 - 1e-6))].sort((x, y) => x - y);
    if (!ts.length) return null;
    const tt = paramOn(s, tap);
    const cuts = [0, ...ts, 1];
    const i = cuts.findIndex((t, k) => k < cuts.length - 1 && tt >= t && tt <= cuts[k + 1]);
    const at = (t: number) => add(s.a, mul(sub(s.b, s.a), t));
    const lo = cuts[Math.max(0, i)];
    const hi = cuts[Math.max(0, i) + 1];
    const out: DraftCurve[] = [];
    if (lo > 1e-6) out.push({ ...s, id: newId("dl"), b: at(lo) });
    if (hi < 1 - 1e-6) out.push({ ...s, id: newId("dl"), a: at(hi) });
    return out;
  }
  // 円・円弧: 角度で区切る
  const start = s.type === "arc" ? s.a0 : 0;
  const span = s.type === "arc" ? normAngle(s.a1 - s.a0) || TAU : TAU;
  const rel = (p: Vec2) => normAngle(angleOf(s.c, p) - start);
  const cuts = [...new Set(pts.map(rel).filter((a) => a > 1e-6 && a < span - 1e-6))].sort((x, y) => x - y);
  const ta = rel(tap);
  if (s.type === "circle") {
    if (cuts.length < 2) return null;
    // タップした所をはさむ2つの区切りの間をけし、残りを円弧にする
    const after = cuts.find((a) => a > ta) ?? cuts[0];
    const before = [...cuts].reverse().find((a) => a < ta) ?? cuts[cuts.length - 1];
    return [{ id: newId("da"), type: "arc", kind: s.kind, c: s.c, r: s.r, a0: start + after, a1: start + before }];
  }
  if (!cuts.length) return null;
  const bounds = [0, ...cuts, span];
  const i = bounds.findIndex((a, k) => k < bounds.length - 1 && ta >= a && ta <= bounds[k + 1]);
  const lo = bounds[Math.max(0, i)];
  const hi = bounds[Math.max(0, i) + 1];
  const out: DraftCurve[] = [];
  if (lo > 1e-6) out.push({ ...s, id: newId("da"), a1: start + lo });
  if (hi < span - 1e-6) out.push({ ...s, id: newId("da"), a0: start + hi });
  return out;
}

// ---- まんなかの線・等分 ----

/** 2本の線の まんなかに線を引く(はし どうしの まんなかを結ぶ。向きがちがっても近い はし どうしを使う) */
export function midLine(l1: DraftLine, l2: DraftLine, kind: DraftLine["kind"]): DraftLine | null {
  const straight = dist(l1.a, l2.a) + dist(l1.b, l2.b);
  const crossed = dist(l1.a, l2.b) + dist(l1.b, l2.a);
  const [p, q] = straight <= crossed ? [l2.a, l2.b] : [l2.b, l2.a];
  const a = midpoint(l1.a, p);
  const b = midpoint(l1.b, q);
  return dist(a, b) < MIN_SIZE ? null : { id: newId("dl"), type: "line", kind, a, b };
}

/** 線を n 等分して、n 本の線に区切る(区切りの点に吸いつけるようになる) */
export function divideLine(l: DraftLine, n: number): DraftLine[] | null {
  if (n < 2 || !Number.isInteger(n)) return null;
  const at = (t: number) => add(l.a, mul(sub(l.b, l.a), t));
  return Array.from({ length: n }, (_, i) => ({ ...l, id: newId("dl"), a: at(i / n), b: at((i + 1) / n) }));
}

// ---- うごかす・回す・反転 ----

/** 点を動かす関数で、図形をまるごと動かす(円弧の向きは reflect のとき入れかえる) */
function mapShape(s: DraftShape, f: (p: Vec2) => Vec2, angleMap: (a: number) => number, reflect: boolean): DraftShape {
  switch (s.type) {
    case "line":
      return { ...s, a: f(s.a), b: f(s.b) };
    case "circle":
      return { ...s, c: f(s.c) };
    case "arc": {
      const a0 = angleMap(s.a0);
      const a1 = angleMap(s.a1);
      return reflect ? { ...s, c: f(s.c), a0: a1, a1: a0 } : { ...s, c: f(s.c), a0, a1 };
    }
    case "text":
      return { ...s, at: f(s.at) };
    case "dim":
      return { ...s, a: f(s.a), b: f(s.b), at: f(s.at), mode: reflect || s.mode === "aligned" ? "aligned" : s.mode };
    case "dia":
      return { ...s, c: f(s.c), at: f(s.at) };
    case "hatch":
      return { ...s, loop: s.loop.map(f), holes: s.holes?.map((h) => h.map(f)) };
    case "spline":
      return { ...s, points: s.points.map(f) };
  }
}

export function moveShapes(shapes: DraftShape[], d: Vec2): DraftShape[] {
  return shapes.map((s) => mapShape(s, (p) => add(p, d), (a) => a, false));
}

/** center のまわりに deg 度(左回り)回す。文字は位置だけ回す */
export function rotateShapes(shapes: DraftShape[], center: Vec2, deg: number): DraftShape[] {
  const r = (deg * Math.PI) / 180;
  const [c, sn] = [Math.cos(r), Math.sin(r)];
  const f = (p: Vec2): Vec2 => {
    const q = sub(p, center);
    return [center[0] + q[0] * c - q[1] * sn, center[1] + q[0] * sn + q[1] * c];
  };
  return shapes.map((s) => mapShape(s, f, (a) => a + r, false));
}

/** 線 a–b を鏡にして うつす(反転) */
export function mirrorShapes(shapes: DraftShape[], a: Vec2, b: Vec2): DraftShape[] {
  const u = unit(sub(b, a));
  const f = (p: Vec2): Vec2 => {
    const q = sub(p, a);
    const proj = mul(u, dot(q, u));
    return add(a, sub(mul(proj, 2), q));
  };
  const axis = Math.atan2(u[1], u[0]);
  return shapes.map((s) => mapShape(s, f, (ang) => 2 * axis - ang, true));
}

/** 写し(コピー)にするとき、新しい id をつける */
export const copyShapes = (shapes: DraftShape[]) => shapes.map(withId);
