// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 1つの図(正面図など)の線から「外がわのふち(りんかく)」と「中の穴」を求める。2026-12-25 追加。
// 図の変換(第三角法・等角図・キャビネット図)で、立体を組み立てるのに使う。
//
// 図の中には、面のさかいめの線が何本も入っている(枝分かれ・T字の交わり)。
// スケッチの findProfiles は枝分かれを あつかわないので、ここでは別のやり方をとる:
//   1. 線・円弧を、交わる所とほかの線のはしで切って「辺」にする(円弧は円弧のまま)
//   2. 点と辺のあみ を作り、左に面を見ながら一周する道をぜんぶ たどる
//   3. つながった線のかたまりごとに、いちばん外を回る道(右回りで面積がいちばん大きい道)がりんかく
//   4. ほかのかたまりの中に入っている かたまりのりんかく は「中の穴の候補」
// できた輪は、スケッチと同じ形(src/sketch/profiles.ts の Loop)で返すので、そのまま押し出せる。

import { arcThrough, pointInPolygon, signedArea, type Loop, type LoopSegment } from "../../sketch/profiles";
import { arcEnds, dist, normAngle, splineShapePoints, strokeIntersections } from "../geometry";
import type { DraftArc, DraftCircle, DraftLine, DraftSpline, Vec2 } from "../types";

/** りんかく と、その中にある穴の候補 */
export interface Outline {
  outer: Loop;
  inner: Loop[];
}

/** 点を同じとみなす細かさ(実物の mm) */
const TOL = 1e-3;
const keyOf = (p: Vec2) => `${Math.round(p[0] / TOL)},${Math.round(p[1] / TOL)}`;

type Stroke = DraftLine | DraftCircle | DraftArc | DraftSpline;

/** あみの辺。line は a→b のまっすぐな線、arc は a→b を mid を通る円弧 */
interface Piece {
  a: Vec2;
  b: Vec2;
  mid?: Vec2;
}

// ---- 1. 辺に切る ----

/** 同じ直線の上で重なっている線は1本にまとめる(重なったままだと、あみが こわれる) */
export function mergeCollinear(lines: [Vec2, Vec2][]): [Vec2, Vec2][] {
  const groups = new Map<string, { d: Vec2; o: Vec2; spans: [number, number][] }>();
  for (const [a, b] of lines) {
    const len = dist(a, b);
    if (len < TOL) continue;
    // 向きをそろえる(x が増える向き、たての線は y が増える向き)
    let d: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    if (d[0] < -1e-9 || (Math.abs(d[0]) <= 1e-9 && d[1] < 0)) d = [-d[0], -d[1]];
    // 直線を「向き」と「原点からのきょり」で見分ける
    const off = a[0] * -d[1] + a[1] * d[0];
    const k = `${Math.round(d[0] * 1e4)},${Math.round(d[1] * 1e4)},${Math.round(off / TOL)}`;
    const g = groups.get(k) ?? { d, o: [-d[1] * off, d[0] * off] as Vec2, spans: [] };
    const t = (p: Vec2) => (p[0] - g.o[0]) * g.d[0] + (p[1] - g.o[1]) * g.d[1];
    const [ta, tb] = [t(a), t(b)];
    g.spans.push([Math.min(ta, tb), Math.max(ta, tb)]);
    groups.set(k, g);
  }
  const out: [Vec2, Vec2][] = [];
  for (const g of groups.values()) {
    const spans = g.spans.sort((x, y) => x[0] - y[0]);
    let cur = [...spans[0]] as [number, number];
    const at = (t: number): Vec2 => [g.o[0] + g.d[0] * t, g.o[1] + g.d[1] * t];
    for (const s of spans.slice(1)) {
      if (s[0] <= cur[1] + TOL) cur[1] = Math.max(cur[1], s[1]);
      else {
        out.push([at(cur[0]), at(cur[1])]);
        cur = [...s];
      }
    }
    out.push([at(cur[0]), at(cur[1])]);
  }
  return out;
}

/** 線・円・円弧・曲線を、交わる所で切った辺にする。曲線は短い線に分ける */
function toPieces(strokes: Stroke[]): { pieces: Piece[]; circles: DraftCircle[] } {
  // 曲線は短い線にしてから、線をまとめる
  const rawLines: [Vec2, Vec2][] = [];
  const curves: (DraftCircle | DraftArc)[] = [];
  for (const s of strokes) {
    if (s.type === "line") rawLines.push([s.a, s.b]);
    else if (s.type === "spline") {
      const pts = splineShapePoints(s);
      for (let i = 0; i + 1 < pts.length; i++) rawLines.push([pts[i], pts[i + 1]]);
    } else curves.push(s);
  }
  const lines: DraftLine[] = mergeCollinear(rawLines).map(([a, b], i) => ({ id: `l${i}`, type: "line", kind: "thick", a, b }));
  const all: (DraftLine | DraftCircle | DraftArc)[] = [...lines, ...curves];
  const ends = lines.flatMap((l) => [l.a, l.b]).concat(curves.flatMap((c) => (c.type === "arc" ? arcEnds(c) : [])));

  const pieces: Piece[] = [];
  const lonely: DraftCircle[] = [];
  all.forEach((s, i) => {
    // この線の上にある点: ほかの線との交点と、ほかの線のはし(T字に当たる所)
    const cuts: Vec2[] = [];
    all.forEach((o, j) => {
      if (i !== j) cuts.push(...strokeIntersections(s, o));
    });
    for (const p of ends) if (onStroke(p, s)) cuts.push(p);

    if (s.type === "line") {
      const d: Vec2 = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
      const l2 = d[0] * d[0] + d[1] * d[1];
      const ts = uniqueSorted([0, 1, ...cuts.map((p) => ((p[0] - s.a[0]) * d[0] + (p[1] - s.a[1]) * d[1]) / l2)].map((t) => Math.min(1, Math.max(0, t))));
      const at = (t: number): Vec2 => [s.a[0] + d[0] * t, s.a[1] + d[1] * t];
      for (let k = 0; k + 1 < ts.length; k++) if ((ts[k + 1] - ts[k]) * Math.sqrt(l2) > TOL) pieces.push({ a: at(ts[k]), b: at(ts[k + 1]) });
      return;
    }
    // 円・円弧: 始まりの角度からの開き(0〜span)で切る
    const a0 = s.type === "arc" ? s.a0 : 0;
    const span = s.type === "arc" ? normAngle(s.a1 - s.a0) || Math.PI * 2 : Math.PI * 2;
    const rel = cuts.map((p) => normAngle(Math.atan2(p[1] - s.c[1], p[0] - s.c[0]) - a0)).filter((t) => t <= span + 1e-9);
    if (s.type === "circle" && rel.length === 0) {
      // ほかの線と交わらない円は、それだけで1つの輪
      lonely.push(s);
      return;
    }
    let ts: number[];
    if (s.type === "circle") {
      // 円は 交わる所から一周する。切る所が1つだけのときは、反対側でも切る(同じ点どうしの辺にしない)
      const start = Math.min(...rel);
      const r2 = uniqueSorted(rel.map((t) => t - start));
      ts = r2.length === 1 ? [0, Math.PI, Math.PI * 2] : [...r2, Math.PI * 2];
      ts = ts.map((t) => t + start);
    } else ts = uniqueSorted([0, span, ...rel]);
    const pt = (t: number): Vec2 => [s.c[0] + s.r * Math.cos(a0 + t), s.c[1] + s.r * Math.sin(a0 + t)];
    for (let k = 0; k + 1 < ts.length; k++) {
      if ((ts[k + 1] - ts[k]) * s.r <= TOL) continue;
      pieces.push({ a: pt(ts[k]), b: pt(ts[k + 1]), mid: pt((ts[k] + ts[k + 1]) / 2) });
    }
  });
  return { pieces, circles: lonely };
}

function uniqueSorted(ts: number[]): number[] {
  const s = [...ts].sort((x, y) => x - y);
  return s.filter((t, i) => i === 0 || t - s[i - 1] > 1e-9);
}

/** 点 p が 線・円弧の上(はしもふくむ)にあるか */
function onStroke(p: Vec2, s: DraftLine | DraftCircle | DraftArc): boolean {
  if (s.type === "line") {
    const d: Vec2 = [s.b[0] - s.a[0], s.b[1] - s.a[1]];
    const l2 = d[0] * d[0] + d[1] * d[1];
    if (l2 < 1e-12) return false;
    const t = ((p[0] - s.a[0]) * d[0] + (p[1] - s.a[1]) * d[1]) / l2;
    if (t < -1e-9 || t > 1 + 1e-9) return false;
    return dist(p, [s.a[0] + d[0] * t, s.a[1] + d[1] * t]) < TOL;
  }
  if (Math.abs(dist(p, s.c) - s.r) > TOL) return false;
  if (s.type === "circle") return true;
  const span = normAngle(s.a1 - s.a0) || Math.PI * 2;
  return normAngle(Math.atan2(p[1] - s.c[1], p[0] - s.c[0]) - s.a0) <= span + 1e-6;
}

// ---- 2. あみ と 一周する道 ----

interface HalfEdge {
  from: number;
  to: number;
  piece: Piece;
  /** piece を a→b の向きにたどるか */
  forward: boolean;
  /** 出ていく向きの角度(並べるのに使う) */
  angle: number;
}

/** 辺の上を、はしから少し進んだ点(円弧も まちがえずに並べるため) */
function nearPoint(piece: Piece, forward: boolean): Vec2 {
  const [from, to] = forward ? [piece.a, piece.b] : [piece.b, piece.a];
  if (!piece.mid) return to;
  const arc = arcThrough(from, piece.mid, to);
  return arc ? arc(0.02) : to;
}

function segmentOf(h: HalfEdge): LoopSegment {
  const [from, to] = h.forward ? [h.piece.a, h.piece.b] : [h.piece.b, h.piece.a];
  return h.piece.mid ? { kind: "arc", from, to, mid: h.piece.mid } : { kind: "line", from, to };
}

function polygonOf(segs: LoopSegment[]): Vec2[] {
  const pts: Vec2[] = [];
  for (const s of segs) {
    pts.push(s.from);
    if (s.kind === "arc") {
      const arc = arcThrough(s.from, s.mid, s.to);
      if (arc) for (let i = 1; i < 12; i++) pts.push(arc(i / 12));
    }
  }
  return pts;
}

/**
 * 線の集まりから、かたまりごとの りんかく と 穴の候補 を求める。
 * 入れ子は1だんだけ見る(穴の中の島は、別のりんかく として返す)。
 */
export function outlines(strokes: Stroke[]): Outline[] {
  const { pieces, circles } = toPieces(strokes);
  const index = new Map<string, number>();
  const pts: Vec2[] = [];
  const vid = (p: Vec2) => {
    const k = keyOf(p);
    let i = index.get(k);
    if (i == null) {
      i = pts.length;
      index.set(k, i);
      pts.push(p);
    }
    return i;
  };
  const halves: HalfEdge[] = [];
  const out: number[][] = [];
  for (const piece of pieces) {
    const [i, j] = [vid(piece.a), vid(piece.b)];
    if (i === j) continue;
    for (const forward of [true, false]) {
      const [from, to] = forward ? [i, j] : [j, i];
      const n = nearPoint(piece, forward);
      const p = pts[from];
      halves.push({ from, to, piece, forward, angle: Math.atan2(n[1] - p[1], n[0] - p[0]) });
      (out[from] ??= []).push(halves.length - 1);
    }
  }
  for (const list of out) list?.sort((x, y) => halves[x].angle - halves[y].angle);
  /** 対になる辺(同じ辺の反対向き)。作るときに 2つずつ並べたので、となりの番号 */
  const twin = (h: number) => (h % 2 === 0 ? h + 1 : h - 1);
  /** h のあとに進む辺: 着いた点で、来た辺のすぐ右回りにある辺(左に面を見て進む) */
  const next = (h: number) => {
    const list = out[halves[h].to];
    const k = list.indexOf(twin(h));
    return list[(k - 1 + list.length) % list.length];
  };

  // かたまり(つながった点の組)
  const comp = unionFind(pts.length);
  for (const h of halves) comp.join(h.from, h.to);

  // 一周する道をぜんぶ たどり、かたまりごとに 右回りで面積がいちばん大きい道を りんかく にする
  const seen = new Set<number>();
  const best = new Map<number, { area: number; segs: LoopSegment[] }>();
  halves.forEach((_, start) => {
    if (seen.has(start)) return;
    const cyc: number[] = [];
    for (let h = start, guard = 0; !seen.has(h) && guard < 100000; h = next(h), guard++) {
      seen.add(h);
      cyc.push(h);
    }
    const segs = removeSpikes(cyc).map((h) => segmentOf(halves[h]));
    if (segs.length < 2) return;
    const area = signedArea(polygonOf(segs));
    const c = comp.find(halves[start].from);
    if (area < -1e-9 && (!best.has(c) || area < best.get(c)!.area)) best.set(c, { area, segs });
  });

  // 輪(左回りにそろえる)
  const loops: Loop[] = [...best.values()].map(({ segs }) => {
    const rev = [...segs].reverse().map((s): LoopSegment => (s.kind === "arc" ? { kind: "arc", from: s.to, to: s.from, mid: s.mid } : { kind: "line", from: s.to, to: s.from }));
    const polygon = polygonOf(rev);
    return { kind: "chain", segments: rev, polygon, area: Math.abs(signedArea(polygon)) };
  });
  for (const c of circles) {
    const polygon = Array.from({ length: 48 }, (_, i): Vec2 => [c.c[0] + c.r * Math.cos((i / 48) * Math.PI * 2), c.c[1] + c.r * Math.sin((i / 48) * Math.PI * 2)]);
    loops.push({ kind: "circle", center: c.c, r: c.r, polygon, area: Math.PI * c.r * c.r });
  }
  return nest(loops);
}

/** 行って もどるだけの所(はしが ほかとつながっていない線)を道から取る */
function removeSpikes(cyc: number[]): number[] {
  const twinOf = (h: number) => (h % 2 === 0 ? h + 1 : h - 1);
  const c = [...cyc];
  let changed = true;
  while (changed && c.length > 1) {
    changed = false;
    for (let i = 0; i < c.length; i++) {
      const j = (i + 1) % c.length;
      if (c[j] === twinOf(c[i])) {
        c.splice(Math.max(i, j), 1);
        c.splice(Math.min(i, j), 1);
        changed = true;
        break;
      }
    }
  }
  return c;
}

/** 輪の入れ子: いちばん外(深さ 0・2・…)が りんかく、その すぐ中(深さ 1・3・…)が 穴の候補 */
function nest(loops: Loop[]): Outline[] {
  const sorted = loops.filter((l) => l.area > 1e-6).sort((a, b) => b.area - a.area);
  const parent = sorted.map(() => -1);
  const depth = sorted.map(() => 0);
  sorted.forEach((l, i) => {
    const probe = l.kind === "circle" ? l.center : l.polygon[0];
    for (let j = 0; j < i; j++) {
      if (pointInPolygon(probe, sorted[j].polygon) && !sorted[j].polygon.some((q) => dist(q, probe) < TOL)) {
        depth[i]++;
        parent[i] = j;
      }
    }
  });
  const result = new Map<number, Outline>();
  sorted.forEach((l, i) => {
    if (depth[i] % 2 === 0) result.set(i, { outer: l, inner: [] });
  });
  sorted.forEach((l, i) => {
    if (depth[i] % 2 === 1) result.get(parent[i])?.inner.push(l);
  });
  return [...result.values()];
}

function unionFind(n: number) {
  const p = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => (p[i] === i ? i : (p[i] = find(p[i])));
  return { find, join: (a: number, b: number) => void (p[find(a)] = find(b)) };
}
