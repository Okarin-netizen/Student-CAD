// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

import { useSyncExternalStore } from "react";
import { newId, nextName } from "../doc/ids";
import { readDeviceAuthor, saveDeviceAuthor } from "./author";
import {
  emptyDocument,
  type CadDocument,
  type ExtrudeFeature,
  type Feature,
  type FilletFeature,
  type MirrorFeature,
  type PatternFeature,
  type RevolveFeature,
  type Variable,
  type Id,
  type PlaneRef,
  type SketchFeature,
  type Author,
  type DocMeta,
  type DrawingNotes,
  type Assignment,
  type LoftFeature,
  type ShellFeature,
  type SweepFeature,
  type LookId,
  type Underlay,
  type WorkMemo,
  type PrimitiveFeature,
  type PrimitiveShape,
  type MoveFeature,
} from "../doc/types";
import { findProfiles } from "../sketch/profiles";
import type { RebuildReply } from "../worker/cad.worker";
import type { SketchData } from "../sketch/edit";
import { applyVariables, forgetName, renameInDoc } from "../doc/variables";
import { dependents, usedSketchIds } from "../doc/links";
import { screenWords } from "./terms";
import { PRIMITIVE_LABELS, primitiveDefaults } from "../doc/primitive";
import type { CutList } from "../drawing/cutList";

export type Mode =
  | { kind: "model" }
  /** スケッチを描く平面を選んでいるところ */
  | { kind: "pickPlane" }
  | { kind: "sketch"; isNew: boolean }
  /** 押し出し・回転・角を丸める・対称・ならべる・つなぐ・くりぬく・なぞるの設定中(draftOp に入っている) */
  | { kind: "op"; isNew: boolean }
  /** 図面を見ている */
  | { kind: "drawing" }
  /** 作り方の再生。れきしの最初から step 番目の作業までの形を見せる(見るだけで、変えられない) */
  | { kind: "replay"; step: number };

/** スケッチ以外の作業 */
export type OpFeature =
  | ExtrudeFeature
  | RevolveFeature
  | FilletFeature
  | MirrorFeature
  | PatternFeature
  | LoftFeature
  | ShellFeature
  | SweepFeature
  | PrimitiveFeature
  | MoveFeature;

/** ミラー・パターンで写せる作業(形を作った作業) */
export const COPYABLE_TYPES = ["extrude", "revolve", "mirror", "pattern", "loft", "sweep", "primitive"] as const;
export const isCopyable = (f: Feature) => (COPYABLE_TYPES as readonly string[]).includes(f.type);

export interface State {
  doc: CadDocument;
  past: CadDocument[];
  future: CadDocument[];
  mode: Mode;
  /** 編集中のスケッチ(完了するまで設計図には入らない) */
  draftSketch: SketchFeature | null;
  sketchPast: SketchData[];
  sketchFuture: SketchData[];
  draftOp: OpFeature | null;
  /** 角を丸める・くりぬくとき、できあがりを見せるか(見せない間は、その作業の前の立体で辺・面をえらぶ) */
  opPreview: boolean;
  selectedFeature: Id | null;
  result: RebuildReply | null;
  /** result を計算した設計図。画面に出している設計図と同じなら、result は最新 */
  resultDoc: CadDocument | null;
  busy: boolean;
  proTerms: boolean;
  toast: { text: string; kind: "info" | "error" } | null;
  /** 作品の記録(作業時間など)。もどす/やりなおすで戻らないよう、設計図とは別に持つ */
  meta: DocMeta;
  /** 図面の寸法の手直し。形を計算し直さなくてよいよう、設計図とは別に持つ */
  drawing: DrawingNotes;
}

const PRO_KEY = "student-cad:proTerms";

function readPro(): boolean {
  try {
    return localStorage.getItem(PRO_KEY) === "1";
  } catch {
    return false;
  }
}

let state: State = {
  doc: emptyDocument(),
  past: [],
  future: [],
  mode: { kind: "model" },
  draftSketch: null,
  sketchPast: [],
  sketchFuture: [],
  draftOp: null,
  opPreview: false,
  selectedFeature: null,
  result: null,
  resultDoc: null,
  busy: false,
  proTerms: readPro(),
  toast: null,
  meta: newMeta(),
  drawing: emptyNotes(),
};

function emptyNotes(): DrawingNotes {
  return { hidden: [], added: [] };
}

/** 新しい作品の記録。作った人は、端末に覚えている人にしておく */
function newMeta(): DocMeta {
  const now = new Date().toISOString();
  return { createdAt: now, updatedAt: now, activeSeconds: 0, author: readDeviceAuthor() };
}

/** 5分より長く手が止まっていたら、その間は作業時間に数えない */
const IDLE_MS = 5 * 60 * 1000;
let lastActive = 0;

/** 作業した(設計図やスケッチを変えた)ことを記録する */
function touch(): Partial<State> {
  const now = Date.now();
  const gap = now - lastActive;
  const add = lastActive > 0 && gap < IDLE_MS ? gap / 1000 : 0;
  lastActive = now;
  return { meta: { ...state.meta, updatedAt: new Date(now).toISOString(), activeSeconds: Math.round(state.meta.activeSeconds + add) } };
}

/** 保存・提出するときの設計図(作品の記録を入れたもの) */
export function docForSave(s: State): CadDocument {
  const notes = s.drawing.hidden.length || s.drawing.added.length ? { drawing: s.drawing } : {};
  return { ...s.doc, meta: s.meta, ...notes };
}

const listeners = new Set<() => void>();

export function getState() {
  return state;
}

export function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...p };
  for (const l of listeners) l();
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

const HISTORY_LIMIT = 100;

// ---- 設計図の変更(もどす/やりなおすの対象) ----

export function commitDoc(next: CadDocument) {
  setState((s) => ({ doc: next, past: [...s.past, s.doc].slice(-HISTORY_LIMIT), future: [], ...touch() }));
}

/** 作品を入れかえる(開く・新しく始める)。作品の記録はその作品のものにする */
export function replaceDoc(next: CadDocument) {
  const { meta, drawing, ...doc } = next;
  lastActive = 0;
  // 作った人が入っていない古い作品は、この端末の人にしておく
  const m = meta ? { ...meta, author: meta.author ?? readDeviceAuthor() } : newMeta();
  // 名前のない作品は、ファイル名や図面の題名が空にならないよう名前をつける
  if (typeof doc.name !== "string" || !doc.name.trim()) doc.name = emptyDocument().name;
  setState({ doc, meta: m, drawing: drawing ?? emptyNotes(), past: [], future: [], mode: { kind: "model" }, draftSketch: null, draftOp: null, selectedFeature: null });
}

/**
 * もどす/やりなおすが使える画面か。
 * 押し出しなどの設定中・図面・再生の間は使えない(Ctrl+Z で作業が消えてしまうため。画面のボタンも同じ条件で止めている)
 */
export function canUseHistory(mode: Mode): boolean {
  return mode.kind === "model" || mode.kind === "sketch";
}

export function undo() {
  const s = state;
  if (!canUseHistory(s.mode)) return;
  if (s.mode.kind === "sketch") {
    const prev = s.sketchPast.at(-1);
    if (!prev || !s.draftSketch) return;
    setState({
      draftSketch: { ...s.draftSketch, ...prev },
      sketchPast: s.sketchPast.slice(0, -1),
      sketchFuture: [...s.sketchFuture, pick(s.draftSketch)],
    });
    return;
  }
  const prev = s.past.at(-1);
  if (!prev) return;
  setState({ doc: prev, past: s.past.slice(0, -1), future: [s.doc, ...s.future] });
}

export function redo() {
  const s = state;
  if (!canUseHistory(s.mode)) return;
  if (s.mode.kind === "sketch") {
    const next = s.sketchFuture.at(-1);
    if (!next || !s.draftSketch) return;
    setState({
      draftSketch: { ...s.draftSketch, ...next },
      sketchFuture: s.sketchFuture.slice(0, -1),
      sketchPast: [...s.sketchPast, pick(s.draftSketch)],
    });
    return;
  }
  const [next, ...rest] = s.future;
  if (!next) return;
  setState({ doc: next, past: [...s.past, s.doc].slice(-HISTORY_LIMIT), future: rest });
}

const pick = (s: SketchFeature): SketchData => ({ entities: s.entities, constraints: s.constraints });

// ---- スケッチ ----

export function startPickPlane() {
  setState({ mode: { kind: "pickPlane" }, selectedFeature: null });
}

export function startSketch(plane: PlaneRef) {
  const names = state.doc.features.map((f) => f.name);
  const sketch: SketchFeature = {
    id: newId("sk"),
    type: "sketch",
    name: nextName("スケッチ", names),
    plane,
    entities: [],
    constraints: [],
  };
  setState({ mode: { kind: "sketch", isNew: true }, draftSketch: sketch, sketchPast: [], sketchFuture: [] });
}

/** スケッチの中身を変える(スケッチの中の「もどす」に積む) */
export function editSketch(next: SketchData, recordFrom?: SketchData) {
  const s = state;
  if (!s.draftSketch) return;
  setState({
    draftSketch: { ...s.draftSketch, ...next },
    sketchPast: [...s.sketchPast, recordFrom ?? pick(s.draftSketch)].slice(-HISTORY_LIMIT),
    sketchFuture: [],
    ...touch(),
  });
}

/** ドラッグ中のように、もどすに積まずに形だけ変える */
export function previewSketch(next: SketchData) {
  if (!state.draftSketch) return;
  setState({ draftSketch: { ...state.draftSketch, ...next } });
}

/** 下絵を置く・変える・消す(2026-12-12)。形は変わらないので、絵の「もどす」には積まない */
export function setUnderlay(underlay: Underlay | undefined) {
  if (!state.draftSketch) return;
  setState({ draftSketch: { ...state.draftSketch, underlay } });
}

export function finishSketch(): SketchFeature | null {
  const s = state;
  if (s.mode.kind !== "sketch" || !s.draftSketch) return null;
  const sk = s.draftSketch;
  // 何もかかずに「かけた!」を押したときは、からの絵を作業のれきしに残さない(2026-12-22 使いやすさの確認)。
  // 下絵だけ入れた絵は、あとでなぞるために残す。
  if (s.mode.isNew && sk.entities.length === 0 && !sk.underlay) {
    cancelMode();
    toast("何もかいていないので、絵は作りませんでした");
    return null;
  }
  const features = s.mode.isNew ? [...s.doc.features, sk] : s.doc.features.map((f) => (f.id === sk.id ? sk : f));
  commitDoc({ ...s.doc, features });
  setState({ mode: { kind: "model" }, draftSketch: null, sketchPast: [], sketchFuture: [], selectedFeature: sk.id });
  return sk;
}

/**
 * 立体ができているか。なければ「先に立体を作って」と知らせて false。
 * 図面・角を丸める・対称・くりぬくのように、立体がないと始められない作業の入り口で使う
 */
function requireBody(): boolean {
  if (state.result?.mesh) return true;
  toast("先に立体を作ってください", "error");
  return false;
}

export function startDrawing() {
  if (!requireBody()) return;
  setState({ mode: { kind: "drawing" }, selectedFeature: null });
}

// ---- 作り方の再生 ----

export function startReplay() {
  if (state.doc.features.length === 0) return toast("まだ作業がありません");
  setState({ mode: { kind: "replay", step: 1 }, selectedFeature: null });
}

/** 再生の位置を変える(1〜作業の数) */
export function setReplayStep(step: number) {
  if (state.mode.kind !== "replay") return;
  const n = state.doc.features.length;
  setState({ mode: { kind: "replay", step: Math.max(1, Math.min(n, step)) } });
}

/** 課題を入れる・変える(先生が作るとき)。undefined で課題を外す */
export function setAssignment(assignment: Assignment | undefined) {
  commitDoc({ ...state.doc, assignment });
}

export function cancelMode() {
  setState({ mode: { kind: "model" }, draftSketch: null, draftOp: null, sketchPast: [], sketchFuture: [] });
}

// ---- 押し出し・回転・角を丸める ----

const sketchesOf = () => state.doc.features.filter((f): f is SketchFeature => f.type === "sketch");

/** まだ使っていないスケッチ(なければ最後のスケッチ) */
function pickSketch(sketchId?: Id): Id | null {
  const sketches = sketchesOf();
  if (sketches.length === 0) {
    toast("先にスケッチをかいてください", "error");
    return null;
  }
  const used = usedSketches();
  return sketchId ?? [...sketches].reverse().find((s) => !used.has(s.id))?.id ?? sketches.at(-1)!.id;
}

const names = () => state.doc.features.map((f) => f.name);

/** 立体を作るのにもう使ったスケッチ */
const usedSketches = () => usedSketchIds(state.doc);

/**
 * なぞる(スイープ)。道すじ(閉じていない線)のスケッチと、断面(閉じた形)のスケッチを自動でえらぶ。
 * どちらも、まだ使っていないもののうち新しいものを使う。
 */
export function startSweep() {
  const used = usedSketches();
  const newestFirst = [...sketchesOf()].reverse();
  /** まだ使っていないスケッチから探し、なければ使ったものからも探す */
  const findSketch = (ok: (s: SketchFeature) => boolean) =>
    newestFirst.find((s) => !used.has(s.id) && ok(s)) ?? newestFirst.find(ok);
  const path = findSketch((s) => findProfiles(s).paths.length > 0);
  const profile = findSketch((s) => s.id !== path?.id && findProfiles(s).regions.length > 0);
  if (!path || !profile) {
    toast("道すじ(閉じていない線)のスケッチと、断面(閉じた形)のスケッチを、べつべつにかいてください", "error");
    return;
  }
  startOp({ id: newId("sw"), type: "sweep", name: nextName("スイープ", names()), pathId: path.id, profileId: profile.id, operation: "add" });
}

/** つなぐ(ロフト)。まだ使っていないスケッチを、かいた順に全部えらんでおく */
export function startLoft() {
  const used = usedSketches();
  const free = sketchesOf().filter((s) => !used.has(s.id));
  if (sketchesOf().length < 2) {
    toast("つなぐには、高さのちがう面にかいたスケッチが2つ以上いります", "error");
    return;
  }
  const sketchIds = (free.length >= 2 ? free : sketchesOf().slice(-2)).map((s) => s.id);
  startOp({ id: newId("lf"), type: "loft", name: nextName("ロフト", names()), sketchIds, operation: "add", ruled: false });
}

/** くりぬく。取りのぞく面は 3D でタップしてえらぶ */
export function startShell() {
  if (!requireBody()) return;
  startOp({ id: newId("sh"), type: "shell", name: nextName("くりぬき", names()), thickness: 2, faces: [] });
}

/** 3D で辺や面をえらぶ作業(えらぶ間は、その作業の前の形を見せる) */
export const picksOnBody = (f: Feature) => f.type === "fillet" || f.type === "shell";

function startOp(op: OpFeature) {
  setState({ mode: { kind: "op", isNew: true }, draftOp: op, opPreview: !picksOnBody(op), selectedFeature: null });
}

export function startExtrude(sketchId?: Id) {
  const target = pickSketch(sketchId);
  if (!target) return;
  startOp({ id: newId("ex"), type: "extrude", name: nextName("押し出し", names()), sketchId: target, distance: 10, operation: "add", flip: false });
}

/** 回す軸のはじめの値。補助線があれば、それを軸にする(コマやコップをかくときの決まった手順) */
export function defaultRevolveAxis(sketch: SketchFeature | undefined): RevolveFeature["axis"] {
  const axisLine = sketch?.entities.find((e) => e.type === "line" && e.construction);
  return axisLine ? { kind: "line", line: axisLine.id } : { kind: "y" };
}

export function startRevolve(sketchId?: Id) {
  const target = pickSketch(sketchId);
  if (!target) return;
  const sk = sketchesOf().find((s) => s.id === target)!;
  startOp({
    id: newId("rv"),
    type: "revolve",
    name: nextName("回転", names()),
    sketchId: target,
    axis: defaultRevolveAxis(sk),
    angle: 360,
    operation: "add",
    flip: false,
  });
}

export function startFillet(kind: FilletFeature["kind"] = "fillet") {
  if (!requireBody()) return;
  startOp({ id: newId("fl"), type: "fillet", name: nextName(kind === "fillet" ? "丸め" : "面取り", names()), kind, radius: 2, edges: [] });
}

/**
 * 基本の立体を置く(2026-12-12)。立体がまだないときは原点に、あるときは立体の上にのせる
 * (重なって見えなくなるのをふせぐ。数はあとから変えられる)。
 */
export function startPrimitive(shape: PrimitiveShape) {
  const top = state.result?.mesh ? topOfBody() : 0;
  const base = primitiveDefaults(shape);
  startOp({ ...base, id: newId("pr"), name: nextName(PRIMITIVE_LABELS[shape], names()), z: top, operation: "add" } as PrimitiveFeature);
}

/** 立体のいちばん上の高さ(三角形の頂点から求める) */
function topOfBody(): number {
  const pos = state.result?.mesh?.vertices;
  if (!pos || pos.length < 3) return 0;
  let top = -Infinity;
  for (let i = 2; i < pos.length; i += 3) top = Math.max(top, pos[i]);
  return Number.isFinite(top) ? Math.round(top * 100) / 100 : 0;
}

/** 立体ぜんぶを うごかす・回す(2026-12-12) */
export function startMove() {
  if (!requireBody()) return;
  startOp({ id: newId("mv"), type: "move", name: nextName("うごかす", names()), dx: 0, dy: 0, dz: 0, axis: "z", angle: 0 } as MoveFeature);
}

/** 対称にする。ふつうは立体全体を、右の面(左右の真ん中)で写す */
export function startMirror() {
  if (!requireBody()) return;
  startOp({ id: newId("mi"), type: "mirror", name: nextName("ミラー", names()), source: "body", plane: "right" });
}

/** ならべる。ふつうは一番最後に形を作った作業(穴など)をならべる */
export function startPattern() {
  const last = [...state.doc.features].reverse().find(isCopyable);
  if (!last) {
    toast("先に押し出しや回転で形を作ってください", "error");
    return;
  }
  startOp({
    id: newId("pt"),
    type: "pattern",
    name: nextName("パターン", names()),
    source: last.id,
    kind: "linear",
    axis: "x",
    flip: false,
    count: 3,
    spacing: 10,
    angle: 360,
    axis2: "y",
    count2: 1,
    spacing2: 10,
  });
}

export function updateOp(patch: Partial<OpFeature>) {
  const draft = state.draftOp;
  if (!draft) return;
  const draftOp = { ...draft, ...patch } as OpFeature;
  // 丸める ⇔ 落とす を切りかえたら、自動でつけた名前(丸め1 / 面取り1)も合わせる(2026-11-13)
  if (draft.type === "fillet" && draftOp.type === "fillet" && draftOp.kind !== draft.kind && /^(丸め|面取り)\d+$/.test(draft.name)) {
    const others = state.doc.features.filter((f) => f.id !== draft.id).map((f) => f.name);
    draftOp.name = nextName(draftOp.kind === "fillet" ? "丸め" : "面取り", others);
  }
  // えらんだ辺・面がなくなったら、えらぶ画面にもどす。
  // (できあがりを見ている間に「ぜんぶはずす」を押すと、「えらびなおす」ボタンが消えて
  //   辺をタップできないままになっていた: 2026-11-13)
  const nothingPicked = picksOnBody(draftOp) && pickedCount(draftOp) === 0;
  setState({ draftOp, ...(nothingPicked ? { opPreview: false } : {}), ...touch() });
}

/** 3D でえらんだ辺や面の数(角を丸める・くりぬくのとき) */
function pickedCount(op: OpFeature): number {
  if (op.type === "fillet") return op.edges.length;
  if (op.type === "shell") return op.faces.length;
  return 0;
}

export function setOpPreview(on: boolean) {
  setState({ opPreview: on });
}

export function finishOp() {
  const s = state;
  if (s.mode.kind !== "op" || !s.draftOp) return;
  const op = s.draftOp;
  const features = s.mode.isNew ? [...s.doc.features, op] : s.doc.features.map((f) => (f.id === op.id ? op : f));
  commitDoc({ ...s.doc, features });
  setState({ mode: { kind: "model" }, draftOp: null, selectedFeature: op.id });
}

// ---- 作業のれきし ----

export function editFeature(id: Id) {
  const f = state.doc.features.find((x) => x.id === id);
  if (!f) return;
  if (f.type === "sketch") {
    setState({ mode: { kind: "sketch", isNew: false }, draftSketch: f, sketchPast: [], sketchFuture: [], selectedFeature: id });
  } else {
    setState({ mode: { kind: "op", isNew: false }, draftOp: f, opPreview: !picksOnBody(f), selectedFeature: id });
  }
}

export function deleteFeature(id: Id) {
  const gone = new Set([id, ...dependents(state.doc, id).map((f) => f.id)]);
  commitDoc({ ...state.doc, features: state.doc.features.filter((f) => !gone.has(f.id)) });
  setState({ selectedFeature: null });
}

/** 作った人を変える(作品に保存し、端末にも覚える) */
export function setAuthor(author: Author) {
  saveDeviceAuthor(author);
  setState({ meta: { ...state.meta, author } });
}

/** 材料と見た目を変える(2026-12-12)。形は変わらないので、もどす/やりなおすの対象にしない */
export function setLook(look: LookId) {
  setState({ meta: { ...state.meta, look } });
}

/** 部品表と木取り図を変える(2026-12-12)。形は変わらないので、もどす/やりなおすの対象にしない */
export function setCutList(cutList: CutList) {
  const worked = touch().meta!;
  setState({ meta: { ...worked, cutList } });
}

/** 作品メモを変える(2026-12-12)。書いている時間も作業時間に数える */
export function setMemo(memo: WorkMemo) {
  const worked = touch().meta!;
  setState({ meta: { ...worked, memo } });
}

/** 図面の寸法の手直しを変える */
export function setDrawingNotes(drawing: DrawingNotes) {
  setState({ drawing, ...touch() });
}

export function renameDoc(name: string) {
  commitDoc({ ...state.doc, name });
}

// ---- 変数 ----

/** 変数を変えたら、それを使っている寸法や作業の数も計算し直す */
function commitVariables(doc: CadDocument) {
  commitDoc(applyVariables(doc));
}

export function addVariable(name: string, expr: string) {
  const v: Variable = { id: newId("v"), name, expr, value: 0 };
  commitVariables({ ...state.doc, variables: [...(state.doc.variables ?? []), v] });
}

export function updateVariable(id: Id, patch: { name?: string; expr?: string }) {
  const old = state.doc.variables?.find((v) => v.id === id);
  if (!old) return;
  let doc = state.doc;
  // 名前を変えたら、その名前を使っている式も一緒に変える
  if (patch.name && patch.name !== old.name) doc = renameInDoc(doc, old.name, patch.name);
  if (patch.expr !== undefined) doc = { ...doc, variables: doc.variables!.map((v) => (v.id === id ? { ...v, expr: patch.expr! } : v)) };
  commitVariables(doc);
}

/** 変数を消す。それを使っていた寸法などは、いまの数のまま残す */
export function deleteVariable(id: Id) {
  const v = state.doc.variables?.find((x) => x.id === id);
  if (!v) return;
  const doc = forgetName({ ...state.doc, variables: state.doc.variables!.filter((x) => x.id !== id) }, v.name);
  commitVariables(doc);
}

/** 画面に出す設計図(編集中の作業を差し込んだもの) */
export function previewDoc(s: State): CadDocument {
  if (s.mode.kind === "replay") return { ...s.doc, features: s.doc.features.slice(0, s.mode.step) };
  const draft: Feature | null = s.mode.kind === "op" ? s.draftOp : s.mode.kind === "sketch" ? s.draftSketch : null;
  if (!draft) return s.doc;
  const idx = s.doc.features.findIndex((f) => f.id === draft.id);
  // 角を丸める辺・くりぬく面をえらんでいる間は、その作業より前の形を見せる(丸めたあとの辺はえらべないので)
  if (s.mode.kind === "op" && !s.opPreview) return { ...s.doc, features: idx >= 0 ? s.doc.features.slice(0, idx) : s.doc.features };
  const features = idx >= 0 ? s.doc.features.map((f) => (f.id === draft.id ? draft : f)) : [...s.doc.features, draft];
  return { ...s.doc, features };
}

export function setProTerms(pro: boolean) {
  try {
    localStorage.setItem(PRO_KEY, pro ? "1" : "0");
  } catch {
    // 保存できない端末でも、その場では切り替える
  }
  setState({ proTerms: pro });
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, kind: "info" | "error" = "info") {
  clearTimeout(toastTimer);
  // 「スケッチ」などの言葉は、画面の設定(ふだんの言葉 / 専門用語)に合わせる
  setState({ toast: { text: screenWords(text, state.proTerms), kind } });
  toastTimer = setTimeout(() => setState({ toast: null }), kind === "error" ? 5000 : 2500);
}
