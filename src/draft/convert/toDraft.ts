// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 組み立てた立体から かいた図(src/kernel/projection.ts の ProjectedView)を、2D製図の線にする。2026-12-25 追加。
// - 第三角法は、正面図の上に平面図、右に右側面図をならべる(はば・高さ・奥行きを そろえる)
// - 見える線は太い線、かくれ線は破線。円には中心線を入れる
// - 円や円弧になっている線は 円・円弧に、だ円などの曲線は「曲線」にする(あとで なおしやすいように)
// もとの図と、組み立てた立体から かき直した図を くらべる関数(sameAsSource)も ここにおく。

import { newId } from "../../doc/ids";
import { distToSegment } from "../../math/vec";
import type { DraftShape, Vec2 } from "../types";
import type { DrawingKind, SourceView } from "./readViews";

/** src/kernel/projection.ts の ProjectedView のうち、ここで使う所 */
export interface ViewLines {
  name: "front" | "top" | "right" | "isometric" | "cabinet";
  visible: Vec2[][];
  hidden: Vec2[][];
  circles: { c: Vec2; r: number }[];
}

interface Box {
  min: Vec2;
  max: Vec2;
}

function boxOf(v: ViewLines): Box | null {
  const pts = [...v.visible, ...v.hidden].flat();
  if (!pts.length) return null;
  return {
    min: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))],
    max: [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))],
  };
}

/** 3つの点を通る円 */
function circleThrough(a: Vec2, b: Vec2, c: Vec2): { c: Vec2; r: number } | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const sq = (p: Vec2) => p[0] * p[0] + p[1] * p[1];
  const x = (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d;
  const y = (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d;
  return { c: [x, y], r: Math.hypot(a[0] - x, a[1] - y) };
}

/** 折れ線を、2D製図の線・円・円弧・曲線にする */
function polylineShapes(line: Vec2[], kind: "thick" | "hidden"): DraftShape[] {
  if (line.length < 2) return [];
  if (line.length === 2) return [{ id: newId("cl"), type: "line", kind, a: line[0], b: line[1] }];
  const first = line[0];
  const last = line[line.length - 1];
  const closed = Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-3;
  // 円・円弧か: 3つの点で円を求め、ほかの点もその円の上にあるか
  const mid = line[Math.floor(line.length / 3)];
  const mid2 = line[Math.floor((2 * line.length) / 3)];
  const circ = circleThrough(first, mid, mid2);
  if (circ && circ.r < 1e5 && line.every((p) => Math.abs(Math.hypot(p[0] - circ.c[0], p[1] - circ.c[1]) - circ.r) < Math.max(0.01, circ.r * 1e-3))) {
    if (closed) return [{ id: newId("cc"), type: "circle", kind, c: circ.c, r: circ.r }];
    const ang = (p: Vec2) => Math.atan2(p[1] - circ.c[1], p[0] - circ.c[0]);
    // 円弧は左回り(a0 → a1)で持つ。点の並びが右回りなら はしを入れかえる
    const turn = (line[1][0] - first[0]) * (line[2][1] - first[1]) - (line[1][1] - first[1]) * (line[2][0] - first[0]);
    const [s, e] = turn >= 0 ? [first, last] : [last, first];
    return [{ id: newId("ca"), type: "arc", kind, c: circ.c, r: circ.r, a0: ang(s), a1: ang(e) }];
  }
  // だ円など: 点を へらして曲線にする(16 こ くらい)
  const step = Math.max(1, Math.round((line.length - 1) / 16));
  const pts = line.filter((_, i) => i % step === 0);
  if (Math.hypot(pts[pts.length - 1][0] - last[0], pts[pts.length - 1][1] - last[1]) > 1e-6) pts.push(last);
  if (closed) pts.pop();
  return [{ id: newId("cs"), type: "spline", kind, points: pts, closed }];
}

/** 円の中心線(十字。円より少し長く) */
function centerMarks(c: Vec2, r: number): DraftShape[] {
  const e = r + Math.max(2, r * 0.2);
  return [
    { id: newId("cm"), type: "line", kind: "center", a: [c[0] - e, c[1]], b: [c[0] + e, c[1]] },
    { id: newId("cm"), type: "line", kind: "center", a: [c[0], c[1] - e], b: [c[0], c[1] + e] },
  ];
}

function viewShapes(v: ViewLines, move: (p: Vec2) => Vec2): DraftShape[] {
  const out: DraftShape[] = [];
  for (const l of v.visible) out.push(...polylineShapes(l.map(move), "thick"));
  for (const l of v.hidden) out.push(...polylineShapes(l.map(move), "hidden"));
  for (const c of v.circles) out.push(...centerMarks(move(c.c), c.r));
  return out;
}

/**
 * かき直した図を、2D製図の線にする。左下が (0, 0) になるように置く。
 * gap は第三角法の図と図の間(実物の mm)。
 */
export function viewsToShapes(views: ViewLines[], kind: DrawingKind, gap: number): { shapes: DraftShape[]; size: Vec2 } {
  if (kind !== "thirdAngle") {
    const v = views[0];
    const b = v && boxOf(v);
    if (!b) return { shapes: [], size: [0, 0] };
    return { shapes: viewShapes(v, (p) => [p[0] - b.min[0], p[1] - b.min[1]]), size: [b.max[0] - b.min[0], b.max[1] - b.min[1]] };
  }
  const front = views.find((v) => v.name === "front");
  const top = views.find((v) => v.name === "top");
  const right = views.find((v) => v.name === "right");
  const fb = front && boxOf(front);
  if (!fb) return { shapes: [], size: [0, 0] };
  const tb = top && boxOf(top);
  const rb = right && boxOf(right);
  const W = fb.max[0] - fb.min[0];
  const H = fb.max[1] - fb.min[1];
  const D = tb ? tb.max[1] - tb.min[1] : 0;
  const shapes: DraftShape[] = [];
  // 正面図は 左下。平面図は 真上(横は正面図と同じずらし方)、右側面図は 真右(縦は正面図と同じずらし方)
  shapes.push(...viewShapes(front!, (p) => [p[0] - fb.min[0], p[1] - fb.min[1]]));
  if (top && tb) shapes.push(...viewShapes(top, (p) => [p[0] - fb.min[0], p[1] - tb.min[1] + H + gap]));
  if (right && rb) shapes.push(...viewShapes(right, (p) => [p[0] - rb.min[0] + W + gap, p[1] - fb.min[1]]));
  const rw = rb ? rb.max[0] - rb.min[0] : 0;
  return { shapes, size: [W + (rb ? gap + rw : 0), H + (tb ? gap + D : 0)] };
}

/**
 * もとの図と、組み立てた立体から かき直した図が 同じか。
 * もとの線の上の点が、かき直した線(見える線・かくれ線)の近くにあるかを調べ、
 * はなれている点が 3% より多ければ「ちがう」とする(反対向きも調べる)。
 */
export function sameAsSource(source: SourceView[], redrawn: ViewLines[]): boolean {
  for (const s of source) {
    const r = redrawn.find((v) => v.name === s.name);
    if (!r) return false;
    // 第三角法の図は、もとの図も かき直した図も 左下をそろえてくらべる
    const rb = boxOf(r);
    if (!rb) return false;
    const pictorial = s.name === "isometric" || s.name === "cabinet";
    const sp = s.lines.flat();
    const sMin: Vec2 = pictorial ? [0, 0] : [Math.min(...sp.map((p) => p[0])), Math.min(...sp.map((p) => p[1]))];
    const rMin: Vec2 = pictorial ? [0, 0] : rb.min;
    const srcLines = s.lines.map((l) => l.map((p): Vec2 => [p[0] - sMin[0], p[1] - sMin[1]]));
    const newLines = [...r.visible, ...r.hidden].map((l) => l.map((p): Vec2 => [p[0] - rMin[0], p[1] - rMin[1]]));
    const size = Math.max(rb.max[0] - rb.min[0], rb.max[1] - rb.min[1]);
    const tol = Math.max(0.3, size * 0.01);
    if (offRatio(srcLines, newLines, tol) > 0.03) return false;
    // かき直した図の 見える線が、もとの図にない(もとの図にない形ができた)
    const newVisible = r.visible.map((l) => l.map((p): Vec2 => [p[0] - rMin[0], p[1] - rMin[1]]));
    if (offRatio(newVisible, srcLines, tol) > 0.03) return false;
  }
  return true;
}

/** a の線の上の点のうち、b の線から tol より はなれている点のわりあい */
function offRatio(a: Vec2[][], b: Vec2[][], tol: number): number {
  let total = 0;
  let off = 0;
  for (const l of a) {
    for (let i = 1; i < l.length; i++) {
      const n = Math.max(1, Math.ceil(Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]) / 1));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const p: Vec2 = [l[i - 1][0] + (l[i][0] - l[i - 1][0]) * t, l[i - 1][1] + (l[i][1] - l[i - 1][1]) * t];
        total++;
        if (!b.some((m) => m.some((q, j) => j > 0 && distToSegment(p, m[j - 1], q) < tol))) off++;
      }
    }
  }
  return total ? off / total : 0;
}
