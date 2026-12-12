// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の かく画面(道具・用紙・指の操作)。2026-12-12 追加。
// 道具の考え方は Jw_cad を参考にした(線・矩形・円・多角形・文字・消去・読取点・線種)。
// 中学生向けに、ボタンは名前つきで大きくし、マウスの左右クリックの使い分けはなくしている。
//
// 指の操作:
// - タップで点を置く。指を置いたまま動かして はなすと、そこが次の点になる
// - 2本指で 動かす・広げる/ちぢめる。マウスはホイールで拡大、「えらぶ」で何もない所をドラッグすると動く
// - 点は、近くの はし・まんなか・中心・交点・目もり に吸いつく(Jw_cad の読取点のかわり)

import { useEffect, useMemo, useRef, useState } from "react";
import { addShapes, deleteShapes, makeArc, makeCircle, makeLine, makePolygon, makeRect, makeText, pointAtLength, rectCorner, setKind, updateText } from "../../draft/edit";
import { KIND_LABEL } from "../../draft/exportDraft";
import { allIntersections, arcPoints, dist, findSnap, keyPoints, SNAP_LABEL, straighten, distToShape, type Snap } from "../../draft/geometry";
import { FRAME_MARGIN, LINE_KINDS, paperInWorld, scaleFactor, type DraftDoc, type DraftShape, type DraftText, type LineKind, type Vec2 } from "../../draft/types";
import { gridStep, toScreen, toWorld, type Viewport } from "../sketch/geometry";
import { Icon, type IconName } from "../Icon";
import { NumberPad } from "../NumberPad";
import { TextDialog } from "../sketch/TextDialog";
import { commitDraft } from "./draftStore";

export type DraftTool = "select" | "line" | "rect" | "circle" | "arc" | "polygon" | "text" | "erase";

const TOOLS: { tool: DraftTool; label: string; icon: IconName; hint: string }[] = [
  { tool: "select", label: "えらぶ", icon: "select", hint: "線や円をタップしてえらびます。えらんだら、下で線の種類を変えたり、けしたりできます。何もない所をドラッグすると用紙が動きます" },
  { tool: "line", label: "線", icon: "line", hint: "点をタップしてつなげていきます。始めの点をタップするか「ここで終わる」で終わります" },
  { tool: "rect", label: "長方形", icon: "rect", hint: "角をタップしてから、反対の角をタップします" },
  { tool: "circle", label: "円", icon: "circle", hint: "中心をタップしてから、大きさを決める点をタップします" },
  { tool: "arc", label: "円弧", icon: "arc", hint: "中心 → 始まり → 終わりの順にタップします(左回りにかけます)" },
  { tool: "polygon", label: "多角形", icon: "polygon", hint: "中心をタップしてから、角の1つをタップします" },
  { tool: "text", label: "文字", icon: "text", hint: "文字を置きたいところ(文字の左下)をタップします" },
  { tool: "erase", label: "けす", icon: "erase", hint: "けしたい線・円・文字をタップします。まちがえたら「もどす」" },
];

/** 次に何をタップするかの案内 */
function stepHint(tool: DraftTool, placed: number): string | null {
  const slide = "(指を置いたまま動かすと、大きさを見ながら決められます)";
  if (tool === "line") return `次の点をタップ${slide}`;
  if (tool === "rect") return `反対の角をタップ${slide}`;
  if (tool === "circle" || tool === "polygon") return `大きさを決める点をタップ${slide}`;
  if (tool === "arc") return placed === 1 ? "円弧の始まりの点をタップ" : "円弧の終わりの点をタップ";
  return null;
}

/** 指が動いたとみなす距離(px)。これより小さい動きはタップ */
const MOVE_PX = 8;
/** 点に吸いつく距離(px) */
const SNAP_PX = 22;
/** 線に吸いつく・線をタップしたとみなす距離(px) */
const LINE_PX = 12;

/** 画面の線の太さ(px)と点線。印刷の太さの差が画面でも分かるようにする */
const SCREEN_STYLE: Record<LineKind, { width: number; dash?: string }> = {
  thick: { width: 2.6 },
  thin: { width: 1.2 },
  hidden: { width: 1.8, dash: "8 5" },
  center: { width: 1.2, dash: "18 4 3 4" },
};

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
}

export function DraftEditor({ doc, tool, setTool, lineKind, setLineKind }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const f = scaleFactor(doc.scale);
  const paper = paperInWorld(doc);
  const [vp, setVp] = useState<Viewport>({ cx: paper.width / 2, cy: paper.height / 2, scale: 2, width: 800, height: 600 });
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

  // Esc で、とちゅうの点をやめる
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector(".dialog-backdrop")) return;
      setPending([]);
      chainStart.current = null;
      setSelection([]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- 吸いつき ----
  const snapPoints = useMemo(() => [...keyPoints(doc.shapes), ...allIntersections(doc.shapes)], [doc.shapes]);
  const grid = gridStep(vp.scale);
  const snapAt = (screen: Vec2, from?: Vec2): Snap => {
    const w = toWorld(vp, screen);
    let s = findSnap(w, { points: snapPoints, shapes: doc.shapes, pointRadius: SNAP_PX / vp.scale, lineRadius: LINE_PX / vp.scale, grid });
    // 線は、横・縦の近くなら まっすぐにそろえる(「まっすぐ」がオンなら必ず)。はし などに吸いついたときは そのまま
    if (from && tool === "line" && (straight || s.kind === "grid" || s.kind === "free")) {
      const at = straighten(from, s.at, straight);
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
      } else d = distToShape(w, s);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  };

  // ---- 点を置く ----
  const finishChain = () => {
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
  const local = (e: React.PointerEvent | React.WheelEvent): Vec2 => {
    const r = (e.currentTarget as Element).getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const drawing = tool !== "select" && tool !== "erase";

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const p = local(e);
    pointers.current.set(e.pointerId, p);
    if (pointers.current.size === 2) {
      press.current = null;
      const [a, b] = [...pointers.current.values()];
      gesture.current = { dist: dist(a, b), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], vp };
      return;
    }
    if (pointers.current.size > 2) return;
    const s = drawing ? snapAt(p, pending.at(-1)) : null;
    press.current = { id: e.pointerId, start: p, moved: false, vpStart: vp, startSnap: s };
    if (s) setCursor(s);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = local(e);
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
    }
    if (!pr || pr.id !== e.pointerId) return;
    if (!pr.moved && dist(p, pr.start) > MOVE_PX) pr.moved = true;
    if (pr.moved && !drawing) {
      const d: Vec2 = [p[0] - pr.start[0], p[1] - pr.start[1]];
      setVp((v) => ({ ...v, cx: pr.vpStart.cx - d[0] / v.scale, cy: pr.vpStart.cy + d[1] / v.scale }));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const p = local(e);
    pointers.current.delete(e.pointerId);
    if (gesture.current) {
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    const pr = press.current;
    press.current = null;
    if (!pr || pr.id !== e.pointerId) return;
    if (!drawing) {
      if (!pr.moved) tapShape(p);
      return;
    }
    if (e.pointerType !== "mouse") setCursor(null);
    // 指を置いたまま動かしたとき: 置いた所が1つ目の点、はなした所が次の点
    if (pr.moved && pending.length === 0 && pr.startSnap && tool !== "text" && tool !== "arc") {
      const second = snapAt(p, pr.startSnap.at).at;
      if (dist(second, pr.startSnap.at) < 1e-6) return place(pr.startSnap.at);
      // place は pending を見るので、1つ目を置いた状態で2つ目を置く
      return placeTwo(pr.startSnap.at, second);
    }
    place(snapAt(p, pending.at(-1)).at);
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
  }, [vp, grid, paper.width, paper.height]);

  const renderShape = (s: DraftShape, cls: string, key?: string) => {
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
    return <polyline key={key ?? s.id} points={arcPoints(s.c, s.r, s.a0, s.a1).map((p) => S(p).join(",")).join(" ")} {...common} />;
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
    return [];
  }, [cursor, pending, tool, lineKind, sides]);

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

  const hint = (pending.length > 0 ? stepHint(tool, pending.length) : null) ?? TOOLS.find((t) => t.tool === tool)!.hint;
  const cursorScreen = cursor ? S(cursor.at) : null;

  return (
    <div className="sketch-editor draft-editor">
      <div className="sk-toolbar" role="toolbar" aria-label="2D の道具">
        {TOOLS.map((t) => (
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
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            press.current = null;
            gesture.current = null;
          }}
          onPointerLeave={(e) => e.pointerType === "mouse" && !press.current && setCursor(null)}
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

          {doc.shapes.map((s) => renderShape(s, selection.includes(s.id) ? "selected" : ""))}
          {preview.map((s, i) => renderShape(s, "preview", `pv${i}`))}

          {pending.map((p, i) => {
            const sp = S(p);
            return <circle key={`pd${i}`} cx={sp[0]} cy={sp[1]} r={6} className="sk-pending" />;
          })}
          {drawing && cursorScreen && cursor && (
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
          {tool === "line" && pending.length > 0 && (
            <button type="button" onClick={finishChain} data-testid="draft-line-end">
              ここで終わる
            </button>
          )}
          {tool !== "line" && pending.length > 0 && (
            <button type="button" onClick={() => setPending([])} data-testid="draft-pending-cancel">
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
          <button type="button" className={straight ? "active" : ""} aria-pressed={straight} onClick={() => setStraight((v) => !v)} data-testid="draft-straight" data-tip="オンにすると、線が横か縦だけになります(オフでも、横・縦の近くでは まっすぐにそろえます)">
            まっすぐ(横・縦)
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
