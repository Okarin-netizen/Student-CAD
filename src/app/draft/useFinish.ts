// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の「しあげる」道具(寸法・斜線でぬる・はかる)。2026-12-12 追加(2D-3)。
// 計算は src/draft/annotate.ts(寸法・斜線の形)と src/draft/regions.ts(かこまれた所)。
// ここは「何をタップしたか」を覚えて、そろったら作品を変える。

import { useEffect, useMemo, useState } from "react";
import { addShapes } from "../../draft/edit";
import { autoDimMode, DIM_TEXT } from "../../draft/annotate";
import { dist, type Snap } from "../../draft/geometry";
import { newId } from "../../doc/ids";
import { regionArea, regionAt, type Region } from "../../draft/regions";
import type { DraftDiaDim, DraftDim, DraftDoc, DraftShape, Vec2 } from "../../draft/types";
import { toast } from "../store";
import type { DraftTool } from "./draftTools";
import { commitDraft } from "./draftStore";

export type DimModeChoice = "auto" | DraftDim["mode"];

interface Ctx {
  doc: DraftDoc;
  tool: DraftTool;
  hitShape: (screen: Vec2) => DraftShape | null;
  snapAt: (screen: Vec2) => Snap;
  toWorld: (screen: Vec2) => Vec2;
}

const mm = (v: number) => `${Math.round(v * 10) / 10} mm`;

export function useFinish({ doc, tool, hitShape, snapAt, toWorld }: Ctx) {
  /** 寸法・はかる: 置いた点 */
  const [points, setPoints] = useState<Vec2[]>([]);
  /** 寸法: 円・円弧をタップしたとき */
  const [circle, setCircle] = useState<{ c: Vec2; r: number; arc: boolean } | null>(null);
  const [dimMode, setDimMode] = useState<DimModeChoice>("auto");
  const [radius, setRadius] = useState(false);
  const [hatchAngle, setHatchAngle] = useState<45 | 135>(45);
  const [measureMode, setMeasureMode] = useState<"length" | "area">("length");
  /** はかった結果(画面の下に出す)と、はかった所(画面に うすく出す) */
  const [result, setResult] = useState<{ text: string; line?: [Vec2, Vec2]; region?: Region } | null>(null);

  const reset = () => {
    setPoints([]);
    setCircle(null);
    setResult(null);
  };
  useEffect(reset, [tool]);
  useEffect(() => setResult(null), [measureMode]);

  const makeDim = (a: Vec2, b: Vec2, at: Vec2): DraftDim => ({
    id: newId("dd"),
    type: "dim",
    kind: "thin",
    a,
    b,
    at,
    mode: dimMode === "auto" ? autoDimMode(a, b, at) : dimMode,
  });
  const makeDia = (c: { c: Vec2; r: number; arc: boolean }, at: Vec2): DraftDiaDim => ({
    id: newId("dr"),
    type: "dia",
    kind: "thin",
    c: c.c,
    r: c.r,
    at,
    radius: radius || c.arc,
  });

  const onTap = (screen: Vec2) => {
    const snap = snapAt(screen);
    if (tool === "dimension") {
      if (circle) {
        commitDraft(addShapes(doc, [makeDia(circle, snap.at)]));
        return setCircle(null);
      }
      if (points.length === 2) {
        const [a, b] = points;
        commitDraft(addShapes(doc, [makeDim(a, b, snap.at)]));
        return setPoints([]);
      }
      if (points.length === 0) {
        // 点ではなく 円・円弧の線をタップしたら、直径・半径の寸法
        const hit = hitShape(screen);
        // (円の上下左右の点「はし」に吸いついたときも、その円の上なら 円の寸法にする)
        const onThatCircle = (hit?.type === "circle" || hit?.type === "arc") && Math.abs(dist(snap.at, hit.c) - hit.r) < 1e-6;
        if ((hit?.type === "circle" || hit?.type === "arc") && (snap.kind === "on" || snap.kind === "free" || snap.kind === "grid" || (snap.kind === "end" && onThatCircle))) {
          return setCircle({ c: hit.c, r: hit.r, arc: hit.type === "arc" });
        }
      }
      if (points.length === 1 && dist(points[0], snap.at) < 1e-6) return toast("ちがう点をタップしてください");
      return setPoints([...points, snap.at]);
    }

    if (tool === "hatch") {
      const region = regionAt(toWorld(screen), doc.shapes);
      if (!region) return toast("線でかこまれた所の中をタップしてください(すき間があると ぬれません)");
      commitDraft(
        addShapes(doc, [{ id: newId("dh"), type: "hatch", kind: "thin", loop: region.outer, holes: region.holes.length ? region.holes : undefined, angle: hatchAngle, pitch: 3 }]),
      );
      return;
    }

    if (tool === "measure") {
      if (measureMode === "area") {
        const region = regionAt(toWorld(screen), doc.shapes);
        if (!region) return toast("線でかこまれた所の中をタップしてください");
        const area = regionArea(region);
        return setResult({ text: `面積 ${Math.round(area * 10) / 10} mm²(${Math.round(area) / 100} cm²)`, region });
      }
      if (points.length === 0) {
        setResult(null);
        return setPoints([snap.at]);
      }
      const [a] = points;
      const b = snap.at;
      const deg = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
      setResult({
        text: `長さ ${mm(dist(a, b))} ・ 横 ${mm(Math.abs(b[0] - a[0]))} ・ 縦 ${mm(Math.abs(b[1] - a[1]))} ・ 角度 ${Math.round(((deg % 360) + 360) % 360)}°`,
        line: [a, b],
      });
      setPoints([]);
    }
  };

  /** 寸法を置く とちゅう(指・マウスのある所まで)の形 */
  const preview = (cursor: Vec2 | null): DraftShape[] => {
    if (!cursor || tool !== "dimension") return [];
    if (circle) return [makeDia(circle, cursor)];
    if (points.length === 2) return [makeDim(points[0], points[1], cursor)];
    return [];
  };

  const hint = useMemo((): string | null => {
    if (tool === "dimension") {
      if (circle) return "数字を置く所をタップします(円の外に出すと、引き出し線になります)";
      if (points.length === 1) return "2つ目の点をタップします";
      if (points.length === 2) return "寸法線を置く所をタップします(上か下なら横、左か右なら縦の長さ)";
    }
    if (tool === "measure" && measureMode === "length" && points.length === 1) return "2つ目の点をタップします";
    if (tool === "measure" && measureMode === "area") return "面積をはかりたい所(線でかこまれた所)の中をタップします";
    return null;
  }, [tool, circle, points.length, measureMode]);

  return {
    onTap,
    preview,
    hint,
    points,
    busy: points.length > 0 || !!circle,
    cancel: reset,
    /** 点をタップする所か(吸いつきの印を出す) */
    wantsPoint: tool === "dimension" || (tool === "measure" && measureMode === "length"),
    result,
    dimMode,
    setDimMode,
    radius,
    setRadius,
    hatchAngle,
    setHatchAngle,
    measureMode,
    setMeasureMode,
    /** 寸法の文字の大きさ(用紙の mm)。案内用 */
    dimText: DIM_TEXT,
  };
}
