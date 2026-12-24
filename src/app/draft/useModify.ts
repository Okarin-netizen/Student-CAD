// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の「なおす」道具と、えらんだ図形の「うごかす・コピー・回す・対称にうつす」の操作。2026-12-12 追加(2D-2)。
// 計算は src/draft/modify.ts。ここは「何をタップしたか」を覚えて、そろったら計算して作品を変える。
// DraftEditor.tsx を読みやすくするため、別のファイルにした。

import { useEffect, useState } from "react";
import { addShapes } from "../../draft/edit";
import type { Snap } from "../../draft/geometry";
import { isCurve, sub } from "../../draft/geometry";
import { chamfer, copyShapes, corner, divideLine, eraseSegment, extendTo, extendToPoint, fillet, midLine, mirrorShapes, moveShapes, offsetShape, rotateShapes } from "../../draft/modify";
import type { DraftDoc, DraftLine, DraftShape, LineKind, Vec2 } from "../../draft/types";
import { toast } from "../store";
import type { DraftTool } from "./draftTools";
import { commitDraft } from "./draftStore";

/** タップした図形と、タップした所(角をつなぐ・のばす では、どちら側をタップしたかが大事) */
interface Pick {
  shape: DraftShape;
  tap: Vec2;
}

/** えらんだ図形に する操作 */
export type Xform = "move" | "copy" | "rotate" | "mirror";

/** 数字キーで聞くこと */
export interface PadAsk {
  title: string;
  unit: string;
  initial: number;
  onSubmit: (v: number) => void;
}

interface Ctx {
  doc: DraftDoc;
  tool: DraftTool;
  lineKind: LineKind;
  hitShape: (screen: Vec2) => DraftShape | null;
  snapAt: (screen: Vec2) => Snap;
  /** うごかした・コピーした図形を えらびなおす */
  select: (ids: string[]) => void;
}

/** 図形を、id をそのままに入れかえる(並びも変えない) */
function replaceShapes(d: DraftDoc, remove: string[], put: DraftShape[]): DraftDoc {
  const first = d.shapes.findIndex((s) => remove.includes(s.id));
  const kept = d.shapes.filter((s) => !remove.includes(s.id));
  const at = first < 0 ? kept.length : Math.min(first, kept.length);
  return { ...d, shapes: [...kept.slice(0, at), ...put, ...kept.slice(at)] };
}

const isLine = (s: DraftShape | null | undefined): s is DraftLine => s?.type === "line";

export function useModify({ doc, tool, lineKind, hitShape, snapAt, select }: Ctx) {
  const [picks, setPicks] = useState<Pick[]>([]);
  /** 平行にうつす: 長さを入れたあと、うつす側をタップするのを待っている */
  const [offsetDist, setOffsetDist] = useState<number | null>(null);
  const [lastOffset, setLastOffset] = useState(10);
  const [roundMode, setRoundMode] = useState<"round" | "chamfer">("round");
  const [lastRound, setLastRound] = useState(5);
  const [pad, setPad] = useState<PadAsk | null>(null);
  /** えらんだ図形への操作。base は「もとの点」(うごかす・コピー) */
  const [xform, setXform] = useState<{ kind: Xform; ids: string[]; base?: Vec2 } | null>(null);

  const reset = () => {
    setPicks([]);
    setOffsetDist(null);
    setPad(null);
    setXform(null);
  };
  // 道具を変えたら、とちゅうのものを消す
  useEffect(reset, [tool]);

  const shapesOf = (ids: string[]) => doc.shapes.filter((s) => ids.includes(s.id));

  // ---- えらんだ図形への操作 ----
  const startXform = (kind: Xform, ids: string[]) => {
    setPicks([]);
    setXform({ kind, ids });
  };

  const xformTap = (screen: Vec2) => {
    if (!xform) return;
    const targets = shapesOf(xform.ids);
    if (!targets.length) return setXform(null);
    if (xform.kind === "mirror") {
      const axis = hitShape(screen);
      if (!isLine(axis)) return toast("鏡にする線(まっすぐな線)をタップしてください");
      const copies = copyShapes(mirrorShapes(targets, axis.a, axis.b));
      commitDraft(addShapes(doc, copies));
      select(copies.map((s) => s.id));
      return setXform(null);
    }
    const p = snapAt(screen).at;
    if (xform.kind === "rotate") {
      setPad({
        title: "回す角度(左回り。右回りは 360 から引いた数)",
        unit: "°",
        initial: 90,
        onSubmit: (deg) => {
          commitDraft(replaceShapes(doc, xform.ids, rotateShapes(targets, p, deg)));
          setPad(null);
          setXform(null);
        },
      });
      return;
    }
    if (!xform.base) return setXform({ ...xform, base: p });
    const d = sub(p, xform.base);
    if (xform.kind === "move") commitDraft(replaceShapes(doc, xform.ids, moveShapes(targets, d)));
    else {
      const copies = copyShapes(moveShapes(targets, d));
      commitDraft(addShapes(doc, copies));
      select(copies.map((s) => s.id));
    }
    setXform(null);
  };

  // ---- なおす道具 ----
  const toolTap = (screen: Vec2) => {
    const hit = hitShape(screen);
    const tap = snapAt(screen).at;
    const first = picks[0];

    if (tool === "offset") {
      if (offsetDist != null && first) {
        const made = offsetShape(first.shape, offsetDist, tap);
        if (!made) toast("その長さでは うつせません(円の内側には、半径より小さい長さにします)");
        else commitDraft(addShapes(doc, [made]));
        setOffsetDist(null);
        return setPicks([]);
      }
      if (!hit || hit.type === "text") return;
      setPicks([{ shape: hit, tap }]);
      setPad({
        title: "はなす長さ",
        unit: "mm",
        initial: lastOffset,
        onSubmit: (v) => {
          setLastOffset(v);
          setOffsetDist(v);
          setPad(null);
        },
      });
      return;
    }

    if (tool === "trim") {
      if (!first) {
        if (!isLine(hit)) return hit && toast("のばせるのは まっすぐな線です");
        return setPicks([{ shape: hit, tap }]);
      }
      const line = first.shape as DraftLine;
      const made = hit && hit.id !== line.id && isCurve(hit) ? extendTo(line, first.tap, hit) : extendToPoint(line, first.tap, tap);
      if (!made) toast("その線までは のばせません(平行な線には とどきません)");
      else commitDraft(replaceShapes(doc, [line.id], [made]));
      return setPicks([]);
    }

    if (tool === "corner" || tool === "round" || tool === "midline") {
      if (!isLine(hit)) return hit && toast("まっすぐな線をタップしてください");
      if (!first) return setPicks([{ shape: hit, tap }]);
      if (hit.id === first.shape.id) return setPicks([]);
      const l1 = first.shape as DraftLine;
      if (tool === "midline") {
        commitDraft(addShapes(doc, [midLine(l1, hit, lineKind)]));
        return setPicks([]);
      }
      if (tool === "corner") {
        const made = corner(l1, first.tap, hit, tap);
        if (!made) toast("平行な線は つなげません");
        else commitDraft(replaceShapes(doc, [l1.id, hit.id], made));
        return setPicks([]);
      }
      // 角を丸める・落とす: 大きさを聞いてから
      setPicks([first, { shape: hit, tap }]);
      setPad({
        title: roundMode === "round" ? "丸める半径" : "落とす長さ(角から)",
        unit: "mm",
        initial: lastRound,
        onSubmit: (v) => {
          setLastRound(v);
          const made = roundMode === "round" ? fillet(l1, first.tap, hit, tap, v) : chamfer(l1, first.tap, hit, tap, v);
          if (!made) toast("その大きさでは できません。小さくするか、線を長くしてください");
          else commitDraft(replaceShapes(doc, [l1.id, hit.id], made));
          setPad(null);
          setPicks([]);
        },
      });
      return;
    }

    if (tool === "cut") {
      if (hit?.type === "spline") return toast("曲線は とちゅうでは けせません。ぜんぶ けすときは「けす」を使います");
      if (!hit || !isCurve(hit)) return;
      const rest = eraseSegment(hit, tap, doc.shapes);
      if (!rest) return toast("交わる線がないので、とちゅうでは けせません。ぜんぶ けすときは「けす」を使います");
      commitDraft(replaceShapes(doc, [hit.id], rest));
      return;
    }

    if (tool === "divide") {
      if (!isLine(hit)) return hit && toast("等分できるのは まっすぐな線です");
      setPicks([{ shape: hit, tap }]);
      setPad({
        title: "いくつに分けるか(2〜20)",
        unit: "こ",
        initial: 2,
        onSubmit: (n) => {
          const parts = n <= 20 ? divideLine(hit, n) : null;
          if (!parts) return toast("2〜20 の整数を入れてください");
          commitDraft(replaceShapes(doc, [hit.id], parts));
          setPad(null);
          setPicks([]);
        },
      });
    }
  };

  /** いまの案内(なければ道具の説明を出す) */
  const hint = ((): string | null => {
    if (xform) {
      if (xform.kind === "mirror") return "鏡にする線をタップします(えらんだものの写しが、反対側にできます)";
      if (xform.kind === "rotate") return "回す中心の点をタップします";
      return xform.base ? `${xform.kind === "move" ? "うごかす" : "コピーする"}先の点をタップします` : "もとにする点(はし・中心など)をタップします";
    }
    if (tool === "offset" && offsetDist != null) return `${offsetDist} mm はなして うつします。うつす側をタップしてください`;
    if (tool === "trim" && picks.length === 1) return "とどかせたい線(または点)をタップします";
    if ((tool === "corner" || tool === "round" || tool === "midline") && picks.length === 1) return "2本目の線をタップします";
    return null;
  })();

  /** 点をタップする所か(吸いつきの印を出す) */
  const wantsPoint = (!!xform && xform.kind !== "mirror") || (tool === "trim" && picks.length === 1) || (tool === "offset" && offsetDist != null);

  return {
    picked: picks.map((p) => p.shape.id),
    hint,
    wantsPoint,
    pad,
    closePad: () => {
      setPad(null);
      setPicks([]);
    },
    roundMode,
    setRoundMode,
    xform,
    startXform,
    busy: picks.length > 0 || !!xform || offsetDist != null,
    cancel: reset,
    /** なおす道具か、えらんだ図形への操作のとき、タップをここで受ける */
    onTap: (screen: Vec2) => (xform ? xformTap(screen) : toolTap(screen)),
  };
}
