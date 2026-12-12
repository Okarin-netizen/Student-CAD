// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 基本の立体と「うごかす・回す」の、形を作らない部分(名前・説明・はじめの値・数の点検)。
// 画面からも使うので、replicad(形を作る計算)は読みこまない。形は src/kernel/primitives.ts で作る。

import type { MoveFeature, PrimitiveFeature, PrimitiveShape, WorldAxis } from "./types";

/** 形の名前(画面とれきしに出す) */
export const PRIMITIVE_LABELS: Record<PrimitiveShape, string> = {
  box: "直方体",
  cylinder: "円柱",
  sphere: "球",
  cone: "円すい",
};

export const PRIMITIVE_SHAPES = Object.keys(PRIMITIVE_LABELS) as PrimitiveShape[];

const AXIS_NAMES: Record<WorldAxis, string> = { x: "X", y: "Y", z: "Z" };

/** 新しく置くときの大きさ(30mm 前後。3Dプリンターで すぐ試せる大きさ) */
export function primitiveDefaults(shape: PrimitiveShape): Omit<PrimitiveFeature, "id" | "name" | "operation"> {
  return {
    type: "primitive",
    shape,
    width: 30,
    depth: 20,
    height: shape === "cone" ? 30 : shape === "box" ? 10 : 20,
    diameter: 20,
    diameter2: 0,
    x: 0,
    y: 0,
    z: 0,
    rx: 0,
    ry: 0,
    rz: 0,
  };
}

/** 大きさがおかしいときの知らせ。問題なければ null */
export function primitiveError(f: PrimitiveFeature): string | null {
  switch (f.shape) {
    case "box":
      return f.width > 0 && f.depth > 0 && f.height > 0 ? null : "はば・おく行き・高さは 0 より大きくしてください";
    case "cylinder":
      return f.diameter > 0 && f.height > 0 ? null : "直径と高さは 0 より大きくしてください";
    case "sphere":
      return f.diameter > 0 ? null : "直径は 0 より大きくしてください";
    case "cone":
      if (!(f.height > 0)) return "高さは 0 より大きくしてください";
      if (f.diameter2 < 0 || !(f.diameter > 0 || f.diameter2 > 0)) return "底か上の直径を 0 より大きくしてください";
      return null;
  }
}

/** れきしに出す説明(「直方体 30×20×10」など) */
export function primitiveSummary(f: PrimitiveFeature): string {
  const size = (() => {
    switch (f.shape) {
      case "box":
        return `${f.width}×${f.depth}×${f.height}`;
      case "cylinder":
        return `φ${f.diameter} 高さ${f.height}`;
      case "sphere":
        return `φ${f.diameter}`;
      case "cone":
        return `φ${f.diameter}→φ${f.diameter2} 高さ${f.height}`;
    }
  })();
  return `${PRIMITIVE_LABELS[f.shape]} ${size}${f.operation === "cut" ? " ・ けずる" : ""}`;
}

/** れきしに出す説明(「X+10 ・ Z で 90°」など) */
export function moveSummary(f: MoveFeature): string {
  const parts: string[] = [];
  const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);
  if (f.dx) parts.push(`X${sign(f.dx)}`);
  if (f.dy) parts.push(`Y${sign(f.dy)}`);
  if (f.dz) parts.push(`Z${sign(f.dz)}`);
  if (f.angle) parts.push(`${AXIS_NAMES[f.axis]} のまわりに ${f.angle}°`);
  return parts.length ? parts.join(" ・ ") : "そのまま";
}
