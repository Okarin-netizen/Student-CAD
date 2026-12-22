// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// ダブルクリック(指ならダブルタップ)を見分ける。
// 絵をかく画面と 2D製図の画面で、続けて線をかいているとき、
// ダブルクリックした点を最後の点にして線をかき終えるのに使う。2026-12-22 追加(おかだ さんの依頼)。
//
// ブラウザの dblclick は指(タッチ)では出ないことがあるので、
// pointerup の時間と場所から自分で見分ける。
// 2回のタップのあいだに、ほかのボタン(「もどす」「やめる」など)やキーを押したら、ダブルとはみなさない。

import { useEffect, useRef } from "react";
import type { Vec2 } from "../../doc/types";

/** 2回目のタップを「ダブル」とみなす時間(ミリ秒)。OS のダブルクリックの標準に近い値 */
export const DOUBLE_TAP_MS = 400;
/** 2回目のタップを「同じ所」とみなす画面の上の距離(px)。指は少しずれるので広め */
export const DOUBLE_TAP_PX = 12;

type Tap = { t: number; p: Vec2 };

/** 前のタップと今のタップが、ダブルクリック(ダブルタップ)になっているか */
export function isDoubleTap(prev: Tap | null, now: Tap): boolean {
  if (!prev) return false;
  return now.t - prev.t <= DOUBLE_TAP_MS && Math.hypot(now.p[0] - prev.p[0], now.p[1] - prev.p[1]) <= DOUBLE_TAP_PX;
}

/**
 * タップ(動かさずにはなした操作)を1つずつ渡すと、ダブルかどうかを返す。
 * ダブルになったら記録を消すので、3回続けてタップしても「ダブル」は1回だけ。
 * 画面(キャンバス)の onPointerDown では down() をよぶ。
 * キャンバスの外を押したときやキーを押したときは、記録を消す。
 */
export function useDoubleTap() {
  const last = useRef<Tap | null>(null);
  /** キャンバス(down() をよんだ要素) */
  const canvas = useRef<Element | null>(null);

  useEffect(() => {
    // つかまえる段階(capture)で見るので、ほかの処理がイベントを止めても とどく
    const onDown = (e: PointerEvent) => {
      if (!canvas.current || !(e.target instanceof Node) || !canvas.current.contains(e.target)) last.current = null;
    };
    const onKey = () => {
      last.current = null;
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, []);

  /** キャンバスの上で押した(onPointerDown でよぶ) */
  const down = (e: { currentTarget: Element }) => {
    canvas.current = e.currentTarget;
  };
  /** 画面の上の点 p でタップした。ダブルなら true */
  const tap = (p: Vec2, t = performance.now()) => {
    const now = { t, p };
    const dbl = isDoubleTap(last.current, now);
    last.current = dbl ? null : now;
    return dbl;
  };
  /** 記録を消す(ドラッグしたときなど、続けてタップしたことにしない) */
  const reset = () => {
    last.current = null;
  };
  return { down, tap, reset };
}
