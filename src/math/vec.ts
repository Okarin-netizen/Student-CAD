// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

/**
 * 2D・3D のベクトル計算(足す・かける・内積・外積・長さ)。
 * いろいろなファイルで同じ計算を書いていたので、ここにまとめた。
 */

import type { Vec2, Vec3 } from "../doc/types";

// ---- 3D ----

export const add3 = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale3 = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot3 = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** 長さ 1 にする(長さ 0 のときはそのまま返す) */
export const normalize3 = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
/** 2点の距離 */
export const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

// ---- 2D ----

/** 点 p から線分 a–b までの一番近い距離 */
export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * 線分 a–b の上で、点 p に近く、x か y が目もり(step の倍数)になる点。2026-12-22 追加。
 * 線の上をタップしたとき、15.37 のような半はんぱな位置ではなく、きりのいい位置に置くため。
 * 線の上にそういう点がない(短すぎる・目もりが 0)ときは、線の上でいちばん近い点を返す。
 */
export function gridPointOnSegment(p: Vec2, a: Vec2, b: Vec2, step: number): Vec2 {
  const d: Vec2 = [b[0] - a[0], b[1] - a[1]];
  const len2 = d[0] * d[0] + d[1] * d[1];
  const t0 = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / len2));
  const near: Vec2 = [a[0] + d[0] * t0, a[1] + d[1] * t0];
  if (!(step > 0) || len2 === 0) return near;
  let best: Vec2 | null = null;
  let bestD = step; // 1目もりより遠くへは動かさない
  for (const k of [0, 1] as const) {
    if (Math.abs(d[k]) < 1e-12) continue; // この向きには目もりをまたがない
    for (const v of [Math.floor(near[k] / step) * step, Math.ceil(near[k] / step) * step]) {
      const t = (v - a[k]) / d[k];
      if (t < -1e-9 || t > 1 + 1e-9) continue;
      const q: Vec2 = [a[0] + d[0] * t, a[1] + d[1] * t];
      q[k] = v; // 計算のずれで 9.999999 にならないように
      const dq = Math.hypot(q[0] - near[0], q[1] - near[1]);
      if (dq < bestD) {
        bestD = dq;
        best = q;
      }
    }
  }
  return best ?? near;
}
