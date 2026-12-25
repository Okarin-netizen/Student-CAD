// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 3つの向きから見た図の りんかく から、立体を組み立てる。2026-12-25 追加(図の変換)。
//
// しくみ(「見た形を重ねる」やり方):
//   正面図の りんかく を 奥行きの向きに、平面図の りんかく を 高さの向きに、右側面図の りんかく を はばの向きに
//   押し出した3つの柱の、重なった所(共通部分)が立体になる。
//   そのあと、通りぬける穴を ぬく。
// 階段・切りかき・ななめに切った形・円柱など、中学校の製図で出てくる形の多くは、これで もとの形になる。

import { Plane, type Drawing, type Shape3D } from "replicad";
import type { ViewSet } from "../draft/convert/readViews";
import type { Outline } from "../draft/convert/outline";
import type { Loop } from "../sketch/profiles";
import { loopDrawing } from "./rebuild";

type Vec3 = [number, number, number];

/** 図ごとの「紙の横の向き」「押し出す向き」。紙の縦の向き = 押し出す向き × 横 になるようにしてある */
const VIEW_FRAMES = {
  // 正面図: 横 = X、縦 = Z。奥(+Y)の外から 手前(-Y)へ押し出す
  front: { xDir: [1, 0, 0] as Vec3, normal: [0, -1, 0] as Vec3 },
  // 平面図: 横 = X、縦 = Y。下(-Z)の外から 上へ
  top: { xDir: [1, 0, 0] as Vec3, normal: [0, 0, 1] as Vec3 },
  // 右側面図: 横 = Y、縦 = Z。左(-X)の外から 右へ
  right: { xDir: [0, 1, 0] as Vec3, normal: [1, 0, 0] as Vec3 },
};

/** 柱の長さに足す よゆう(立体より少し長く押し出して、重なりを確かにする) */
const MARGIN = 1;

function prism(view: keyof typeof VIEW_FRAMES, drawing: Drawing, size: Vec3): Shape3D {
  const { xDir, normal } = VIEW_FRAMES[view];
  // 押し出す向きの軸(front は Y、top は Z、right は X)と、立体の長さ
  const axis = normal.findIndex((v) => v !== 0);
  const length = size[axis] + 2 * MARGIN;
  // 柱の始まり: 押し出す向きの反対側の、立体の少し外
  const origin: Vec3 = [0, 0, 0];
  origin[axis] = normal[axis] > 0 ? -MARGIN : size[axis] + MARGIN;
  const sketch = drawing.sketchOnPlane(new Plane(origin, xDir, normal)) as unknown as { extrude: (d: number, o?: object) => Shape3D };
  return sketch.extrude(length, { extrusionDirection: normal });
}

/** りんかく(いくつかあれば 合わせる)を1つの絵にする。中の輪は ここでは ぬかない */
function outlineDrawing(list: Outline[]): Drawing | null {
  let d: Drawing | null = null;
  for (const o of list) {
    const one = loopDrawing(o.outer);
    d = d ? d.fuse(one) : one;
  }
  return d;
}

/** 立体を組み立てる。うまくできなければ null */
export function solidFromViews(v: ViewSet): Shape3D | null {
  let body: Shape3D | null = null;
  for (const name of ["front", "top", "right"] as const) {
    const d = outlineDrawing(v[name]);
    // 右側面図がないときなどは、その向きは しばらない
    if (!d) continue;
    const p = prism(name, d, v.size);
    body = body ? body.intersect(p) : p;
  }
  if (!body) return null;
  for (const h of v.holes) body = body.cut(prism(h.view, loopDrawing(h.loop as Loop), v.size));
  // 重なりがなかった(図がそろっていない)ときは、中身のない形になる
  try {
    const [lo, hi] = body.boundingBox.bounds;
    if (hi.some((x, i) => x - lo[i] < 1e-3)) return null;
  } catch {
    return null;
  }
  return body;
}
