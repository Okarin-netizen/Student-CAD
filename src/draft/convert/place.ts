// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// かき直した図を、用紙のどこに置くか決める。2026-12-25 追加(図の変換)。
// - となりに足す: 用紙のわくの中で、ほかの線・表題欄と重ならない所のうち、もとの図に いちばん近い所
// - おきかえる(または入りきらないとき): もとの図を消して、その場所に置く

import { FRAME_MARGIN, paperSize, scaleFactor, type DraftDoc, type DraftShape, type Vec2 } from "../types";
import { shapesBounds } from "../geometry";
import { moveShapes } from "../modify";

interface Box {
  min: Vec2;
  max: Vec2;
}

/** 表題欄の大きさ(用紙の mm。src/draft/exportDraft.ts と同じ) */
const TITLE_BLOCK = { w: 110, h: 21 };

const hit = (a: Box, b: Box) => a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[1] < b.max[1] && b.min[1] < a.max[1];

/** 用紙のわくの中(実物の mm) */
function frameBox(doc: DraftDoc): Box {
  const f = scaleFactor(doc.scale);
  const p = paperSize(doc.orientation);
  return { min: [FRAME_MARGIN / f, FRAME_MARGIN / f], max: [(p.width - FRAME_MARGIN) / f, (p.height - FRAME_MARGIN) / f] };
}

function obstacles(doc: DraftDoc, shapes: DraftShape[], gap: number): Box[] {
  const f = scaleFactor(doc.scale);
  const p = paperSize(doc.orientation);
  const out: Box[] = shapes.map((s) => shapesBounds([s])!).map((b) => ({ min: [b.min[0] - gap, b.min[1] - gap], max: [b.max[0] + gap, b.max[1] + gap] }));
  if (doc.titleBlock !== false) {
    const x1 = (p.width - FRAME_MARGIN) / f;
    out.push({ min: [x1 - TITLE_BLOCK.w / f - gap, FRAME_MARGIN / f], max: [x1, (FRAME_MARGIN + TITLE_BLOCK.h) / f + gap] });
  }
  return out;
}

/**
 * 大きさ size の図を置ける 左下の点。near(もとの図)の右どなりに近い所から さがす。
 * 置ける所がなければ null。
 */
export function findFreeSpot(doc: DraftDoc, size: Vec2, near: Box, gap: number): Vec2 | null {
  const frame = frameBox(doc);
  const obs = obstacles(doc, doc.shapes, gap);
  const step = 5 / scaleFactor(doc.scale);
  const want: Vec2 = [near.max[0] + gap, near.min[1]];
  let best: { at: Vec2; d: number } | null = null;
  for (let x = frame.min[0]; x + size[0] <= frame.max[0] + 1e-9; x += step) {
    for (let y = frame.min[1]; y + size[1] <= frame.max[1] + 1e-9; y += step) {
      const box: Box = { min: [x, y], max: [x + size[0], y + size[1]] };
      if (obs.some((o) => hit(o, box))) continue;
      const d = Math.hypot(x - want[0], y - want[1]);
      if (!best || d < best.d) best = { at: [x, y], d };
    }
  }
  return best?.at ?? null;
}

/** もとの図の場所(まわりの寸法などもふくめる)にある線 */
export function shapesInArea(doc: DraftDoc, area: Box, gap: number): DraftShape[] {
  const big: Box = { min: [area.min[0] - gap, area.min[1] - gap], max: [area.max[0] + gap, area.max[1] + gap] };
  return doc.shapes.filter((s) => {
    const b = shapesBounds([s]);
    return !!b && b.min[0] >= big.min[0] && b.min[1] >= big.min[1] && b.max[0] <= big.max[0] && b.max[1] <= big.max[1];
  });
}

/**
 * かき直した図(左下が (0,0)、大きさ size)を用紙に置いた作品を返す。
 * replace なら もとの図を消して その場所に。となりに入りきらないときも そうする。
 */
export function placeResult(doc: DraftDoc, shapes: DraftShape[], size: Vec2, area: Box, gap: number, replace: boolean): { doc: DraftDoc; replaced: boolean } {
  if (!replace) {
    const at = findFreeSpot(doc, size, area, gap);
    if (at) return { doc: { ...doc, shapes: [...doc.shapes, ...moveShapes(shapes, at)] }, replaced: false };
  }
  const old = new Set(shapesInArea(doc, area, gap).map((s) => s.id));
  const frame = frameBox(doc);
  // もとの図のまん中に置く(わくから はみ出すときは、わくの中に よせる)
  const cx = (area.min[0] + area.max[0]) / 2 - size[0] / 2;
  const cy = (area.min[1] + area.max[1]) / 2 - size[1] / 2;
  const at: Vec2 = [clamp(cx, frame.min[0], frame.max[0] - size[0]), clamp(cy, frame.min[1], frame.max[1] - size[1])];
  return { doc: { ...doc, shapes: [...doc.shapes.filter((s) => !old.has(s.id)), ...moveShapes(shapes, at)] }, replaced: true };
}

/** lo〜hi に おさめる(入りきらないときは lo) */
const clamp = (v: number, lo: number, hi: number) => (hi < lo ? lo : Math.min(hi, Math.max(lo, v)));
