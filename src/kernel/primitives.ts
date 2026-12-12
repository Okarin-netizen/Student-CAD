// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 基本の立体(直方体・円柱・球・円すい)と、立体ぜんぶを うごかす・回す 作業の形を作る(2026-12-12 追加)。
// 絵をかかずに数だけで立体を作れるので、はじめての生徒や、部品をすばやく足したいときに使う。
// 名前・説明・数の点検は src/doc/primitive.ts(画面からも使うので replicad を読みこまない方)。

import { draw, makeBaseBox, makeCylinder, makeSphere, type Shape3D } from "replicad";
import type { MoveFeature, PrimitiveFeature, Vec3, WorldAxis } from "../doc/types";

const AXIS_VECTORS: Record<WorldAxis, Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** 原点に、底のまん中を原点にして形を作る */
function baseShape(f: PrimitiveFeature): Shape3D {
  switch (f.shape) {
    case "box":
      return makeBaseBox(f.width, f.depth, f.height);
    case "cylinder":
      return makeCylinder(f.diameter / 2, f.height, [0, 0, 0], [0, 0, 1]);
    case "sphere":
      return makeSphere(f.diameter / 2).translate([0, 0, f.diameter / 2]);
    case "cone":
      return coneShape(f.diameter / 2, f.diameter2 / 2, f.height);
  }
}

/** 円すい(台): 断面の台形を、たての軸のまわりに一周回して作る */
function coneShape(r1: number, r2: number, h: number): Shape3D {
  const pts: [number, number][] = [[0, 0]];
  if (r1 > 0) pts.push([r1, 0]);
  if (r2 > 0) pts.push([r2, h]);
  pts.push([0, h]);
  let pen = draw(pts[0]);
  for (const p of pts.slice(1)) pen = pen.lineTo(p);
  return pen.close().sketchOnPlane("XZ").revolve([0, 0, 1]) as Shape3D;
}

/** 基本の立体を作り、回してから置く場所へうごかす */
export function primitiveShape(f: PrimitiveFeature): Shape3D {
  let s = baseShape(f);
  if (f.rx) s = s.rotate(f.rx, [0, 0, 0], AXIS_VECTORS.x);
  if (f.ry) s = s.rotate(f.ry, [0, 0, 0], AXIS_VECTORS.y);
  if (f.rz) s = s.rotate(f.rz, [0, 0, 0], AXIS_VECTORS.z);
  if (f.x || f.y || f.z) s = s.translate([f.x, f.y, f.z]);
  return s;
}

/** 立体ぜんぶを うごかしてから、原点を通る軸のまわりに回す */
export function moveBody(body: Shape3D, f: MoveFeature): Shape3D {
  let s = body;
  if (f.dx || f.dy || f.dz) s = s.translate([f.dx, f.dy, f.dz]);
  if (f.angle) s = s.rotate(f.angle, [0, 0, 0], AXIS_VECTORS[f.axis]);
  return s;
}
