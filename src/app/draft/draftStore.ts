// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の画面の状態と「もどす・やりなおす」。2026-12-12 追加。
// 3D の作品(../store.ts)とは別にして、2D をかいても 3D の「もどす」がまざらないようにしている。

import { useSyncExternalStore } from "react";
import { newDraft, type DraftDoc } from "../../draft/types";

/** もどせる回数(3D と同じ 100 回) */
const HISTORY_LIMIT = 100;

interface DraftState {
  doc: DraftDoc;
  past: DraftDoc[];
  future: DraftDoc[];
}

let state: DraftState = { doc: newDraft(), past: [], future: [] };
const listeners = new Set<() => void>();

function set(next: DraftState) {
  state = next;
  listeners.forEach((l) => l());
}

export const getDraft = () => state;

export function useDraft<T>(select: (s: DraftState) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(state),
  );
}

/** 作品を変える(もどせるように、前の作品を覚えておく) */
export function commitDraft(doc: DraftDoc) {
  if (doc === state.doc) return;
  set({ doc, past: [...state.past, state.doc].slice(-HISTORY_LIMIT), future: [] });
}

/** 作品を入れかえる(新しく作る・ひらく)。「もどす」の記録は消す */
export function replaceDraft(doc: DraftDoc) {
  set({ doc, past: [], future: [] });
}

/**
 * かいている とちゅう(線の始めの点を置いた・なおす道具で線をえらんだ など)を1つもどす関数。
 * 画面(DraftEditor)が、とちゅうのときだけ入れる。「もどす」は、これがあれば先にこちらを使う
 * (前は始めの点を取り消す方法がなく、「もどす」を押しても点が残っていた: 2026-12-12)
 */
let stepBack: (() => void) | null = null;

export function setStepBack(fn: (() => void) | null) {
  stepBack = fn;
  listeners.forEach((l) => l());
}

/** もどせるものがあるか(とちゅうの点、または作品の記録) */
export const canUndoDraft = (s: DraftState) => stepBack !== null || s.past.length > 0;

/** 「もどす」ボタンと Ctrl+Z: とちゅうの点があれば それを1つもどし、なければ作品を1つ前にもどす */
export function undoStep() {
  if (stepBack) stepBack();
  else undoDraft();
}

export function undoDraft() {
  const prev = state.past.at(-1);
  if (!prev) return;
  set({ doc: prev, past: state.past.slice(0, -1), future: [state.doc, ...state.future].slice(0, HISTORY_LIMIT) });
}

export function redoDraft() {
  const next = state.future[0];
  if (!next) return;
  set({ doc: next, past: [...state.past, state.doc].slice(-HISTORY_LIMIT), future: state.future.slice(1) });
}
