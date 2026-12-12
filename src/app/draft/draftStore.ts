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
