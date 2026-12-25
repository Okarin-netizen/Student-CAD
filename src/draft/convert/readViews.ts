// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図でかいた図(第三角法・等角図・キャビネット図)を読んで、立体を組み立てる材料にする。2026-12-25 追加。
//
// 立体の座標: X = はば(右)、Y = 奥行き(奥)、Z = 高さ(上)。どの向きも いちばん小さい所を 0 にする。
// 組み立て方(src/kernel/fromViews.ts): 正面図・平面図・右側面図の りんかく を それぞれの向きに押し出し、
// 3つの重なった所を立体にする。図の中の円などの輪は、ほかの図に かくれ線があれば「通りぬける穴」にする。
//
// - 第三角法: 線のかたまりを3つ(正面図・その上の平面図・その右の右側面図)さがす。右側面図はなくてもよい
// - 等角図・キャビネット図: 軸にそった線を たどって、角の点の立体の座標を求める。
//   そこから正面・上・右から見た図の りんかく を作る(見えない所は わからないので、ふつうの形とみなす)
//
// 図だけでは立体が1つに決まらないことがある(穴が通りぬけるか、など)。そのときは いちばん ふつうの形にして、
// 組み立てた立体から もとの図を かき直して くらべ、ちがう所があれば知らせる(src/draft/convert/toDraft.ts)。

import type { Loop } from "../../sketch/profiles";
import { dist, isStroke } from "../geometry";
import type { DraftShape, Vec2 } from "../types";
import { mergeCollinear, outlines, type Outline } from "./outline";

export type DrawingKind = "thirdAngle" | "isometric" | "cabinet";
type Vec3 = [number, number, number];

export const KIND_LABEL: Record<DrawingKind, string> = {
  thirdAngle: "第三角法",
  isometric: "等角図",
  cabinet: "キャビネット図",
};

/** 3つの向きから見た図の りんかく(立体の座標の mm) */
export interface ViewSet {
  /** 正面図(紙の横 = X、縦 = Z) */
  front: Outline[];
  /** 平面図(紙の横 = X、縦 = Y) */
  top: Outline[];
  /** 右側面図(紙の横 = Y、縦 = Z)。ないときは空 */
  right: Outline[];
  /** 通りぬける穴: どの図の向きに、どの形でぬくか */
  holes: { view: "front" | "top" | "right"; loop: Loop }[];
  /** 立体の大きさ [はば X, 奥行き Y, 高さ Z] */
  size: Vec3;
}

/** もとの図の線(くらべるため)。座標は かき直した図と同じ向き・同じ原点 */
export interface SourceView {
  name: "front" | "top" | "right" | "isometric" | "cabinet";
  /** 外形線(太い線)とかくれ線を 折れ線にしたもの */
  lines: Vec2[][];
}

export type ReadResult =
  | {
      ok: true;
      views: ViewSet;
      /** もとの図(くらべるため) */
      source: SourceView[];
      /** もとの図がかいてあった所(用紙の上の、実物の mm) */
      area: { min: Vec2; max: Vec2 };
      /** 気をつけること(読めなかった線など) */
      notes: string[];
    }
  | { ok: false; reason: string };

/** 形の線として読むもの: 太い線とかくれ線の 線・円・円弧・曲線 */
const isFormLine = (s: DraftShape) => isStroke(s) && (s.kind === "thick" || s.kind === "hidden");

// ---- 図の種類を見分ける ----

/**
 * かいてある図の種類を見当つける。
 * 30°・150° の線が多ければ等角図、45° の線があればキャビネット図、横・縦だけなら第三角法。
 */
export function guessKind(shapes: DraftShape[]): DrawingKind | null {
  const lines = shapes.filter(isFormLine).filter((s) => s.type === "line");
  if (!shapes.some(isFormLine)) return null;
  let iso = 0;
  let cab = 0;
  for (const l of lines) {
    if (l.type !== "line") continue;
    const deg = ((Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0]) * 180) / Math.PI + 360) % 180;
    if (Math.abs(deg - 30) < 2 || Math.abs(deg - 150) < 2) iso++;
    else if (Math.abs(deg - 45) < 2) cab++;
  }
  if (iso > 0 && iso >= cab) return "isometric";
  if (cab > 0) return "cabinet";
  return "thirdAngle";
}

// ---- 第三角法 ----

interface Box {
  min: Vec2;
  max: Vec2;
}

/** 線のかたまり(1つの図) */
interface Cluster {
  shapes: DraftShape[];
  box: Box;
}

const strokeBox = (s: DraftShape): Box => {
  const pts = strokePolyline(s);
  return {
    min: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1]))],
    max: [Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))],
  };
};

/** 線・円・円弧・曲線を折れ線にする */
function strokePolyline(s: DraftShape): Vec2[] {
  if (s.type === "line") return [s.a, s.b];
  if (s.type === "circle" || s.type === "arc") {
    const a0 = s.type === "arc" ? s.a0 : 0;
    let span = s.type === "arc" ? s.a1 - s.a0 : Math.PI * 2;
    while (span <= 0) span += Math.PI * 2;
    return Array.from({ length: 37 }, (_, i): Vec2 => [s.c[0] + s.r * Math.cos(a0 + (span * i) / 36), s.c[1] + s.r * Math.sin(a0 + (span * i) / 36)]);
  }
  if (s.type === "spline") return s.closed ? [...s.points, s.points[0]] : s.points;
  return [];
}

const overlaps = (a: Box, b: Box, gap: number) => a.min[0] <= b.max[0] + gap && b.min[0] <= a.max[0] + gap && a.min[1] <= b.max[1] + gap && b.min[1] <= a.max[1] + gap;
const unite = (a: Box, b: Box): Box => ({ min: [Math.min(a.min[0], b.min[0]), Math.min(a.min[1], b.min[1])], max: [Math.max(a.max[0], b.max[0]), Math.max(a.max[1], b.max[1])] });

/** ふれあっている線を まとめて、図ごとの かたまりにする */
function clusters(shapes: DraftShape[]): Cluster[] {
  let groups: Cluster[] = shapes.map((s) => ({ shapes: [s], box: strokeBox(s) }));
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (overlaps(groups[i].box, groups[j].box, 0.5)) {
          groups[i] = { shapes: [...groups[i].shapes, ...groups[j].shapes], box: unite(groups[i].box, groups[j].box) };
          groups.splice(j, 1);
          merged = true;
          break;
        }
      }
    }
  }
  groups = groups.filter((g) => g.box.max[0] - g.box.min[0] > 1e-3 && g.box.max[1] - g.box.min[1] > 1e-3);
  return groups;
}

/** 2つの はんい が そろっているか(図のずれは 大きさの 3% か 1mm まで ゆるす) */
const aligned = (a0: number, a1: number, b0: number, b1: number) => {
  const tol = Math.max(1, 0.03 * Math.max(a1 - a0, b1 - b0));
  return Math.abs(a0 - b0) <= tol && Math.abs(a1 - b1) <= tol;
};

/** 正面図・平面図・右側面図の組をさがす */
function findThirdAngle(groups: Cluster[]): { front: Cluster; top: Cluster | null; right: Cluster | null } | null {
  let best: { front: Cluster; top: Cluster | null; right: Cluster | null; score: number } | null = null;
  for (const f of groups) {
    const tops = groups.filter((t) => t !== f && t.box.min[1] >= f.box.max[1] - 0.5 && aligned(f.box.min[0], f.box.max[0], t.box.min[0], t.box.max[0]));
    const rights = groups.filter((r) => r !== f && r.box.min[0] >= f.box.max[0] - 0.5 && aligned(f.box.min[1], f.box.max[1], r.box.min[1], r.box.max[1]));
    // いちばん近いものを使う
    const top = tops.sort((a, b) => a.box.min[1] - b.box.min[1])[0] ?? null;
    const right = rights.sort((a, b) => a.box.min[0] - b.box.min[0])[0] ?? null;
    const score = (top ? 1 : 0) + (right ? 1 : 0);
    if (score === 0) continue;
    if (!best || score > best.score) best = { front: f, top, right, score };
  }
  return best;
}

export function readThirdAngle(shapes: DraftShape[]): ReadResult {
  const form = shapes.filter(isFormLine);
  if (!form.length) return { ok: false, reason: "太い線(外形線)でかいた図がありません" };
  const groups = clusters(form);
  const set = findThirdAngle(groups);
  if (!set) {
    return {
      ok: false,
      reason:
        groups.length < 2
          ? "第三角法の図が1つしか見つかりません。正面図の上に平面図、右に右側面図をかいてください"
          : "正面図・平面図・右側面図の ならびが見つかりません。平面図は正面図の真上に、右側面図は真右に、はばと高さをそろえてかいてください",
    };
  }
  const { front, top, right } = set;
  const notes: string[] = [];
  const W = front.box.max[0] - front.box.min[0];
  const H = front.box.max[1] - front.box.min[1];
  const D = top ? top.box.max[1] - top.box.min[1] : right!.box.max[0] - right!.box.min[0];
  if (top && right && Math.abs(D - (right.box.max[0] - right.box.min[0])) > Math.max(1, 0.03 * D)) {
    notes.push("平面図と右側面図で、奥行きの長さが ちがいます(平面図の長さを使いました)");
  }
  if (!top) notes.push("平面図が見つからないので、正面図と右側面図だけから考えました");
  if (!right) notes.push("右側面図が見つからないので、正面図と平面図だけから考えました");

  // 図ごとに、紙の座標 → 立体の座標(その図の横・縦)
  const local = (c: Cluster) => (p: Vec2): Vec2 => [p[0] - c.box.min[0], p[1] - c.box.min[1]];
  const view = (c: Cluster | null) => {
    if (!c) return { outlines: [] as Outline[], hidden: [] as Vec2[][], lines: [] as Vec2[][] };
    const map = local(c);
    const moved = c.shapes.map((s) => moveStroke(s, map));
    const thick = moved.filter((s) => s.kind === "thick");
    return {
      outlines: outlines(thick.filter(isStroke) as Parameters<typeof outlines>[0]),
      hidden: moved.filter((s) => s.kind === "hidden").map(strokePolyline),
      lines: moved.map(strokePolyline),
    };
  };
  const f = view(front);
  const t = view(top);
  const r = view(right);
  if (!f.outlines.length) return { ok: false, reason: "正面図の外形が閉じていません。太い線のすき間をなくしてください" };
  if (top && !t.outlines.length) return { ok: false, reason: "平面図の外形が閉じていません。太い線のすき間をなくしてください" };
  if (right && !r.outlines.length) return { ok: false, reason: "右側面図の外形が閉じていません。太い線のすき間をなくしてください" };

  // 穴: ある図の中の輪が、ほかの図で かくれ線になっていれば 通りぬける穴
  const holes: ViewSet["holes"] = [];
  // 図ごとの横・縦が 立体のどの軸か(0 = X、1 = Y、2 = Z)
  const axes = { front: [0, 2], top: [0, 1], right: [1, 2] } as const;
  const hiddenOf = { front: f.hidden, top: t.hidden, right: r.hidden };
  const present = { front: true, top: !!top, right: !!right };
  for (const name of ["front", "top", "right"] as const) {
    const v = name === "front" ? f : name === "top" ? t : r;
    for (const o of v.outlines) {
      for (const loop of o.inner) {
        const through = (["front", "top", "right"] as const)
          .filter((w) => w !== name && present[w])
          .some((w) => hiddenAtEdges(loop, axes[name], axes[w], hiddenOf[w]));
        if (through) holes.push({ view: name, loop });
        else notes.push(`${VIEW_LABEL[name]}の中の形(穴か出っぱりか)は、ほかの図にかくれ線がないので、穴にしませんでした`);
      }
    }
  }

  const source: SourceView[] = [
    { name: "front", lines: f.lines },
    ...(top ? [{ name: "top" as const, lines: t.lines }] : []),
    ...(right ? [{ name: "right" as const, lines: r.lines }] : []),
  ];
  const area = [front, top, right].filter((c): c is Cluster => !!c).map((c) => c.box).reduce(unite);
  return { ok: true, views: { front: f.outlines, top: t.outlines, right: r.outlines, holes, size: [W, D, H] }, source, area, notes };
}

const VIEW_LABEL = { front: "正面図", top: "平面図", right: "右側面図" } as const;

/**
 * 輪 loop(図 from の中)の はし の位置に、図 to のかくれ線があるか。
 * 2つの図が共通にもつ軸(例: 平面図と正面図なら X)で、輪の いちばん小さい所・大きい所 に かくれ線があれば true。
 */
function hiddenAtEdges(loop: Loop, fromAxes: readonly number[], toAxes: readonly number[], hidden: Vec2[][]): boolean {
  const shared = fromAxes.find((a) => toAxes.includes(a));
  if (shared === undefined) return false;
  const iFrom = fromAxes.indexOf(shared);
  const iTo = toAxes.indexOf(shared);
  const vals = loop.polygon.map((p) => p[iFrom]);
  const [lo, hi] = [Math.min(...vals), Math.max(...vals)];
  const tol = Math.max(0.3, 0.02 * (hi - lo));
  // かくれ線のうち、共通の軸の向きに直角な(共通の軸の値が変わらない)線の位置
  const at = hidden.filter((l) => l.length >= 2 && Math.abs(l[0][iTo] - l[l.length - 1][iTo]) < 1e-3).map((l) => l[0][iTo]);
  return at.some((v) => Math.abs(v - lo) < tol) || at.some((v) => Math.abs(v - hi) < tol);
}

/** 線の点を うつす(図ごとの座標にする) */
function moveStroke(s: DraftShape, map: (p: Vec2) => Vec2): DraftShape {
  if (s.type === "line") return { ...s, a: map(s.a), b: map(s.b) };
  if (s.type === "circle" || s.type === "arc") return { ...s, c: map(s.c) };
  if (s.type === "spline") return { ...s, points: s.points.map(map) };
  return s;
}

// ---- 等角図・キャビネット図 ----

/** 立体の軸(X・Y・Z)が、紙の上でどちら向きに、どれだけの長さになるか(1mm あたり) */
export const PICTORIAL_AXES: Record<"isometric" | "cabinet", [Vec2, Vec2, Vec2]> = {
  // 等角図: はば X は右下 30°、奥行き Y は右上 30°、高さ Z は上。長さは そのまま(src/kernel/projection.ts と同じ)
  isometric: [
    [Math.cos(Math.PI / 6), -0.5],
    [Math.cos(Math.PI / 6), 0.5],
    [0, 1],
  ],
  // キャビネット図: はばは右、高さは上、奥行きは右上 45° に半分の長さ
  cabinet: [
    [1, 0],
    [0.5 * Math.SQRT1_2, 0.5 * Math.SQRT1_2],
    [0, 1],
  ],
};

/** 立体の点を、等角図・キャビネット図の紙の上の点にする */
export const pictorialPoint = (kind: "isometric" | "cabinet", p: Vec3): Vec2 => {
  const ax = PICTORIAL_AXES[kind];
  return [ax[0][0] * p[0] + ax[1][0] * p[1] + ax[2][0] * p[2], ax[0][1] * p[0] + ax[1][1] * p[1] + ax[2][1] * p[2]];
};

/** 線の向きが、どの軸にそっているか(ずれは 2° まで)。軸の番号と、立体での長さ(向きつき) */
function axisOf(kind: "isometric" | "cabinet", a: Vec2, b: Vec2): { axis: number; length: number } | null {
  const d: Vec2 = [b[0] - a[0], b[1] - a[1]];
  const len = Math.hypot(d[0], d[1]);
  if (len < 1e-6) return null;
  const cos2 = Math.cos((2 * Math.PI) / 180);
  for (let axis = 0; axis < 3; axis++) {
    const v = PICTORIAL_AXES[kind][axis];
    const vl = Math.hypot(v[0], v[1]);
    const c = (d[0] * v[0] + d[1] * v[1]) / (len * vl);
    if (Math.abs(c) >= cos2) return { axis, length: (Math.sign(c) * len) / vl };
  }
  return null;
}

export function readPictorial(shapes: DraftShape[], kind: "isometric" | "cabinet"): ReadResult {
  const form = shapes.filter(isFormLine);
  const notes: string[] = [];
  const curves = form.filter((s) => s.type !== "line").length;
  if (curves) notes.push(`円・円弧・曲線(${curves} 本)は読めないので、まっすぐな線だけで考えました`);
  const lines = mergeCollinear(form.flatMap((s) => (s.type === "line" ? [[s.a, s.b] as [Vec2, Vec2]] : [])));
  if (lines.length < 3) return { ok: false, reason: `${KIND_LABEL[kind]}の線(太い線)がありません` };

  // 点(線のはし)に番号をつける
  const KEY = 0.01;
  const index = new Map<string, number>();
  const pts: Vec2[] = [];
  const vid = (p: Vec2) => {
    const k = `${Math.round(p[0] / KEY)},${Math.round(p[1] / KEY)}`;
    let i = index.get(k);
    if (i == null) {
      i = pts.length;
      index.set(k, i);
      pts.push(p);
    }
    return i;
  };
  const edges = lines.map(([a, b]) => ({ a: vid(a), b: vid(b), ax: axisOf(kind, a, b) }));

  // 軸にそった線を たどって、点の立体の座標を決める
  const pos: (Vec3 | undefined)[] = pts.map(() => undefined);
  let conflicts = 0;
  const spread = (start: number) => {
    const queue = [start];
    while (queue.length) {
      const u = queue.shift()!;
      for (const e of edges) {
        if (!e.ax || (e.a !== u && e.b !== u)) continue;
        const v = e.a === u ? e.b : e.a;
        const sign = e.a === u ? 1 : -1;
        const p = [...pos[u]!] as Vec3;
        p[e.ax.axis] += sign * e.ax.length;
        if (!pos[v]) {
          pos[v] = p;
          queue.push(v);
        } else if (Math.hypot(pos[v]![0] - p[0], pos[v]![1] - p[1], pos[v]![2] - p[2]) > 0.5) conflicts++;
      }
    }
  };
  // いちばん多くの線につながる点から始める
  const degree = pts.map((_, i) => edges.filter((e) => e.ax && (e.a === i || e.b === i)).length);
  const start = degree.indexOf(Math.max(...degree));
  pos[start] = [0, 0, 0];
  spread(start);
  // とちゅうで ほかの線に当たって終わっている線(T字)は、当たった線の上の点として決める
  for (let changed = true; changed; ) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      if (pos[i]) continue;
      const host = edges.find((e) => e.ax && pos[e.a] && pos[e.b] && onSegment(pts[i], pts[e.a], pts[e.b]));
      if (!host) continue;
      const t = dist(pts[host.a], pts[i]) / dist(pts[host.a], pts[host.b]);
      const [pa, pb] = [pos[host.a]!, pos[host.b]!];
      pos[i] = [pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t];
      spread(i);
      changed = true;
    }
  }
  if (conflicts) notes.push("線の長さが合わない所があります(マス目にそって かくと正しく読めます)");
  const known = edges.filter((e) => pos[e.a] && pos[e.b]);
  const lost = edges.length - known.length;
  if (lost) notes.push(`ほかの線とつながっていない線(${lost} 本)は使いませんでした`);
  if (known.length < 3) return { ok: false, reason: `${KIND_LABEL[kind]}として読めませんでした。線を${kind === "isometric" ? "斜眼紙のマス目(右上・たて・左上)" : "横・たて・右上 45°"}にそって、角でつないでかいてください` };

  // 立体の座標を 0 から始まるようにする
  const used = [...new Set(known.flatMap((e) => [e.a, e.b]))];
  const lo: Vec3 = [0, 1, 2].map((k) => Math.min(...used.map((i) => pos[i]![k]))) as Vec3;
  const p3 = (i: number): Vec3 => [pos[i]![0] - lo[0], pos[i]![1] - lo[1], pos[i]![2] - lo[2]];
  const segs3 = known.map((e): [Vec3, Vec3] => [p3(e.a), p3(e.b)]);
  const size = [0, 1, 2].map((k) => Math.max(...used.map((i) => p3(i)[k]))) as Vec3;
  if (size.some((v) => v < 1e-3)) return { ok: false, reason: "はば・奥行き・高さの どれかが 0 になりました。立体の3つの向きの線をかいてください" };

  // 正面・上・右から見た りんかく(軸を2つ選んで、残りの軸の向きにつぶす)
  const flat = (i: number, j: number) =>
    outlines(
      segs3
        .map(([a, b]): [Vec2, Vec2] => [
          [a[i], a[j]],
          [b[i], b[j]],
        ])
        .filter(([a, b]) => dist(a, b) > 1e-3)
        .map(([a, b], k) => ({ id: `s${k}`, type: "line" as const, kind: "thick" as const, a, b })),
    );
  const views: ViewSet = { front: flat(0, 2), top: flat(0, 1), right: flat(1, 2), holes: [], size };
  if (!views.front.length || !views.top.length || !views.right.length) {
    return { ok: false, reason: `${KIND_LABEL[kind]}から形が読めませんでした。見えている面のふちを、すき間なく かいてください` };
  }

  // もとの図を、かき直す図と同じ原点にそろえる(点の 紙の位置 − 立体の点をうつした位置)
  const pin = used[0];
  const want = pictorialPoint(kind, p3(pin));
  const off: Vec2 = [pts[pin][0] - want[0], pts[pin][1] - want[1]];
  const source: SourceView[] = [{ name: kind, lines: form.map(strokePolyline).map((l) => l.map((p): Vec2 => [p[0] - off[0], p[1] - off[1]])) }];
  const area = form.map(strokeBox).reduce(unite);
  return { ok: true, views, source, area, notes };
}

function onSegment(p: Vec2, a: Vec2, b: Vec2): boolean {
  const l = dist(a, b);
  if (l < 1e-9) return false;
  const t = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / (l * l);
  if (t <= 1e-6 || t >= 1 - 1e-6) return false;
  return dist(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) < 0.05;
}

/** 図の種類にあわせて読む */
export function readDrawing(shapes: DraftShape[], kind: DrawingKind): ReadResult {
  return kind === "thirdAngle" ? readThirdAngle(shapes) : readPictorial(shapes, kind);
}
