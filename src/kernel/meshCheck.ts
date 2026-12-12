// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 立体の三角形(BodyMesh)から、はかる・3Dプリント前の点検に使う数を計算する。2026-12-12 追加。
// three.js も OpenCascade も使わないので、単体テストで確かめられる。
// 言葉は 2D製図の「はかる」とそろえる(長さ・角度・面積。単位は mm・mm²・°)。

import type { Vec3 } from "../doc/types";
import type { BodyMesh } from "./rebuild";

type V = [number, number, number];

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V) => Math.hypot(a[0], a[1], a[2]);
const scale = (a: V, k: number): V => [a[0] * k, a[1] * k, a[2] * k];

function vertex(m: BodyMesh, i: number): V {
  return [m.vertices[i * 3], m.vertices[i * 3 + 1], m.vertices[i * 3 + 2]];
}

function normal(m: BodyMesh, i: number): V {
  return [m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]];
}

/** 三角形 t(triangles の中の番号 ÷3)の面積(mm²)と、向き(単位の法線) */
function triangle(m: BodyMesh, t: number): { area: number; n: V; a: V; b: V; c: V } {
  const a = vertex(m, m.triangles[t * 3]);
  const b = vertex(m, m.triangles[t * 3 + 1]);
  const c = vertex(m, m.triangles[t * 3 + 2]);
  const x = cross(sub(b, a), sub(c, a));
  const l = len(x);
  return { area: l / 2, n: l > 0 ? scale(x, 1 / l) : [0, 0, 0], a, b, c };
}

/** 立体の表面積(mm²) */
export function surfaceArea(m: BodyMesh): number {
  let s = 0;
  for (let t = 0; t < m.triangles.length / 3; t++) s += triangle(m, t).area;
  return s;
}

/** 1つの面(faces の番号)の面積(mm²) */
export function faceArea(m: BodyMesh, face: number): number {
  const g = m.faceGroups.find((x) => x.face === face);
  if (!g) return 0;
  let s = 0;
  for (let i = g.start; i < g.start + g.count; i += 3) s += triangle(m, i / 3).area;
  return s;
}

/** 丸い面(円柱の一部)の、半径・軸と、ぐるっと1周しているか */
export interface RoundFace {
  radius: number;
  axis: V;
  /** 1周している(穴・丸棒) → 直径で言う。一部だけ(丸めた角) → 半径で言う */
  full: boolean;
}

/**
 * 面が円柱の一部なら、半径と軸を求める。円柱でなければ(球・つないだ面など)null。
 * 円柱の面の法線は、どれも軸に直角で、軸から外(穴なら内)を向く。
 * - 軸の向き: 法線どうしの外積(いちばん大きいもの)
 * - 半径: 点 q と法線 n が q = 中心 + r·n を満たすように、最小二乗で r を求める
 */
export function roundFace(m: BodyMesh, face: number): RoundFace | null {
  const g = m.faceGroups.find((x) => x.face === face);
  if (!g || m.faces[face]?.planar) return null;
  const ids = [...new Set(Array.from(m.triangles.subarray(g.start, g.start + g.count)))];
  if (ids.length < 4) return null;
  const ns = ids.map((i) => normal(m, i));
  const ps = ids.map((i) => vertex(m, i));
  // 軸: 法線の外積のうち、いちばん長いもの(ほぼ平行な法線どうしの外積は、向きがあてにならない)
  let axis: V = [0, 0, 0];
  for (let i = 0; i < ns.length; i++) {
    const c = cross(ns[0], ns[i]);
    if (len(c) > len(axis)) axis = c;
  }
  if (len(axis) < 0.05) return null;
  axis = scale(axis, 1 / len(axis));
  // 法線がどれも軸に直角でなければ、円柱ではない
  if (ns.some((n) => Math.abs(dot(n, axis)) > 0.05)) return null;
  // 軸に直角な平面に投影して、半径を求める
  const qs = ps.map((p) => sub(p, scale(axis, dot(p, axis))));
  const mean = (vs: V[]): V => scale(vs.reduce((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]] as V, [0, 0, 0]), 1 / vs.length);
  const qm = mean(qs);
  const nm = mean(ns);
  let num = 0;
  let den = 0;
  for (let i = 0; i < qs.length; i++) {
    const dq = sub(qs[i], qm);
    const dn = sub(ns[i], nm);
    num += dot(dq, dn);
    den += dot(dn, dn);
  }
  if (den < 1e-9) return null;
  const r = num / den;
  // 1周しているか: 法線の向きを軸のまわりの角度にして、いちばん大きなすき間が 30° より小さければ1周
  const u = scale(ns[0], 1);
  const w = cross(axis, u);
  const angles = ns.map((n) => Math.atan2(dot(n, w), dot(n, u))).sort((a, b) => a - b);
  let gap = angles[0] + 2 * Math.PI - angles[angles.length - 1];
  for (let i = 1; i < angles.length; i++) gap = Math.max(gap, angles[i] - angles[i - 1]);
  return { radius: Math.abs(r), axis, full: gap < Math.PI / 6 };
}

/** 2つの点の長さと、x・y・z 方向の長さ */
export function pointDistance(a: Vec3, b: Vec3): { length: number; dx: number; dy: number; dz: number } {
  const d = sub(b as V, a as V);
  return { length: len(d), dx: Math.abs(d[0]), dy: Math.abs(d[1]), dz: Math.abs(d[2]) };
}

/**
 * 2つの平らな面の関係。
 * - 平行なら、面と面の長さ(あつさ・すき間)
 * - 平行でなければ、2つの面の角度(箱のかど = 90°、45° の面取りと上の面 = 135°)
 */
export function planeRelation(o1: Vec3, n1: Vec3, o2: Vec3, n2: Vec3): { kind: "parallel"; distance: number } | { kind: "angle"; degrees: number } {
  const c = Math.max(-1, Math.min(1, dot(n1 as V, n2 as V)));
  if (Math.abs(c) > 0.9995) return { kind: "parallel", distance: Math.abs(dot(sub(o2 as V, o1 as V), n1 as V)) };
  return { kind: "angle", degrees: 180 - (Math.acos(c) * 180) / Math.PI };
}

// ---- 3Dプリント前の点検 ----

/** 下を向いた面を「宙に浮いた所」とみなす角度(真下から 45° まで)。ふつうのプリンターがサポートなしで印刷できる目安 */
const OVERHANG_COS = Math.cos((45 * Math.PI) / 180);

/**
 * サポートが必要そうな三角形(台にのっている底の面はのぞく)。
 * 返すのは三角形の番号の一覧と、その面積の合計(mm²)
 */
export function overhangs(m: BodyMesh): { triangles: number[]; area: number } {
  let minZ = Infinity;
  for (let i = 2; i < m.vertices.length; i += 3) minZ = Math.min(minZ, m.vertices[i]);
  const out: number[] = [];
  let area = 0;
  for (let t = 0; t < m.triangles.length / 3; t++) {
    const tri = triangle(m, t);
    if (tri.n[2] > -OVERHANG_COS) continue;
    // 台(いちばん下)にのっている三角形は、宙に浮いていない
    if (Math.max(tri.a[2], tri.b[2], tri.c[2]) < minZ + 0.3) continue;
    out.push(t);
    area += tri.area;
  }
  return { triangles: out, area };
}

/** 3Dプリンター */
export interface Printer {
  id: string;
  label: string;
  /** 台の大きさ(はば・奥行き・高さ mm) */
  bed: [number, number, number];
  /** 1時間に出せる材料のおよその重さ(g)。時間の目安に使う */
  gramsPerHour: number;
}

export const PRINTERS: Printer[] = [
  { id: "adventurer3", label: "FLASHFORGE Adventurer 3", bed: [150, 150, 150], gramsPerHour: 10 },
  { id: "adventurer5m", label: "FLASHFORGE Adventurer 5M", bed: [220, 220, 220], gramsPerHour: 25 },
  { id: "a1mini", label: "Bambu Lab A1 mini", bed: [180, 180, 180], gramsPerHour: 25 },
  { id: "a1", label: "Bambu Lab A1", bed: [256, 256, 256], gramsPerHour: 25 },
  { id: "prusamini", label: "Prusa MINI+", bed: [180, 180, 180], gramsPerHour: 15 },
  { id: "generic", label: "そのほか(台 200mm)", bed: [200, 200, 200], gramsPerHour: 12 },
];

/** 印刷の設定の目安(多くの学校のプリンターの初めの設定に近い値) */
export const PRINT_SETTINGS = {
  /** PLA の 1cm³ の重さ(g) */
  density: 1.24,
  /** 外がわの かべのあつさ(mm)。線 3本ぶん */
  wall: 1.2,
  /** 中のつまりぐあい(15%) */
  infill: 0.15,
  /** 材料 1g のねだん(円)。1kg 3000円 */
  yenPerGram: 3,
  /** これより うすい所は、印刷できないことがある(mm) */
  thinnest: 1,
};

export interface PrintCheck {
  /** そのままの向きで台に入るか */
  fits: boolean;
  /** 向きを変えれば台に入るか(そのままで入るときも true) */
  fitsRotated: boolean;
  /** 材料の重さ(g)・時間(分)・ねだん(円)の目安 */
  grams: number;
  minutes: number;
  yen: number;
  /** サポートが必要そうな面積(mm²) */
  overhangArea: number;
  /** いちばん うすい向きの大きさ(mm)。うすすぎると印刷できない */
  thinnest: number;
}

/**
 * 3Dプリント前の点検。size は立体の大きさ(mm)、volume は体積(mm³)。
 * 重さは「外がわの かべ(表面積 × かべのあつさ)+ 中(のこりの体積 × つまりぐあい)」で見つもる
 */
export function printCheck(m: BodyMesh, size: [number, number, number], volume: number, printer: Printer): PrintCheck {
  const s = PRINT_SETTINGS;
  const shell = Math.min(volume, surfaceArea(m) * s.wall);
  const filled = shell + (volume - shell) * s.infill;
  const grams = (filled / 1000) * s.density;
  const sorted = [...size].sort((a, b) => a - b);
  const bedSorted = [...printer.bed].sort((a, b) => a - b);
  return {
    fits: size.every((v, i) => v <= printer.bed[i]),
    fitsRotated: sorted.every((v, i) => v <= bedSorted[i]),
    grams,
    minutes: (grams / printer.gramsPerHour) * 60,
    yen: grams * s.yenPerGram,
    overhangArea: overhangs(m).area,
    thinnest: sorted[0],
  };
}
