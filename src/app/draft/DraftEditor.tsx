// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の かく画面(道具・用紙・指の操作)。2026-12-12 追加。
// 道具の考え方は Jw_cad を参考にした(線・矩形・円・多角形・文字・消去・読取点・線種)。
// 中学生向けに、ボタンは名前つきで大きくし、マウスの左右クリックの使い分けはなくしている。
//
// 指の操作:
// - タップで点を置く。指を置いたまま動かして はなすと、そこが次の点になる
// - 2本指で 動かす・広げる/ちぢめる。マウスはホイールで拡大、ホイールを押したままドラッグか、「えらぶ」で何もない所をドラッグすると動く
// - 点は、近くの はし・まんなか・中心・交点・目もり に吸いつく(Jw_cad の読取点のかわり)
// - 2026-12-22: 用紙が斜眼紙のときは、ななめの目の交点に吸いつき、線は 30°・90°・150° にそろう
// - 2026-12-24: 「曲線」。点をタップしてつなぐか、指でなぞると、なめらかな線になる(src/math/spline.ts)

import { useEffect, useMemo, useRef, useState } from "react";
import { addShapes, deleteShapes, makeArc, makeCircle, makeLine, makePolygon, makeRect, makeSpline, makeText, pointAtLength, rectCorner, setKind, updateText } from "../../draft/edit";
import { KIND_LABEL } from "../../draft/exportDraft";
import { allIntersections, arcPoints, dist, findSnap, keyPoints, shapesBounds, SNAP_LABEL, straighten, distToShape, isCurve, type Snap } from "../../draft/geometry";
import { FRAME_MARGIN, LINE_KINDS, paperInWorld, scaleFactor, type DraftDoc, type DraftShape, type DraftText, type LineKind, type Vec2 } from "../../draft/types";
import { isoGridLines, isoStraighten, nearestIsoPoint } from "../../draft/isoGrid";
import { gridStep, toScreen, toWorld, type Viewport } from "../sketch/geometry";
import { MIDDLE_BUTTON, useMiddlePan } from "../sketch/middlePan";
import { useDoubleTap } from "../sketch/doubleTap";
import { Icon } from "../Icon";
import { toast } from "../store";
import { NumberPad } from "../NumberPad";
import { TextDialog } from "../sketch/TextDialog";
import { commitDraft, setStepBack } from "./draftStore";
import { GROUPS, SCREEN_STYLE, drawStepHint, groupOf, isFinishTool, isModifyTool, toolInfo, toolsOf, type DraftTool } from "./draftTools";
import { useFinish } from "./useFinish";
import { useModify } from "./useModify";
import { annotationParts, type AnnoParts } from "../../draft/annotate";
import { distToSegment } from "../../math/vec";
import { pointInPolygon } from "../../sketch/profiles";
import { simplifyStroke, splineSvgPath } from "../../math/spline";

export type { DraftTool };

/** 指が動いたとみなす距離(px)。これより小さい動きはタップ */
const MOVE_PX = 8;
/** 点に吸いつく距離(px) */
const SNAP_PX = 22;
/** 寸法の数字の、画面での いちばん小さい大きさ(px)。用紙を小さくうつしても読めるように */
const MIN_DIM_PX = 12;
/** 線に吸いつく・線をタップしたとみなす距離(px) */
const LINE_PX = 12;
/** 指でなぞった曲線を へらすとき、けずる ゆれの大きさ(px) */
const STROKE_TOL_PX = 4;

/** 数で入れる画面のようす */
type NumberAsk =
  | { kind: "length" }
  | { kind: "angle"; length: number }
  | { kind: "rectW" }
  | { kind: "rectH"; width: number }
  | { kind: "diameter" }
  | { kind: "radius" };

interface Props {
  doc: DraftDoc;
  tool: DraftTool;
  setTool: (t: DraftTool) => void;
  lineKind: LineKind;
  setLineKind: (k: LineKind) => void;
  /** 2D の形を 3D の絵にする(えらんだ線だけ) */
  onTo3D: (shapes: DraftShape[]) => void;
  /** えらんだ線の図を、ほかの種類の図にかき直す(2026-12-25) */
  onConvert: (shapes: DraftShape[]) => void;
}

export function DraftEditor({ doc, tool, setTool, lineKind, setLineKind, onTo3D, onConvert }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const f = scaleFactor(doc.scale);
  const paper = paperInWorld(doc);
  const [vp, setVp] = useState<Viewport>({ cx: paper.width / 2, cy: paper.height / 2, scale: 2, width: 800, height: 600 });
  /** ホイールを押したままのドラッグで画面を動かす(2026-12-22) */
  const middlePan = useMiddlePan(vp, setVp);
  const doubleTap = useDoubleTap();
  const [sides, setSides] = useState(6);
  const [straight, setStraight] = useState(false);
  /** いま置いてある点(線・長方形・円などの とちゅう) */
  const [pending, setPending] = useState<Vec2[]>([]);
  /** 続けてかいている線の、始めの点(ここをタップすると閉じて終わる) */
  const chainStart = useRef<Vec2 | null>(null);
  const [cursor, setCursor] = useState<Snap | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [ask, setAsk] = useState<NumberAsk | null>(null);
  const [textAsk, setTextAsk] = useState<{ at: Vec2; edit?: DraftText } | null>(null);

  // ---- 画面の大きさ・用紙全体を見る ----
  const fit = (w = vp.width, h = vp.height) => {
    const scale = Math.min((w - 40) / paper.width, (h - 40) / paper.height);
    setVp({ cx: paper.width / 2, cy: paper.height / 2, scale: Math.max(scale, 0.05), width: w, height: h });
  };
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    let first = true;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w <= 0 || h <= 0) return;
      if (first) {
        first = false;
        fit(w, h);
      } else setVp((v) => ({ ...v, width: w, height: h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // 用紙の向き・縮尺が変わったら、用紙全体が見えるようにし直す
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.orientation, doc.scale.paper, doc.scale.real]);

  // 道具を変えたら、とちゅうの点と えらんだものを消す
  useEffect(() => {
    setPending([]);
    chainStart.current = null;
    setSelection([]);
    setCursor(null);
  }, [tool]);
  // もどす などで、えらんだ図形がなくなったら えらびから外す
  useEffect(() => {
    setSelection((sel) => sel.filter((id) => doc.shapes.some((s) => s.id === id)));
  }, [doc.shapes]);

  // Esc で、とちゅうの点をやめる(なおす道具のとちゅうも)
  const cancelModify = useRef<() => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".dialog-backdrop")) return;
      setPending([]);
      chainStart.current = null;
      setSelection([]);
      cancelModify.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- 吸いつき ----
  const snapPoints = useMemo(() => [...keyPoints(doc.shapes), ...allIntersections(doc.shapes)], [doc.shapes]);
  const grid = gridStep(vp.scale);
  const iso = doc.sheet === "iso";
  const snapAt = (screen: Vec2, from?: Vec2): Snap => {
    const w = toWorld(vp, screen);
    // 曲線をかいている とちゅうは、始めの点に吸いつく(タップすると閉じた形になる。まだ線がないので、ほかの吸いつきでは合わない)
    const start = chainStart.current;
    if (tool === "spline" && start && pending.length >= 2 && dist(toScreen(vp, start), screen) < SNAP_PX) return { at: start, kind: "end" };
    // 斜眼紙のときは、四角い目もりのかわりに ななめの目の交点に吸いつく(はし・交点・線の上 が先)
    let s = findSnap(w, { points: snapPoints, shapes: doc.shapes, pointRadius: SNAP_PX / vp.scale, lineRadius: LINE_PX / vp.scale, grid: iso ? 0 : grid });
    if (iso && s.kind === "free") s = { at: nearestIsoPoint(w, grid), kind: "grid" };
    // 斜眼紙で「線の上」のときは、その線が目の交点を通っていれば交点に置く(等角図の軸の線は1マスごとに通る)
    if (iso && s.kind === "on") {
      const q = nearestIsoPoint(s.at, grid);
      if (dist(q, s.at) < grid / 2 && doc.shapes.some((sh) => isCurve(sh) && distToShape(q, sh) < 1e-6)) s = { at: q, kind: "on" };
    }
    // 線は、横・縦の近くなら まっすぐにそろえる(「まっすぐ」がオンなら必ず)。はし などに吸いついたときは そのまま
    // 斜眼紙では 横・縦のかわりに 等角図の軸(30°・90°・150°)にそろえ、長さは1マスごとにする
    if (from && tool === "line" && (straight || s.kind === "grid" || s.kind === "free")) {
      const at = iso ? isoStraighten(from, s.at, straight, s.kind === "grid" ? grid : 0) : straighten(from, s.at, straight);
      if (at !== s.at) s = { at, kind: s.kind === "free" || s.kind === "grid" ? s.kind : "free" };
    }
    return s;
  };

  // ---- タップした図形 ----
  const hitShape = (screen: Vec2): DraftShape | null => {
    const w = toWorld(vp, screen);
    let best: DraftShape | null = null;
    let bestD = LINE_PX / vp.scale;
    for (const s of doc.shapes) {
      let d: number;
      if (s.type === "text") {
        const h = s.size / f;
        const width = s.text.length * h * 0.95;
        const inside = w[0] >= s.at[0] && w[0] <= s.at[0] + width && w[1] >= s.at[1] - h * 0.2 && w[1] <= s.at[1] + h;
        d = inside ? 0 : Infinity;
      } else if (s.type === "dim" || s.type === "dia") {
        // 寸法: 寸法線・引き出し線の近く、または数字の近く
        const parts = annotationParts(s, f)!;
        d = Math.min(
          ...parts.lines.flatMap((l) => l.slice(1).map((q, i) => distToSegment(w, l[i], q))),
          ...parts.texts.map((t) => Math.max(0, dist(w, t.at) - (t.size / f) * 1.2)),
        );
      } else if (s.type === "hatch") {
        d = Infinity; // 斜線は、ほかに当たるものがないときだけ(下で調べる)
      } else d = distToShape(w, s);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best) return best;
    // 線に当たらなければ、タップした所をふくむ斜線
    return [...doc.shapes].reverse().find((s) => s.type === "hatch" && pointInPolygon(w, s.loop) && !(s.holes ?? []).some((h) => pointInPolygon(w, h))) ?? null;
  };

  // ---- 点を置く ----
  const finishChain = () => {
    // 曲線は、終わるときに まとめて1本にする(とちゅうでは まだ形にしていない)
    if (tool === "spline") commitDraft(addShapes(doc, [makeSpline(pending, false, lineKind)]));
    setPending([]);
    chainStart.current = null;
  };

  const place = (p: Vec2) => {
    const last = pending.at(-1);
    if (tool === "line") {
      if (!last) {
        chainStart.current = p;
        return setPending([p]);
      }
      commitDraft(addShapes(doc, [makeLine(last, p, lineKind)]));
      // 始めの点にもどったら、形が閉じたので終わる
      if (chainStart.current && pending.length > 0 && dist(p, chainStart.current) < 1e-6) return finishChain();
      return setPending([p]);
    }
    if (tool === "spline") {
      if (!last) {
        chainStart.current = p;
        return setPending([p]);
      }
      if (dist(p, last) < 1e-6) return; // 同じ所をもう一度タップしても、点はふやさない
      // 始めの点にもどったら、閉じた曲線にして終わる
      if (chainStart.current && pending.length >= 2 && dist(p, chainStart.current) < 1e-6) {
        commitDraft(addShapes(doc, [makeSpline(pending, true, lineKind)]));
        setPending([]);
        chainStart.current = null;
        return;
      }
      return setPending([...pending, p]);
    }
    if (tool === "rect") {
      if (!last) return setPending([p]);
      commitDraft(addShapes(doc, makeRect(last, p, lineKind)));
      return setPending([]);
    }
    if (tool === "circle") {
      if (!last) return setPending([p]);
      commitDraft(addShapes(doc, [makeCircle(last, dist(last, p), lineKind)]));
      return setPending([]);
    }
    if (tool === "polygon") {
      if (!last) return setPending([p]);
      commitDraft(addShapes(doc, makePolygon(last, p, sides, lineKind)));
      return setPending([]);
    }
    if (tool === "arc") {
      if (pending.length < 2) return setPending([...pending, p]);
      commitDraft(addShapes(doc, [makeArc(pending[0], pending[1], p, lineKind)]));
      return setPending([]);
    }
    if (tool === "text") setTextAsk({ at: p });
  };

  const tapShape = (screen: Vec2) => {
    const hit = hitShape(screen);
    if (tool === "erase") {
      if (hit) commitDraft(deleteShapes(doc, [hit.id]));
      return;
    }
    if (!hit) return setSelection([]);
    // 文字をタップしたら、なおす画面を出す(えらんでいないときだけ)
    if (hit.type === "text" && selection.length === 0) return setTextAsk({ at: hit.at, edit: hit });
    setSelection((sel) => (sel.includes(hit.id) ? sel.filter((x) => x !== hit.id) : [...sel, hit.id]));
  };

  // ---- 指・マウス ----
  const pointers = useRef(new Map<number, Vec2>());
  const gesture = useRef<{ dist: number; mid: Vec2; vp: Viewport } | null>(null);
  const press = useRef<{ id: number; start: Vec2; moved: boolean; vpStart: Viewport; startSnap: Snap | null } | null>(null);
  /** 曲線の道具で、指でなぞっている線(画面の座標)。なぞり終わったら 点をへらして曲線にする */
  const [stroke, setStroke] = useState<Vec2[] | null>(null);
  const local = (e: React.PointerEvent | React.WheelEvent): Vec2 => {
    const r = (e.currentTarget as Element).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  /** 点を置いて形をかく道具か(えらぶ・けす・なおす道具は、図形をタップする) */
  const drawing = groupOf(tool) === "draw" && tool !== "select" && tool !== "erase";

  // なおす道具と、えらんだ図形への操作(useModify.ts)
  const modify = useModify({ doc, tool, lineKind, hitShape, snapAt: (sc) => snapAt(sc), select: setSelection });
  /** 吸いつきの印を出すか(点を置く所) */
  // しあげる道具(useFinish.ts)
  const finish = useFinish({ doc, tool, hitShape, snapAt: (sc) => snapAt(sc), toWorld: (sc) => toWorld(vp, sc) });
  const finishing = isFinishTool(tool);
  /** 点をタップする所か(なおす道具・しあげる道具の一部) */
  const wantsPoint = modify.wantsPoint || (finishing && finish.wantsPoint);
  const showsSnap = drawing || wantsPoint;
  /** とちゅうの点を ぜんぶやめる(続けてかいた線は のこる) */
  const cancelPending = () => {
    setPending([]);
    chainStart.current = null;
  };

  // とちゅうのあいだは、上の「もどす」で とちゅうの点を1つずつもどせるようにする
  const inProgress = pending.length > 0 || modify.busy || finish.busy;
  useEffect(() => {
    if (!inProgress) return;
    setStepBack(() => {
      if (pending.length > 1) setPending(pending.slice(0, -1));
      else if (pending.length === 1) cancelPending();
      else cancelModify.current();
    });
    return () => setStepBack(null);
  }, [inProgress, pending]);

  cancelModify.current = () => {
    modify.cancel();
    finish.cancel();
  };
  /** かこんでえらぶ(「えらぶ」で、ドラッグした四角の中の図形をえらぶ) */
  const [boxMode, setBoxMode] = useState(false);
  const [box, setBox] = useState<{ a: Vec2; b: Vec2 } | null>(null);
  useEffect(() => setBoxMode(false), [tool]);

  const onPointerDown = (e: React.PointerEvent) => {
    doubleTap.down(e);
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = local(e);
    // ホイールを押したら、どの道具でも画面を動かすだけ(点は置かない)
    if (middlePan.begin(e, p)) return;
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) {
      press.current = null;
      const [a, b] = [...pointers.current.values()];
      gesture.current = { dist: dist(a, b), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], vp };
      setStroke(null); // 2本指で動かすときは、なぞった線を すてる
      return;
    }
    if (pointers.current.size > 2) return;
    const s = drawing ? snapAt(p, pending.at(-1)) : wantsPoint ? snapAt(p) : null;
    press.current = { id: e.pointerId, start: p, moved: false, vpStart: vp, startSnap: s };
    if (s) setCursor(s);
    if (tool === "spline" && pending.length === 0) setStroke([p]);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
    if (middlePan.move(e, p)) return;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    const g = gesture.current;
    if (g && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const scale = Math.min(Math.max(g.vp.scale * (dist(a, b) / g.dist), 0.05), 200);
      const m: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const anchor = toWorld(g.vp, g.mid);
      const nv = { ...g.vp, scale, width: vp.width, height: vp.height };
      const now = toWorld(nv, m);
      setVp({ ...nv, cx: g.vp.cx + anchor[0] - now[0], cy: g.vp.cy + anchor[1] - now[1] });
      return;
    }
    const pr = press.current;
    if (drawing) {
      // マウスは のせているだけで、指は おしている間だけ、どこに点が入るかを見せる
      if (pr || e.pointerType === "mouse") setCursor(snapAt(p, pending.at(-1) ?? (pr?.moved ? pr.startSnap?.at : undefined)));
    } else if (wantsPoint && (pr || e.pointerType === "mouse")) setCursor(snapAt(p));
    if (!pr || pr.id !== e.pointerId) return;
    if (!pr.moved && dist(p, pr.start) > MOVE_PX) pr.moved = true;
    if (stroke && pr.moved) setStroke((st) => (st ? [...st, p] : st));
    if (pr.moved && boxMode && tool === "select") {
      setBox({ a: toWorld(vp, pr.start), b: toWorld(vp, p) });
    } else if (pr.moved && !drawing) {
      const d: Vec2 = [p[0] - pr.start[0], p[1] - pr.start[1]];
      setVp((v) => ({ ...v, cx: pr.vpStart.cx - d[0] / v.scale, cy: pr.vpStart.cy + d[1] / v.scale }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const p = local(e);
    if (middlePan.end(e)) return;
    pointers.current.delete(e.pointerId);
    if (gesture.current) {
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    const pr = press.current;
    press.current = null;
    if (!pr || pr.id !== e.pointerId) return;
    if (!drawing) {
      if (box) {
        selectInBox(box.a, box.b);
        setBox(null);
        return;
      }
      if (pr.moved) return;
      if (wantsPoint && e.pointerType !== "mouse" && !finish.busy) setCursor(null);
      if (finishing) finish.onTap(p);
      else if (isModifyTool(tool) || modify.xform) modify.onTap(p);
      else tapShape(p);
      return;
    }
    if (e.pointerType !== "mouse") setCursor(null);
    // 線の道具: ダブルクリック(ダブルタップ)したら、1回目で置いた点を最後の点にして、線をかき終える
    const dbl = !pr.moved && doubleTap.tap(p);
    if (pr.moved) doubleTap.reset();
    if ((tool === "line" || tool === "spline") && dbl) return finishChain();
    // 曲線の道具で なぞったとき: なぞった線を 少ない点にして、曲線にする
    if (tool === "spline" && stroke) {
      setStroke(null);
      if (pr.moved && pending.length === 0) return finishStroke(stroke, pr.startSnap, p);
    }
    // 指を置いたまま動かしたとき: 置いた所が1つ目の点、はなした所が次の点
    if (pr.moved && pending.length === 0 && pr.startSnap && tool !== "text" && tool !== "arc") {
      const second = snapAt(p, pr.startSnap.at).at;
      if (dist(second, pr.startSnap.at) < 1e-6) return place(pr.startSnap.at);
      // place は pending を見るので、1つ目を置いた状態で2つ目を置く
      return placeTwo(pr.startSnap.at, second);
    }
    place(snapAt(p, pending.at(-1)).at);
  };

  /**
   * 指でなぞった線を曲線にする。はしは 吸いつき先(はし・交点など)に合わせる。
   * 終わりが始まりの近くなら、閉じた曲線にする。
   */
  const finishStroke = (screenPts: Vec2[], startSnap: Snap | null, endScreen: Vec2) => {
    const pts = simplifyStroke([...screenPts, endScreen], STROKE_TOL_PX).map((q) => toWorld(vp, q));
    if (pts.length < 2) return;
    const closed = pts.length >= 3 && dist(screenPts[0], endScreen) < SNAP_PX;
    if (startSnap) pts[0] = startSnap.at;
    if (closed) pts.pop();
    else pts[pts.length - 1] = snapAt(endScreen).at;
    commitDraft(addShapes(doc, [makeSpline(pts, closed, lineKind)]));
  };

  /** 四角の中に すっぽり入っている図形を えらぶ */
  const selectInBox = (a: Vec2, b: Vec2) => {
    const lo: Vec2 = [Math.min(a[0], b[0]), Math.min(a[1], b[1])];
    const hi: Vec2 = [Math.max(a[0], b[0]), Math.max(a[1], b[1])];
    const inside = (s: DraftShape) => {
      const bb = shapesBounds([s]);
      return !!bb && bb.min[0] >= lo[0] && bb.min[1] >= lo[1] && bb.max[0] <= hi[0] && bb.max[1] <= hi[1];
    };
    const ids = doc.shapes.filter(inside).map((s) => s.id);
    setSelection(ids);
    if (!ids.length) toast("四角の中に すっぽり入った線が ありませんでした");
  };

  /** ドラッグで 2つの点をいっぺんに置く(線・長方形・円・多角形) */
  const placeTwo = (a: Vec2, b: Vec2) => {
    if (tool === "line") {
      commitDraft(addShapes(doc, [makeLine(a, b, lineKind)]));
      chainStart.current = a;
      return setPending([b]);
    }
    if (tool === "rect") commitDraft(addShapes(doc, makeRect(a, b, lineKind)));
    if (tool === "circle") commitDraft(addShapes(doc, [makeCircle(a, dist(a, b), lineKind)]));
    if (tool === "polygon") commitDraft(addShapes(doc, makePolygon(a, b, sides, lineKind)));
    setPending([]);
  };

  // ---- 数で入れる ----
  const canAskNumber = pending.length === 1 && (tool === "line" || tool === "rect" || tool === "circle" || tool === "polygon");
  const startAsk = () => {
    if (tool === "line") setAsk({ kind: "length" });
    else if (tool === "rect") setAsk({ kind: "rectW" });
    else if (tool === "circle") setAsk({ kind: "diameter" });
    else if (tool === "polygon") setAsk({ kind: "radius" });
  };
  const toward = cursor?.at ?? null;
  const onNumber = (v: number) => {
    const from = pending[0];
    if (!ask || !from) return;
    if (ask.kind === "rectW") return setAsk({ kind: "rectH", width: v });
    // 線は 長さ → 角度 の順に聞く(Jw_cad の「寸法」「傾き」と同じ考え方)。
    // 指をはなすと指の位置が分からなくなるタブレットでも、好きな向きに引けるようにする
    if (ask.kind === "length") return setAsk({ kind: "angle", length: v });
    setAsk(null);
    if (ask.kind === "angle") {
      const rad = (v * Math.PI) / 180;
      return place([from[0] + ask.length * Math.cos(rad), from[1] + ask.length * Math.sin(rad)]);
    }
    if (ask.kind === "rectH") return place(rectCorner(from, toward, ask.width, v));
    if (ask.kind === "diameter") return place(pointAtLength(from, toward, v / 2));
    if (ask.kind === "radius") return place(pointAtLength(from, toward, v));
  };
  /** 数字キーに最初に出す数(いまの指の位置から計った長さ・角度) */
  const askInitial = (a: NumberAsk): number => {
    const from = pending[0];
    if (a.kind === "rectH") return a.width;
    if (a.kind === "angle") {
      if (!toward || !from || dist(toward, from) < 1e-9) return 0;
      const deg = (Math.atan2(toward[1] - from[1], toward[0] - from[0]) * 180) / Math.PI;
      return Math.round(((deg % 360) + 360) % 360);
    }
    if (!toward || !from) return 10;
    return Math.max(1, Math.round(dist(toward, from) * (a.kind === "diameter" ? 2 : 1)));
  };
  const askTitle: Record<NumberAsk["kind"], string> = {
    length: "線の長さ",
    angle: "線の角度(右が 0°、上が 90°、左が 180°)",
    rectW: "横の長さ(はば)",
    rectH: "縦の長さ(高さ)",
    diameter: "円の直径",
    radius: "中心から角までの長さ",
  };

  // ---- 画面にかく ----
  const S = (p: Vec2) => toScreen(vp, p);
  const paperTL = S([0, paper.height]);
  const paperBR = S([paper.width, 0]);
  const m = FRAME_MARGIN / f;
  const frameTL = S([m, paper.height - m]);
  const frameBR = S([paper.width - m, m]);

  /** マス目(用紙の中だけ。5マスごとに こく) */
  const gridLines = useMemo(() => {
    const out: { x1: number; y1: number; x2: number; y2: number; major: boolean }[] = [];
    if (iso) {
      // 斜眼紙: たて・30°・150° の線(src/draft/isoGrid.ts)
      for (const g of isoGridLines(paper.width, paper.height, grid)) {
        const [a, b] = [S(g.a), S(g.b)];
        out.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1], major: g.major });
      }
      return out;
    }
    const nx = Math.floor(paper.width / grid);
    const ny = Math.floor(paper.height / grid);
    if (nx > 400 || ny > 400) return out;
    for (let i = 0; i <= nx; i++) {
      const [x] = S([i * grid, 0]);
      out.push({ x1: x, y1: paperTL[1], x2: x, y2: paperBR[1], major: i % 5 === 0 });
    }
    for (let j = 0; j <= ny; j++) {
      const [, y] = S([0, j * grid]);
      out.push({ x1: paperTL[0], y1: y, x2: paperBR[0], y2: y, major: j % 5 === 0 });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vp, grid, paper.width, paper.height, iso]);

  /** 寸法・斜線を、線・矢印・文字にしてかく */
  const renderAnno = (s: DraftShape, parts: AnnoParts, cls: string, key: string) => (
    <g key={key} className={`dr-anno ${cls}`} data-type={s.type} data-testid={`draft-${s.type}`}>
      {parts.lines.map((l, i) => (
        <polyline key={i} points={l.map((p) => S(p).join(",")).join(" ")} className={s.type === "hatch" ? "dr-hatch-line" : "dr-dim-line"} />
      ))}
      {parts.arrows.map((t, i) => (
        <polygon key={`a${i}`} points={t.map((p) => S(p).join(",")).join(" ")} className="dr-arrow" />
      ))}
      {parts.texts.map((t, i) => {
        const at = S(t.at);
        return (
          <text key={`t${i}`} x={at[0]} y={at[1]} fontSize={Math.max((t.size / f) * vp.scale, MIN_DIM_PX)} textAnchor={t.anchor} transform={t.angle ? `rotate(${-t.angle} ${at[0]} ${at[1]})` : undefined} className="dr-dim-text">
            {t.text}
          </text>
        );
      })}
    </g>
  );

  const renderShape = (s: DraftShape, cls: string, key?: string) => {
    const parts = annotationParts(s, f);
    if (parts) return renderAnno(s, parts, cls, key ?? s.id);
    if (s.type === "text") {
      const at = S(s.at);
      return (
        <text key={key ?? s.id} x={at[0]} y={at[1]} className={`dr-text ${cls}`} fontSize={(s.size / f) * vp.scale} data-testid="draft-text">
          {s.text}
        </text>
      );
    }
    const st = SCREEN_STYLE[s.kind];
    const common = { className: `dr-shape ${cls}`, strokeWidth: st.width, strokeDasharray: st.dash, "data-kind": s.kind, "data-type": s.type };
    if (s.type === "line") {
      const [a, b] = [S(s.a), S(s.b)];
      return <line key={key ?? s.id} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} {...common} />;
    }
    if (s.type === "circle") {
      const c = S(s.c);
      return <circle key={key ?? s.id} cx={c[0]} cy={c[1]} r={s.r * vp.scale} {...common} />;
    }
    if (s.type === "arc") return <polyline key={key ?? s.id} points={arcPoints(s.c, s.r, s.a0, s.a1).map((p) => S(p).join(",")).join(" ")} {...common} />;
    if (s.type === "spline") return <path key={key ?? s.id} d={splineSvgPath(s.points, s.closed, S)} {...common} />;
    return null;
  };

  /** かいている とちゅうの形(指・マウスのある所まで) */
  const preview = useMemo((): DraftShape[] => {
    const c = cursor?.at;
    const last = pending.at(-1);
    if (!c || !last) return [];
    if (tool === "line") return [makeLine(last, c, lineKind)].filter(Boolean) as DraftShape[];
    if (tool === "rect") return makeRect(last, c, lineKind);
    if (tool === "circle") return [makeCircle(last, dist(last, c), lineKind)].filter(Boolean) as DraftShape[];
    if (tool === "polygon") return makePolygon(last, c, sides, lineKind);
    if (tool === "arc" && pending.length === 2) return [makeArc(pending[0], pending[1], c, lineKind)].filter(Boolean) as DraftShape[];
    if (tool === "arc") return [makeCircle(pending[0], dist(pending[0], c), "thin")].filter(Boolean) as DraftShape[];
    if (tool === "spline") {
      // 始めの点に吸いついていたら、閉じた形で見せる
      const closing = pending.length >= 2 && chainStart.current && dist(c, chainStart.current) < 1e-6;
      return [makeSpline(closing ? pending : [...pending, c], !!closing, lineKind)].filter(Boolean) as DraftShape[];
    }
    return [];
  }, [cursor, pending, tool, lineKind, sides]);
  const finishPreview = finishing ? finish.preview(cursor?.at ?? null) : [];

  /** かいている とちゅうの大きさ(長さ・角度・はば…)。下の帯に出す */
  const readout = (() => {
    const c = cursor?.at;
    const last = pending.at(-1);
    if (!c || !last) return null;
    const mm = (v: number) => `${Math.round(v * 10) / 10} mm`;
    if (tool === "line") {
      const ang = (Math.atan2(c[1] - last[1], c[0] - last[0]) * 180) / Math.PI;
      return `長さ ${mm(dist(last, c))} ・ 角度 ${Math.round(((ang % 360) + 360) % 360)}°`;
    }
    if (tool === "rect") return `横 ${mm(Math.abs(c[0] - last[0]))} × 縦 ${mm(Math.abs(c[1] - last[1]))}`;
    if (tool === "circle") return `直径 ${mm(dist(last, c) * 2)}`;
    if (tool === "polygon") return `中心から角まで ${mm(dist(last, c))}`;
    if (tool === "arc") return `半径 ${mm(dist(pending[0], pending.length === 2 ? pending[1] : c))}`;
    return null;
  })();

  const hint =
    (finishing ? finish.hint : null) ??
    modify.hint ??
    (pending.length > 0 ? drawStepHint(tool, pending.length) : null) ??
    (boxMode ? "えらびたい線を、四角でかこむようにドラッグします" : toolInfo(tool).hint);
  const group = groupOf(tool);
  const groupTools = toolsOf(group);
  const cursorScreen = cursor ? S(cursor.at) : null;

  return (
    <div className="sketch-editor draft-editor">
      <div className="sk-toolbar" role="toolbar" aria-label="2D の道具">
        {/* 道具の組: かく / なおす / しあげる */}
        <div className="draft-groups" role="radiogroup" aria-label="道具の組">
          {GROUPS.map((g) => (
            <button
              key={g.group}
              type="button"
              role="radio"
              aria-checked={group === g.group}
              className={group === g.group ? "active" : ""}
              data-testid={`draft-group-${g.group}`}
              data-tip={g.tip}
              onClick={() => group !== g.group && setTool(g.first)}
            >
              {g.label}
            </button>
          ))}
        </div>
        {groupTools.map((t) => (
          <button
            key={t.tool}
            type="button"
            className={tool === t.tool ? "tool active" : "tool"}
            aria-pressed={tool === t.tool}
            data-testid={`draft-tool-${t.tool}`}
            data-tip={t.hint}
            onClick={() => setTool(t.tool)}
          >
            <span className="tool-icon" aria-hidden>
              <Icon name={t.icon} size={22} />
            </span>
            {t.label}
          </button>
        ))}
        {/* 図をかえる(2026-12-25): しあげる の組に、道具ではなく すぐ画面が出るボタンとして置く */}
        {group === "finish" && (
          <button
            type="button"
            className="tool"
            data-testid="draft-finish-convert"
            data-tip="第三角法・等角図・キャビネット図を読んで、ほかの種類の図にかき直します(えらんだ線があれば、その線だけ)"
            onClick={() => onConvert(selection.length ? doc.shapes.filter((x) => selection.includes(x.id)) : doc.shapes)}
          >
            <span className="tool-icon" aria-hidden>
              <Icon name="convert" size={22} />
            </span>
            図をかえる
          </button>
        )}
        {tool === "polygon" && (
          <div className="sides">
            <button type="button" aria-label="角を減らす" onClick={() => setSides((n) => Math.max(3, n - 1))}>
              −
            </button>
            <span data-testid="draft-polygon-sides">{sides}角形</span>
            <button type="button" aria-label="角を増やす" onClick={() => setSides((n) => Math.min(12, n + 1))}>
              ＋
            </button>
          </div>
        )}
      </div>

      <div className="sk-canvas-wrap draft-canvas-wrap" ref={wrapRef}>
        <svg
          className="sk-canvas draft-canvas"
          data-testid="draft-canvas"
          data-shapes={doc.shapes.length}
          data-sheet={iso ? "iso" : "square"}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            press.current = null;
            gesture.current = null;
            middlePan.cancel();
          }}
          onPointerLeave={(e) => e.pointerType === "mouse" && !press.current && setCursor(null)}
          // ホイールを押したときにブラウザの自動スクロールが出ないようにする(Windows の Chrome など)
          onMouseDown={(e) => e.button === MIDDLE_BUTTON && e.preventDefault()}
          onWheel={(e) => {
            const p = local(e);
            const anchor = toWorld(vp, p);
            const scale = Math.min(Math.max(vp.scale * Math.exp(-e.deltaY * 0.0015), 0.05), 200);
            const nv = { ...vp, scale };
            const now = toWorld(nv, p);
            setVp({ ...nv, cx: vp.cx + anchor[0] - now[0], cy: vp.cy + anchor[1] - now[1] });
          }}
        >
          {/* 用紙・マス目・わく */}
          <rect x={paperTL[0]} y={paperTL[1]} width={paperBR[0] - paperTL[0]} height={paperBR[1] - paperTL[1]} className="dr-paper" />
          {gridLines.map((g, i) => (
            <line key={i} {...g} className={g.major ? "sk-grid major" : "sk-grid"} />
          ))}
          <rect x={frameTL[0]} y={frameTL[1]} width={frameBR[0] - frameTL[0]} height={frameBR[1] - frameTL[1]} className="dr-frame" />

          {doc.shapes.map((s) => renderShape(s, selection.includes(s.id) || modify.picked.includes(s.id) || modify.xform?.ids.includes(s.id) ? "selected" : ""))}
          {box && (() => {
            const [p, q] = [S(box.a), S(box.b)];
            return <rect x={Math.min(p[0], q[0])} y={Math.min(p[1], q[1])} width={Math.abs(p[0] - q[0])} height={Math.abs(p[1] - q[1])} className="dr-box" />;
          })()}
          {preview.map((s, i) => renderShape(s, "preview", `pv${i}`))}
          {stroke && stroke.length > 1 && <polyline points={stroke.map((q) => q.join(",")).join(" ")} className="dr-shape preview" strokeWidth={SCREEN_STYLE[lineKind].width} data-testid="draft-stroke" />}
          {finishPreview.map((s, i) => renderShape(s, "preview", `fp${i}`))}
          {finish.points.map((p, i) => {
            const sp = S(p);
            return <circle key={`fpt${i}`} cx={sp[0]} cy={sp[1]} r={6} className="sk-pending" />;
          })}
          {/* はかった所 */}
          {finishing && finish.result?.line && (() => {
            const [a, b] = finish.result.line.map(S);
            return <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="dr-measure" />;
          })()}
          {finishing && finish.result?.region && (
            <path
              className="dr-measure-area"
              fillRule="evenodd"
              d={[finish.result.region.outer, ...finish.result.region.holes].map((r) => `M${r.map((p) => S(p).join(",")).join("L")}Z`).join(" ")}
            />
          )}

          {pending.map((p, i) => {
            const sp = S(p);
            return <circle key={`pd${i}`} cx={sp[0]} cy={sp[1]} r={6} className="sk-pending" />;
          })}
          {showsSnap && cursorScreen && cursor && (
            <g data-testid="draft-snap" data-snap={cursor.kind}>
              <circle cx={cursorScreen[0]} cy={cursorScreen[1]} r={cursor.kind === "free" || cursor.kind === "grid" ? 6 : 10} className={cursor.kind === "free" || cursor.kind === "grid" ? "sk-cursor" : "sk-cursor snapped"} />
              {SNAP_LABEL[cursor.kind] && (
                <g className="sk-readout">
                  <rect x={cursorScreen[0] + 14} y={cursorScreen[1] - 36} width={SNAP_LABEL[cursor.kind].length * 15 + 16} height={24} rx={4} />
                  <text x={cursorScreen[0] + 22} y={cursorScreen[1] - 19}>
                    {SNAP_LABEL[cursor.kind]}
                  </text>
                </g>
              )}
            </g>
          )}
        </svg>

        <div className="sk-overlay-top">
          <p className="sk-hint" data-testid="draft-hint">
            {hint}
          </p>
        </div>
        <div className="sk-overlay-bottom">
          {finishing && finish.result && (
            <span className="sk-dof done" data-testid="draft-measure-result">
              {finish.result.text}
            </span>
          )}
          {readout && (
            <span className="sk-dof" data-testid="draft-readout">
              {readout}
            </span>
          )}
          {canAskNumber && (
            <button type="button" className="primary" onClick={startAsk} data-testid="draft-number">
              <Icon name="dimension" /> 数で入れる
            </button>
          )}
          {(tool === "line" || (tool === "spline" && pending.length >= 2)) && pending.length > 0 && (
            <button type="button" onClick={finishChain} data-testid="draft-line-end">
              ここで終わる
            </button>
          )}
          {finishing && finish.busy && (
            <button type="button" onClick={finish.cancel} data-testid="draft-finish-cancel">
              やめる
            </button>
          )}
          {modify.busy && (
            <button type="button" onClick={modify.cancel} data-testid="draft-modify-cancel">
              やめる
            </button>
          )}
          {pending.length > 0 && (
            <button type="button" onClick={cancelPending} data-testid="draft-pending-cancel">
              やめる
            </button>
          )}
        </div>
      </div>

      <div className="sk-actions draft-actions" role="toolbar" aria-label="線の種類">
        <span className="sk-actions-title">{selection.length > 0 ? `えらんだ ${selection.length} こ:` : "線の種類"}</span>
        {LINE_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            className={!selection.length && lineKind === k ? "kind-btn active" : "kind-btn"}
            aria-pressed={!selection.length && lineKind === k}
            data-testid={`draft-kind-${k}`}
            data-tip={`${KIND_LABEL[k].name}: ${KIND_LABEL[k].use}。えらんだ線があれば、その線をこの種類にします`}
            onClick={() => {
              setLineKind(k);
              if (selection.length) commitDraft(setKind(doc, selection, k));
            }}
          >
            <svg width="34" height="12" aria-hidden className="kind-sample">
              <line x1="2" y1="6" x2="32" y2="6" strokeWidth={SCREEN_STYLE[k].width} strokeDasharray={SCREEN_STYLE[k].dash} />
            </svg>
            {KIND_LABEL[k].name}
          </button>
        ))}
        {tool === "select" && selection.length === 0 && (
          <button type="button" className={boxMode ? "active" : ""} aria-pressed={boxMode} onClick={() => setBoxMode((v) => !v)} data-testid="draft-box-select" data-tip="オンにすると、ドラッグした四角の中の線を まとめて えらびます">
            <Icon name="boxsel" /> かこんでえらぶ
          </button>
        )}
        {selection.length > 0 &&
          (
            [
              ["move", "move", "うごかす"],
              ["copy", "copy", "コピー"],
              ["rotate", "rotate", "回す"],
              ["mirror", "mirror", "対称にうつす"],
            ] as const
          ).map(([kind, icon, label]) => (
            <button key={kind} type="button" className={modify.xform?.kind === kind ? "active" : ""} onClick={() => modify.startXform(kind, selection)} data-testid={`draft-xform-${kind}`}>
              <Icon name={icon} /> {label}
            </button>
          ))}
        {selection.length > 0 && (
          <button type="button" onClick={() => onTo3D(doc.shapes.filter((x) => selection.includes(x.id)))} data-testid="draft-selected-to3d" data-tip="えらんだ形を、3D の絵(上の面)にして、押し出して立体にします">
            <Icon name="extrude" /> 3Dにする
          </button>
        )}
        {selection.length > 0 && (
          <button type="button" onClick={() => onConvert(doc.shapes.filter((x) => selection.includes(x.id)))} data-testid="draft-selected-convert" data-tip="えらんだ図(第三角法・等角図・キャビネット図)を、ほかの種類の図にかき直します">
            <Icon name="convert" /> 図をかえる
          </button>
        )}
        {tool === "dimension" && (
          <div className="segmented draft-choice" role="radiogroup" aria-label="寸法の向き">
            {(
              [
                ["auto", "自動"],
                ["h", "横"],
                ["v", "縦"],
                ["aligned", "ななめ"],
              ] as const
            ).map(([m, label]) => (
              <button key={m} type="button" role="radio" aria-checked={finish.dimMode === m} className={finish.dimMode === m ? "active" : ""} onClick={() => finish.setDimMode(m)} data-testid={`draft-dim-${m}`}>
                {label}
              </button>
            ))}
          </div>
        )}
        {tool === "dimension" && (
          <button type="button" className={finish.radius ? "active" : ""} aria-pressed={finish.radius} onClick={() => finish.setRadius((v) => !v)} data-testid="draft-dim-radius" data-tip="オンにすると、円の寸法を 直径(φ)ではなく 半径(R)で入れます。円弧は いつも半径です">
            円は半径(R)で
          </button>
        )}
        {tool === "hatch" && (
          <div className="segmented draft-choice" role="radiogroup" aria-label="斜線の向き">
            {([45, 135] as const).map((a) => (
              <button key={a} type="button" role="radio" aria-checked={finish.hatchAngle === a} className={finish.hatchAngle === a ? "active" : ""} onClick={() => finish.setHatchAngle(a)} data-testid={`draft-hatch-${a}`}>
                {a === 45 ? "／ 右上がり" : "＼ 左上がり"}
              </button>
            ))}
          </div>
        )}
        {tool === "measure" && (
          <div className="segmented draft-choice" role="radiogroup" aria-label="はかるもの">
            {(
              [
                ["length", "長さ・角度"],
                ["area", "面積"],
              ] as const
            ).map(([m, label]) => (
              <button key={m} type="button" role="radio" aria-checked={finish.measureMode === m} className={finish.measureMode === m ? "active" : ""} onClick={() => finish.setMeasureMode(m)} data-testid={`draft-measure-${m}`}>
                {label}
              </button>
            ))}
          </div>
        )}
        {tool === "round" && (
          <div className="segmented draft-round-mode" role="radiogroup" aria-label="角の なおし方">
            {(["round", "chamfer"] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={modify.roundMode === m} className={modify.roundMode === m ? "active" : ""} onClick={() => modify.setRoundMode(m)} data-testid={`draft-round-${m}`}>
                {m === "round" ? "丸める" : "落とす(ななめ)"}
              </button>
            ))}
          </div>
        )}
        {selection.length > 0 && (
          <button
            type="button"
            className="danger"
            onClick={() => {
              commitDraft(deleteShapes(doc, selection));
              setSelection([]);
            }}
            data-testid="draft-delete-selected"
          >
            <Icon name="erase" /> けす
          </button>
        )}
        {tool === "line" && (
          <button type="button" className={straight ? "active" : ""} aria-pressed={straight} onClick={() => setStraight((v) => !v)} data-testid="draft-straight"
            data-tip={iso ? "オンにすると、線が 等角図の3つの向き(右上・たて・左上)だけになります(オフでも、その近くでは そろえます)" : "オンにすると、線が横か縦だけになります(オフでも、横・縦の近くでは まっすぐにそろえます)"}
          >
            {iso ? "まっすぐ(ななめ・たて)" : "まっすぐ(横・縦)"}
          </button>
        )}
        <button type="button" onClick={() => fit()} data-testid="draft-fit" data-tip="用紙ぜんたいが見える大きさにもどします">
          <Icon name="fit" /> 全体
        </button>
      </div>

      {ask && (
        <NumberPad
          title={askTitle[ask.kind]}
          unit={ask.kind === "angle" ? "°" : "mm"}
          allowZero={ask.kind === "angle"}
          initial={askInitial(ask)}
          onSubmit={(v) => onNumber(v)}
          onCancel={() => setAsk(null)}
        />
      )}
      {modify.pad && (
        <NumberPad title={modify.pad.title} unit={modify.pad.unit} initial={modify.pad.initial} onSubmit={(v) => modify.pad!.onSubmit(v)} onCancel={modify.closePad} />
      )}
      {textAsk && (
        <TextDialog
          title={textAsk.edit ? "文字をなおす" : "文字を入れる"}
          initialText={textAsk.edit?.text ?? ""}
          initialSize={textAsk.edit?.size ?? 5}
          sizes={[2.5, 3.5, 5, 7, 10]}
          note="文字の大きさは、印刷した紙の上での高さです。図面の中の文字は 3.5mm か 5mm がふつうです。"
          onSubmit={(text, size) => {
            commitDraft(textAsk.edit ? updateText(doc, textAsk.edit.id, text, size) : addShapes(doc, [makeText(textAsk.at, text, size)]));
            setTextAsk(null);
          }}
          onCancel={() => setTextAsk(null)}
        />
      )}
    </div>
  );
}
