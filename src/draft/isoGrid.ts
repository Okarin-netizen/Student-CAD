// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 斜眼紙(等角図をかくための、30° ななめの方眼)。2026-12-22 追加。
//
// 目の形: 正三角形をしきつめたマス。線は 3 つの向き(30°・90°(たて)・150°)。
// 1マスの1辺 s は 四角い方眼と同じ「目もり」の長さ(実物の mm)なので、
// 等角図の 3 つの軸(横の2つの向きと、たて)にそって数えたマスの数 × s が、そのまま実物の長さになる。
//
// 目の交点(格子点)は、u = s·(cos30°, sin30°) と v = s·(0, 1) を使って i·u + j·v と書ける。
// 用紙の左下 (0, 0) を交点の1つにする。

import type { Vec2 } from "./types";

const COS30 = Math.cos(Math.PI / 6);
const TAN30 = Math.tan(Math.PI / 6);

/** 等角図の 3 つの軸の向き(単位ベクトル): 右上 30°・たて 90°・左上 150° */
export const ISO_DIRS: Vec2[] = [
  [COS30, 0.5],
  [0, 1],
  [-COS30, 0.5],
];

/** 点 p にいちばん近い 斜眼紙の目の交点。s はマスの1辺(実物の mm) */
export function nearestIsoPoint(p: Vec2, s: number): Vec2 {
  const w = s * COS30; // たての線どうしの間
  const i0 = Math.floor(p[0] / w);
  let best: Vec2 = [0, 0];
  let bestD = Infinity;
  // となりの たての線 2〜3 本の上で、いちばん近い交点をくらべる(三角のマスなので これで足りる)
  for (let i = i0 - 1; i <= i0 + 2; i++) {
    const x = i * w;
    const y0 = (i * s) / 2; // この たての線の上の交点は y0 + j·s
    const y = y0 + Math.round((p[1] - y0) / s) * s;
    const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = [x, y];
    }
  }
  return best;
}

/**
 * 線の向きを 等角図の軸(30°・90°・150°)にそろえる。四角い方眼の straighten の斜眼紙版。
 * force なら いちばん近い軸に必ずそろえる。そうでなければ、軸から 4° 以内のときだけ そろえる(手のぶれを直す)。
 * step を渡すと、長さを step(1マス)ごとに丸める(目の交点から引けば、交点でとまる)。
 */
export function isoStraighten(from: Vec2, to: Vec2, force: boolean, step = 0): Vec2 {
  const d: Vec2 = [to[0] - from[0], to[1] - from[1]];
  const len = Math.hypot(d[0], d[1]);
  if (len < 1e-9) return to;
  let bestDir = ISO_DIRS[0];
  let bestCos = -1;
  for (const dir of ISO_DIRS) {
    const c = Math.abs(d[0] * dir[0] + d[1] * dir[1]) / len;
    if (c > bestCos) {
      bestCos = c;
      bestDir = dir;
    }
  }
  const tol = Math.cos((4 * Math.PI) / 180);
  if (!force && bestCos < tol) return to;
  let t = d[0] * bestDir[0] + d[1] * bestDir[1];
  if (step > 0) t = Math.round(t / step) * step;
  return [from[0] + bestDir[0] * t, from[1] + bestDir[1] * t];
}

export interface GridSegment {
  a: Vec2;
  b: Vec2;
  /** 5マスごとの こい線 */
  major: boolean;
}

/** 直線 y = k·x + c を、四角 [0, W]×[0, H] の中だけの線分にする(入らなければ null) */
function clipSloped(k: number, c: number, W: number, H: number): [Vec2, Vec2] | null {
  // x の はんい: 0〜W と、0 ≤ k·x + c ≤ H の重なり
  let x0 = 0;
  let x1 = W;
  const xa = (0 - c) / k;
  const xb = (H - c) / k;
  x0 = Math.max(x0, Math.min(xa, xb));
  x1 = Math.min(x1, Math.max(xa, xb));
  if (x1 - x0 < 1e-9) return null;
  return [
    [x0, k * x0 + c],
    [x1, k * x1 + c],
  ];
}

/**
 * 用紙(実物の mm で W×H)の中の 斜眼紙の線。線が多すぎる(とても小さくうつした)ときは 空にする。
 * 向きは たて・30°・150° の3つ。5マスごとに こい線にする。
 */
export function isoGridLines(W: number, H: number, s: number, max = 400): GridSegment[] {
  const w = s * COS30;
  const nx = Math.floor(W / w);
  const nc = Math.ceil((H + W * TAN30) / s);
  if (nx > max || nc > max * 2) return [];
  const out: GridSegment[] = [];
  // たての線: x = i·w
  for (let i = 0; i <= nx; i++) out.push({ a: [i * w, 0], b: [i * w, H], major: i % 5 === 0 });
  // 30° の線: y = x·tan30° + j·s(j は マイナスから)
  const jMin = Math.floor((-W * TAN30) / s);
  for (let j = jMin; j * s <= H; j++) {
    const seg = clipSloped(TAN30, j * s, W, H);
    if (seg) out.push({ a: seg[0], b: seg[1], major: ((j % 5) + 5) % 5 === 0 });
  }
  // 150° の線: y = -x·tan30° + j·s
  for (let j = 0; j * s <= H + W * TAN30; j++) {
    const seg = clipSloped(-TAN30, j * s, W, H);
    if (seg) out.push({ a: seg[0], b: seg[1], major: j % 5 === 0 });
  }
  return out;
}
