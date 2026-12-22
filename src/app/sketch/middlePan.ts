// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// マウスのホイール(まん中のボタン)を押したままドラッグして、画面を動かす。
// 絵をかく画面と 2D製図の画面で使う。2026-12-22 追加(おかだ さんの依頼)。
// どの道具をえらんでいても使える。線をかいている とちゅうでも、点は置かずに画面だけ動く。

import { useRef } from "react";
import type { Vec2 } from "../../doc/types";
import type { Viewport } from "./geometry";

/** マウスのまん中のボタンの番号(PointerEvent.button) */
export const MIDDLE_BUTTON = 1;

/** まん中のボタンが押されたマウスの操作か */
export const isMiddleMouse = (e: { pointerType: string; button: number }) => e.pointerType === "mouse" && e.button === MIDDLE_BUTTON;

type Pan = { pointerId: number; start: Vec2; vpStart: Viewport };

/**
 * ホイールを押したままのドラッグで画面を動かすための関数をまとめて返す。
 * begin/move/end は、そのイベントを使ったら true を返す(使ったら、ほかの操作はしない)。
 */
export function useMiddlePan(vp: Viewport, setVp: (f: (v: Viewport) => Viewport) => void) {
  const pan = useRef<Pan | null>(null);

  /** ホイールが押されたら、動かし始める */
  const begin = (e: React.PointerEvent, p: Vec2) => {
    if (!isMiddleMouse(e)) return false;
    // ブラウザの「自動スクロール」(ホイールを押すと出る矢印)を出さない
    e.preventDefault();
    pan.current = { pointerId: e.pointerId, start: p, vpStart: vp };
    return true;
  };

  /** ドラッグした分だけ画面を動かす(画面の上の向きと、図の y の向きは逆) */
  const move = (e: React.PointerEvent, p: Vec2) => {
    const pn = pan.current;
    if (!pn || pn.pointerId !== e.pointerId) return false;
    const dx = p[0] - pn.start[0];
    const dy = p[1] - pn.start[1];
    setVp((v) => ({ ...v, cx: pn.vpStart.cx - dx / v.scale, cy: pn.vpStart.cy + dy / v.scale }));
    return true;
  };

  /** ホイールをはなしたら終わる */
  const end = (e: React.PointerEvent) => {
    const pn = pan.current;
    if (!pn || pn.pointerId !== e.pointerId) return false;
    pan.current = null;
    return true;
  };

  const cancel = () => {
    pan.current = null;
  };

  return { begin, move, end, cancel, active: () => pan.current !== null };
}
