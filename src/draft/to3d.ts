// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D の図面の形を、3D のスケッチ(絵)にする。2026-12-12 追加(2D-3)。
// 2D でかいた外形(線・円・円弧)を、3D の「上の面」の絵として送り、そのまま押し出せるようにする。
// - はし が同じ所にある線は、同じ点でつなぐ(つながっていないと、閉じた形として見つからないため)
// - 形のまん中を 3D の原点にそろえる
// - 寸法・斜線・文字・かくれ線・中心線は送らない(形の線ではないため)
// - 2026-12-24: 曲線も送る(通る点をそのまま 3D の曲線の点にする)

import { newId } from "../doc/ids";
import type { SketchConstraint, SketchEntity } from "../doc/types";
import { arcEnds, normAngle, shapesBounds } from "./geometry";
import type { DraftShape, Vec2 } from "./types";

export interface SketchShapes {
  entities: SketchEntity[];
  constraints: SketchConstraint[];
}

/** 3D に送れる形の線か(太い線・細い線の 線・円・円弧) */
export const sendsTo3D = (s: DraftShape) => (s.type === "line" || s.type === "circle" || s.type === "arc" || s.type === "spline") && (s.kind === "thick" || s.kind === "thin");

export function draftToSketch(shapes: DraftShape[]): SketchShapes | null {
  const curves = shapes.filter(sendsTo3D);
  const bb = shapesBounds(curves);
  if (!bb) return null;
  const mid: Vec2 = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2];
  const entities: SketchEntity[] = [];
  const ids = new Map<string, string>();
  /** 同じ所の点は同じ id にする(0.001mm 単位でそろえる) */
  const point = (p: Vec2): string => {
    const q: Vec2 = [p[0] - mid[0], p[1] - mid[1]];
    const key = `${Math.round(q[0] * 1000)},${Math.round(q[1] * 1000)}`;
    let id = ids.get(key);
    if (!id) {
      id = newId("p");
      ids.set(key, id);
      entities.push({ id, type: "point", x: q[0], y: q[1] });
    }
    return id;
  };
  for (const s of curves) {
    if (s.type === "line") entities.push({ id: newId("l"), type: "line", p1: point(s.a), p2: point(s.b) });
    else if (s.type === "circle") entities.push({ id: newId("ci"), type: "circle", c: point(s.c), r: s.r });
    else if (s.type === "arc") {
      const [e0, e1] = arcEnds(s);
      // スケッチの円弧は a0 < a1(左回り)。a1 は a0 より大きい数にする
      const span = normAngle(s.a1 - s.a0) || Math.PI * 2;
      entities.push({ id: newId("a"), type: "arc", c: point(s.c), start: point(e0), end: point(e1), r: s.r, a0: s.a0, a1: s.a0 + span });
    } else if (s.type === "spline") {
      entities.push({ id: newId("sp"), type: "spline", points: s.points.map(point), closed: s.closed || undefined });
    }
  }
  return { entities, constraints: [] };
}
