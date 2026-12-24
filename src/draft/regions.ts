// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図で「タップした所を かこんでいる形」をさがす。2026-12-12 追加(2D-3)。
// 斜線でぬる・面積をはかる に使う。
//
// しくみ: 線・円・円弧を短い線分に分け、交わる所で切って「点と辺のあみ」にする。
// タップした所から右へ線をのばし、最初に当たった辺から、左に面を見ながら いちばん右へ曲がって進むと、
// タップした所を かこむ いちばん小さい形を一周できる(地図の「面」をさがす よくあるやり方)。

import { signedArea, pointInPolygon } from "../sketch/profiles";
import { arcPoints, isCurve, segSeg, splineShapePoints } from "./geometry";
import type { DraftShape, Vec2 } from "./types";

/** 点を同じとみなす細かさ(実物の mm) */
const EPS = 1e-6;
const key = (p: Vec2) => `${Math.round(p[0] / 1e-4)},${Math.round(p[1] / 1e-4)}`;

/** 図形を線分に分ける(円・円弧は 72 分割、曲線は 点の間を 24 分割) */
function toSegments(shapes: DraftShape[]): [Vec2, Vec2][] {
  const out: [Vec2, Vec2][] = [];
  for (const s of shapes) {
    if (s.type === "spline") {
      const pts = splineShapePoints(s);
      for (let i = 0; i + 1 < pts.length; i++) out.push([pts[i], pts[i + 1]]);
      continue;
    }
    if (!isCurve(s)) continue;
    if (s.type === "line") out.push([s.a, s.b]);
    else {
      const pts = s.type === "circle" ? arcPoints(s.c, s.r, 0, Math.PI * 2, 72) : arcPoints(s.c, s.r, s.a0, s.a1, 72);
      for (let i = 0; i + 1 < pts.length; i++) out.push([pts[i], pts[i + 1]]);
    }
  }
  return out;
}

/** 線分を、ほかの線分と交わる所で切る */
function splitAll(segs: [Vec2, Vec2][]): [Vec2, Vec2][] {
  const cuts: number[][] = segs.map(() => [0, 1]);
  for (let i = 0; i < segs.length; i++) {
    for (let j = i + 1; j < segs.length; j++) {
      const p = segSeg(segs[i][0], segs[i][1], segs[j][0], segs[j][1]);
      if (!p) continue;
      for (const [k, s] of [
        [i, segs[i]],
        [j, segs[j]],
      ] as const) {
        const d: Vec2 = [s[1][0] - s[0][0], s[1][1] - s[0][1]];
        const l2 = d[0] * d[0] + d[1] * d[1];
        if (l2 > 0) cuts[k].push(((p[0] - s[0][0]) * d[0] + (p[1] - s[0][1]) * d[1]) / l2);
      }
    }
  }
  const out: [Vec2, Vec2][] = [];
  segs.forEach((s, i) => {
    const ts = [...new Set(cuts[i].map((t) => Math.min(1, Math.max(0, t))))].sort((a, b) => a - b);
    const at = (t: number): Vec2 => [s[0][0] + (s[1][0] - s[0][0]) * t, s[0][1] + (s[1][1] - s[0][1]) * t];
    for (let k = 0; k + 1 < ts.length; k++) if (ts[k + 1] - ts[k] > 1e-9) out.push([at(ts[k]), at(ts[k + 1])]);
  });
  return out;
}

interface Graph {
  pts: Vec2[];
  /** 点ごとに、つながっている点(角度の小さい順) */
  adj: number[][];
}

function buildGraph(segs: [Vec2, Vec2][]): Graph {
  const index = new Map<string, number>();
  const pts: Vec2[] = [];
  const id = (p: Vec2) => {
    const k = key(p);
    let i = index.get(k);
    if (i == null) {
      i = pts.length;
      index.set(k, i);
      pts.push(p);
    }
    return i;
  };
  const adjSet: Set<number>[] = [];
  for (const [a, b] of segs) {
    const [i, j] = [id(a), id(b)];
    if (i === j) continue;
    (adjSet[i] ??= new Set()).add(j);
    (adjSet[j] ??= new Set()).add(i);
  }
  const adj = pts.map((p, i) => {
    const ang = (j: number) => Math.atan2(pts[j][1] - p[1], pts[j][0] - p[0]);
    return [...(adjSet[i] ?? [])].sort((x, y) => ang(x) - ang(y));
  });
  return { pts, adj };
}

/** 辺 u→v の次の辺(v で、来た辺のすぐ右回りにある辺)。左に面を見て進む */
function nextVertex(g: Graph, u: number, v: number): number {
  const list = g.adj[v];
  const i = list.indexOf(u);
  return list[(i - 1 + list.length) % list.length];
}

/** 行って もどるだけの所(とげ)を取る */
function removeSpikes(loop: Vec2[]): Vec2[] {
  let pts = loop;
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i - 1 + pts.length) % pts.length];
      const next = pts[(i + 1) % pts.length];
      if (Math.hypot(prev[0] - next[0], prev[1] - next[1]) < EPS) {
        pts = pts.filter((_, k) => k !== i && k !== (i + 1) % pts.length);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** あみの中の、すべての「左に面を見て一周する道」。点の番号の列で返す */
function allCycles(g: Graph): number[][] {
  const seen = new Set<string>();
  const cycles: number[][] = [];
  g.adj.forEach((list, i) => {
    for (const j of list) {
      if (seen.has(`${i},${j}`)) continue;
      const cyc: number[] = [];
      let [u, v] = [i, j];
      for (let guard = 0; guard < 200000 && !seen.has(`${u},${v}`); guard++) {
        seen.add(`${u},${v}`);
        cyc.push(u);
        [u, v] = [v, nextVertex(g, u, v)];
      }
      cycles.push(cyc);
    }
  });
  return cycles;
}

/** つながっている点の組ごとに、同じ番号をつける */
function components(g: Graph): number[] {
  const comp = new Array<number>(g.pts.length).fill(-1);
  let n = 0;
  for (let s = 0; s < g.pts.length; s++) {
    if (comp[s] >= 0) continue;
    const stack = [s];
    comp[s] = n;
    while (stack.length) {
      const u = stack.pop()!;
      for (const v of g.adj[u]) if (comp[v] < 0) (comp[v] = n), stack.push(v);
    }
    n++;
  }
  return comp;
}

/** タップした所を かこむ形。outer は外のふち(左回り)、holes は中の穴(円の穴など) */
export interface Region {
  outer: Vec2[];
  holes: Vec2[][];
}

/**
 * 点 p を かこむ いちばん小さい形。かこまれていなければ null。
 * 形の中に、はなれた別の形(穴)があれば holes に入れる(斜線は穴をよける)。
 */
export function regionAt(p: Vec2, shapes: DraftShape[]): Region | null {
  const segs = splitAll(toSegments(shapes));
  if (!segs.length) return null;
  const g = buildGraph(segs);
  const comp = components(g);
  const cycles = allCycles(g).map((c) => ({ ids: c, pts: removeSpikes(c.map((i) => g.pts[i])) }));
  // 外のふち: p をふくむ 左回りの道のうち、いちばん小さいもの
  const outer = cycles
    .filter((c) => c.pts.length >= 3 && signedArea(c.pts) > EPS && pointInPolygon(p, c.pts))
    .sort((a, b) => signedArea(a.pts) - signedArea(b.pts))[0];
  if (!outer) return null;
  const outerComp = comp[outer.ids[0]];
  // 穴: ほかの組の「外まわり」(右回りの道)で、外のふちの中にあり、p をふくまないもの
  const candidates = cycles
    .filter((c) => c.pts.length >= 3 && signedArea(c.pts) < -EPS && comp[c.ids[0]] !== outerComp)
    .map((c) => [...c.pts].reverse())
    .filter((h) => pointInPolygon(h[0], outer.pts) && !pointInPolygon(p, h));
  // 穴の中の穴(さらに中の形)は入れない
  const holes = candidates.filter((h) => !candidates.some((o) => o !== h && pointInPolygon(h[0], o)));
  return { outer: outer.pts, holes };
}

/** 形の面積(mm²)。穴の分は引く */
export const regionArea = (r: Region) => Math.abs(signedArea(r.outer)) - r.holes.reduce((s, h) => s + Math.abs(signedArea(h)), 0);
