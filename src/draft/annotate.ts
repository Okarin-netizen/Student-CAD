// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の 寸法・斜線(ハッチング)を、線・矢印・文字に分ける。2026-12-12 追加(2D-3)。
// 画面(DraftEditor)・SVG・DXF が同じ形をかくよう、ここで1回だけ計算する。
// 矢印・文字の大きさは「用紙の mm」で決めるので、縮尺を変えても読める大きさのまま。

import { formatMm } from "../drawing/sheet";
import { add, dist, mul, sub } from "./geometry";
import type { DraftDiaDim, DraftDim, DraftShape, Vec2 } from "./types";

/** 寸法の文字の高さ(用紙の mm)。JIS の図面でよく使う 3.5mm */
export const DIM_TEXT = 3.5;
/** 矢印の長さ(用紙の mm) */
const ARROW = 2.5;
/** 寸法補助線を、寸法線の先へ のばす長さ・形からはなす すき間(用紙の mm) */
const EXT_OVER = 1.5;
const EXT_GAP = 1;

export interface AnnoText {
  at: Vec2;
  text: string;
  /** 用紙の mm */
  size: number;
  /** 度(左回り) */
  angle: number;
  anchor: "start" | "middle" | "end";
}

/** 寸法・斜線をかくための部品(座標は実物の mm) */
export interface AnnoParts {
  lines: Vec2[][];
  arrows: Vec2[][];
  texts: AnnoText[];
}

const unit = (v: Vec2): Vec2 => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};
const perp = (v: Vec2): Vec2 => [-v[1], v[0]];

/** tip に先がある矢印(三角)。dir は矢印が向く方 */
function arrowAt(tip: Vec2, dir: Vec2, len: number): Vec2[] {
  const u = unit(dir);
  const n = perp(u);
  const back = sub(tip, mul(u, len));
  return [tip, add(back, mul(n, len * 0.18)), add(back, mul(n, -len * 0.18))];
}

/** 文字の角度を、下から読める向き(-90°より大きく 90°以下)にする */
function readable(deg: number): number {
  let a = ((deg % 360) + 360) % 360;
  if (a > 90 && a <= 270) a -= 180;
  if (a > 270) a -= 360;
  return a;
}

/** 寸法の数字(実物の mm) */
export function dimValue(d: DraftDim): number {
  if (d.mode === "h") return Math.abs(d.b[0] - d.a[0]);
  if (d.mode === "v") return Math.abs(d.b[1] - d.a[1]);
  return dist(d.a, d.b);
}

/**
 * 2点と 置く所から、寸法の向きを決める(自動)。
 * 置く所が2点の上か下なら横、左か右なら縦、それ以外(ななめの線のわき)は ななめ。
 */
export function autoDimMode(a: Vec2, b: Vec2, at: Vec2): DraftDim["mode"] {
  const lo: Vec2 = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
  const hi: Vec2 = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const dx = hi[0] - lo[0];
  const dy = hi[1] - lo[1];
  if (dy < 1e-9) return "h";
  if (dx < 1e-9) return "v";
  const insideX = at[0] >= lo[0] && at[0] <= hi[0];
  const insideY = at[1] >= lo[1] && at[1] <= hi[1];
  if (insideX && !insideY) return "h";
  if (insideY && !insideX) return "v";
  return "aligned";
}

function linearParts(d: DraftDim, f: number): AnnoParts {
  // 寸法線の向き u と、形から寸法線への向き n
  const u: Vec2 = d.mode === "h" ? [1, 0] : d.mode === "v" ? [0, 1] : unit(sub(d.b, d.a));
  const n = perp(u);
  const off = (p: Vec2) => (d.at[0] - p[0]) * n[0] + (d.at[1] - p[1]) * n[1];
  // 寸法線の上の、a・b に対応する点
  const pa = add(d.a, mul(n, off(d.a)));
  const pb = add(d.b, mul(n, off(d.b)));
  const side = (p: Vec2, q: Vec2) => unit(sub(q, p));
  const ext = (p: Vec2, q: Vec2): Vec2[] => {
    if (dist(p, q) < 1e-9) return [p, q];
    const s = side(p, q);
    return [add(p, mul(s, EXT_GAP / f)), add(q, mul(s, EXT_OVER / f))];
  };
  const value = dimValue(d);
  const lenOnPaper = dist(pa, pb) * f;
  // 寸法線がみじかいときは、矢印を外から向ける
  const outside = lenOnPaper < ARROW * 2.5;
  const dir = unit(sub(pb, pa));
  const arrows = outside ? [arrowAt(pa, dir, ARROW / f), arrowAt(pb, mul(dir, -1), ARROW / f)] : [arrowAt(pa, mul(dir, -1), ARROW / f), arrowAt(pb, dir, ARROW / f)];
  const lines: Vec2[][] = [ext(d.a, pa), ext(d.b, pb), outside ? [sub(pa, mul(dir, (ARROW * 2) / f)), add(pb, mul(dir, (ARROW * 2) / f))] : [pa, pb]];
  const angle = readable((Math.atan2(dir[1], dir[0]) * 180) / Math.PI);
  const up: Vec2 = perp([Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]);
  const mid = mul(add(pa, pb), 0.5);
  return { lines, arrows, texts: [{ at: add(mid, mul(up, 1 / f)), text: formatMm(value), size: DIM_TEXT, angle, anchor: "middle" }] };
}

function diaParts(d: DraftDiaDim, f: number): AnnoParts {
  const away = sub(d.at, d.c);
  const u = Math.hypot(away[0], away[1]) < 1e-9 ? ([1, 0] as Vec2) : unit(away);
  const onCircle = add(d.c, mul(u, d.r));
  const text = d.radius ? `R${formatMm(d.r)}` : `φ${formatMm(d.r * 2)}`;
  const outside = dist(d.at, d.c) > d.r;
  const lines: Vec2[][] = [];
  const arrows: Vec2[][] = [];
  if (d.radius) {
    lines.push([d.c, outside ? d.at : onCircle]);
    arrows.push(arrowAt(onCircle, u, ARROW / f));
  } else {
    const other = sub(d.c, mul(u, d.r));
    lines.push([other, outside ? d.at : onCircle]);
    arrows.push(arrowAt(onCircle, u, ARROW / f), arrowAt(other, mul(u, -1), ARROW / f));
  }
  // 数字は、引き出した線の先に横書きで置く(外に出したとき)。中なら線にそって置く
  if (outside) {
    const right = d.at[0] >= d.c[0];
    const shelf = add(d.at, [(right ? 1 : -1) * ((text.length * DIM_TEXT * 0.62 + 1) / f), 0]);
    lines.push([d.at, shelf]);
    return { lines, arrows, texts: [{ at: add(mul(add(d.at, shelf), 0.5), [0, 0.8 / f]), text, size: DIM_TEXT, angle: 0, anchor: "middle" }] };
  }
  const angle = readable((Math.atan2(u[1], u[0]) * 180) / Math.PI);
  const up: Vec2 = perp([Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)]);
  const mid = add(d.c, mul(u, d.radius ? d.r / 2 : 0));
  return { lines, arrows, texts: [{ at: add(mid, mul(up, 1 / f)), text, size: DIM_TEXT, angle, anchor: "middle" }] };
}

/** 多角形の中を、平行な線でぬる(穴はよける)。angle は度、pitch は線の間(実物の mm) */
export function hatchSegments(loop: Vec2[], angle: number, pitch: number, holes: Vec2[][] = []): Vec2[][] {
  if (loop.length < 3 || pitch <= 0) return [];
  const a = (angle * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  // 線の向きが横になるように回して考える
  const rot = (p: Vec2): Vec2 => [p[0] * c + p[1] * s, -p[0] * s + p[1] * c];
  const back = (p: Vec2): Vec2 => [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
  const pts = loop.map(rot);
  const rings = [pts, ...holes.map((h) => h.map(rot))];
  const ys = pts.map((p) => p[1]);
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const out: Vec2[][] = [];
  const count = Math.floor((y1 - y0) / pitch);
  if (count > 2000) return out; // こまかすぎる斜線は かかない(止まらないように)
  for (let k = Math.ceil(y0 / pitch); k * pitch <= y1; k++) {
    const y = k * pitch;
    const xs: number[] = [];
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [p, q] = [ring[j], ring[i]];
        if (p[1] > y !== q[1] > y) xs.push(p[0] + ((y - p[1]) * (q[0] - p[0])) / (q[1] - p[1]));
      }
    }
    xs.sort((m, n) => m - n);
    for (let i = 0; i + 1 < xs.length; i += 2) out.push([back([xs[i], y]), back([xs[i + 1], y])]);
  }
  return out;
}

/** 寸法・斜線の部品。f は縮尺(実物の 1mm が用紙の何 mm か)。形の線(線・円・文字)なら null */
export function annotationParts(s: DraftShape, f: number): AnnoParts | null {
  if (s.type === "dim") return linearParts(s, f);
  if (s.type === "dia") return diaParts(s, f);
  if (s.type === "hatch") return { lines: hatchSegments(s.loop, s.angle, s.pitch / f, s.holes), arrows: [], texts: [] };
  return null;
}
