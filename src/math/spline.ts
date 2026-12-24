// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

/**
 * 曲線(タップした点を順に通る、なめらかな線)の計算。2026-12-24 追加。
 * 2D製図の「曲線」と、3D の絵(スケッチ)の「曲線」の両方で使う。
 *
 * しくみ: 「セントリペタル(向心)Catmull-Rom 曲線」を使う。
 * - 置いた点を必ず通る(中学生が「ここを通したい」と思った所を通る)
 * - 点の間が ばらばらでも、輪(ループ)や とがった所ができにくい
 * - 点と点の間を 3次ベジェ曲線1本ずつに直せるので、画面(SVG)・DXF・3D(replicad)で同じ形になる
 */

import type { Vec2 } from "../doc/types";

/** 3次ベジェ曲線1本: 始まり・ひかえの点1・ひかえの点2・終わり */
export type Bezier = [Vec2, Vec2, Vec2, Vec2];

/** 同じとみなす点の近さ(mm) */
const SAME = 1e-9;

/** つづけて同じ所にある点を1つにする(タップが重なったとき、計算がこわれないように) */
export function dedupePoints(points: Vec2[], closed = false): Vec2[] {
  const out: Vec2[] = [];
  for (const p of points) {
    const last = out.at(-1);
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > SAME) out.push(p);
  }
  if (closed && out.length > 1 && Math.hypot(out[0][0] - out.at(-1)![0], out[0][1] - out.at(-1)![1]) <= SAME) out.pop();
  return out;
}

/** 曲線を作るのに点が足りているか(閉じた曲線は3つ、閉じていない曲線は2つ) */
export const enoughPoints = (points: Vec2[], closed: boolean) => dedupePoints(points, closed).length >= (closed ? 3 : 2);

/**
 * 点を順に通る曲線を、ベジェ曲線の並びにする。
 * closed なら、最後の点から始めの点へも なめらかにつなぐ。
 */
export function splineBeziers(points: Vec2[], closed: boolean): Bezier[] {
  const p = dedupePoints(points, closed);
  const n = p.length;
  if (n < 2 || (closed && n < 3)) return [];
  // 閉じていない曲線の両はしは、となりの点を反対側に うつした「仮の点」を使う(はしで まっすぐ出ていく)
  const at = (i: number): Vec2 => {
    if (closed) return p[((i % n) + n) % n];
    if (i < 0) return [2 * p[0][0] - p[1][0], 2 * p[0][1] - p[1][1]];
    if (i >= n) return [2 * p[n - 1][0] - p[n - 2][0], 2 * p[n - 1][1] - p[n - 2][1]];
    return p[i];
  };
  const spans = closed ? n : n - 1;
  const out: Bezier[] = [];
  for (let i = 0; i < spans; i++) out.push(spanBezier(at(i - 1), at(i), at(i + 1), at(i + 2)));
  return out;
}

/** p1 から p2 までの1区間を、前後の点 p0・p3 を見て ベジェ曲線にする(α = 0.5) */
function spanBezier(p0: Vec2, p1: Vec2, p2: Vec2, p3: Vec2): Bezier {
  // d1² = |p1-p0|^(2α) = |p1-p0|(α=0.5 のとき)
  const len = (a: Vec2, b: Vec2) => Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), SAME);
  const [s1, s2, s3] = [len(p0, p1), len(p1, p2), len(p2, p3)];
  const [d1, d2, d3] = [Math.sqrt(s1), Math.sqrt(s2), Math.sqrt(s3)];
  const c1 = (k: 0 | 1) => (s1 * p2[k] - s2 * p0[k] + (2 * s1 + 3 * d1 * d2 + s2) * p1[k]) / (3 * d1 * (d1 + d2));
  const c2 = (k: 0 | 1) => (s3 * p1[k] - s2 * p3[k] + (2 * s3 + 3 * d3 * d2 + s2) * p2[k]) / (3 * d3 * (d3 + d2));
  return [p1, [c1(0), c1(1)], [c2(0), c2(1)], p2];
}

/** ベジェ曲線の上の点(t は 0〜1) */
export function bezierPoint([a, b, c, d]: Bezier, t: number): Vec2 {
  const u = 1 - t;
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [w[0] * a[0] + w[1] * b[0] + w[2] * c[0] + w[3] * d[0], w[0] * a[1] + w[1] * b[1] + w[2] * c[1] + w[3] * d[1]];
}

/** ベジェ曲線の向きを反対にする(終わりから始まりへ) */
export const reverseBezier = ([a, b, c, d]: Bezier): Bezier => [d, c, b, a];

/**
 * 曲線を、短い線の点列にする(当たり判定・面積・斜線・DXF などに使う)。
 * steps は 点と点の1区間を何本の線に分けるか。閉じた曲線は、最後に始めの点をもう一度入れる。
 */
export function splinePolyline(points: Vec2[], closed: boolean, steps = 16): Vec2[] {
  const bz = splineBeziers(points, closed);
  if (!bz.length) return dedupePoints(points, closed);
  const out: Vec2[] = [bz[0][0]];
  for (const b of bz) for (let i = 1; i <= steps; i++) out.push(i === steps ? b[3] : bezierPoint(b, i / steps));
  return out;
}

/** 曲線の SVG の path(d)。map で画面の座標に直す */
export function splineSvgPath(points: Vec2[], closed: boolean, map: (p: Vec2) => Vec2): string {
  const bz = splineBeziers(points, closed);
  if (!bz.length) return "";
  const P = (p: Vec2) => map(p).map((v) => Math.round(v * 100) / 100).join(",");
  return `M${P(bz[0][0])}` + bz.map((b) => `C${P(b[1])} ${P(b[2])} ${P(b[3])}`).join("") + (closed ? "Z" : "");
}

/**
 * 指でなぞった線を、少ない点にする(ダグラス・ポイカー法)。
 * tol より近い ゆれは けずる。はしの2点は のこす。
 */
export function simplifyStroke(points: Vec2[], tol: number): Vec2[] {
  const p = dedupePoints(points);
  if (p.length <= 2) return p;
  const keep = new Array<boolean>(p.length).fill(false);
  keep[0] = keep[p.length - 1] = true;
  const stack: [number, number][] = [[0, p.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    let best = -1;
    let bestD = tol;
    for (let k = i + 1; k < j; k++) {
      const d = distToSeg(p[k], p[i], p[j]);
      if (d > bestD) {
        bestD = d;
        best = k;
      }
    }
    if (best >= 0) {
      keep[best] = true;
      stack.push([i, best], [best, j]);
    }
  }
  return p.filter((_, i) => keep[i]);
}

function distToSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** 点列(折れ線)で、点 p にいちばん近い点 */
export function nearestOnPolyline(p: Vec2, poly: Vec2[]): { at: Vec2; d: number } {
  let best: { at: Vec2; d: number } = { at: poly[0] ?? p, d: poly[0] ? Math.hypot(p[0] - poly[0][0], p[1] - poly[0][1]) : Infinity };
  for (let i = 0; i + 1 < poly.length; i++) {
    const [a, b] = [poly[i], poly[i + 1]];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    const q: Vec2 = [a[0] + t * dx, a[1] + t * dy];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.d) best = { at: q, d };
  }
  return best;
}
