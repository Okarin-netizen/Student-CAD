// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の道具の一覧と、画面に出す案内の言葉。2026-12-12 追加。
// 道具は「かく」と「なおす」の2つの組に分け、上の帯で切りかえる(全部ならべると、タブレットでも1段に入らないため)。
// 道具を足すときや、案内の言葉を直すときは、このファイルを見ればよい。

import type { LineKind } from "../../draft/types";
import type { IconName } from "../Icon";

/** かく道具(2D-1) */
export type DrawTool = "select" | "line" | "rect" | "circle" | "arc" | "spline" | "polygon" | "text" | "erase";
/** なおす道具(2D-2)。Jw_cad の 複線・伸縮・コーナー・面取り・部分消し・中心線・分割 にあたる */
export type ModifyTool = "offset" | "trim" | "corner" | "round" | "cut" | "midline" | "divide";
/** しあげる道具(2D-3)。Jw_cad の 寸法・ハッチ・測定 にあたる */
export type FinishTool = "dimension" | "hatch" | "measure";
export type DraftTool = DrawTool | ModifyTool | FinishTool;

export interface ToolInfo<T extends DraftTool = DraftTool> {
  tool: T;
  label: string;
  icon: IconName;
  hint: string;
}

export const DRAW_TOOLS: ToolInfo<DrawTool>[] = [
  { tool: "select", label: "えらぶ", icon: "select", hint: "線や円をタップしてえらびます。えらんだら、下で線の種類を変える・うごかす・コピー・回す・対称にうつす・けすができます。何もない所をドラッグすると用紙が動きます" },
  { tool: "line", label: "線", icon: "line", hint: "点をタップしてつなげていきます。始めの点をタップするか「ここで終わる」で終わります" },
  { tool: "rect", label: "長方形", icon: "rect", hint: "角をタップしてから、反対の角をタップします" },
  { tool: "circle", label: "円", icon: "circle", hint: "中心をタップしてから、大きさを決める点をタップします" },
  { tool: "arc", label: "円弧", icon: "arc", hint: "中心 → 始まり → 終わりの順にタップします(左回りにかけます)" },
  { tool: "spline", label: "曲線", icon: "spline", hint: "通したい点を順にタップすると、なめらかな線でつなぎます。指でなぞってもかけます。始めの点をタップすると閉じた形、ダブルタップか「ここで終わる」で終わります" },
  { tool: "polygon", label: "多角形", icon: "polygon", hint: "中心をタップしてから、角の1つをタップします" },
  { tool: "text", label: "文字", icon: "text", hint: "文字を置きたいところ(文字の左下)をタップします" },
  { tool: "erase", label: "けす", icon: "erase", hint: "けしたい線・円・文字をタップします。まちがえたら「もどす」" },
];

export const MODIFY_TOOLS: ToolInfo<ModifyTool>[] = [
  { tool: "offset", label: "平行にうつす", icon: "offset", hint: "線や円をタップ → はなす長さを入れる → うつす側をタップ。板の厚みや、まわりの線をかくときに使います" },
  { tool: "trim", label: "のばす", icon: "trim", hint: "動かしたい線の はし の近くをタップ → とどかせたい線(または点)をタップ。長すぎる線は ちぢみます" },
  { tool: "corner", label: "角をつなぐ", icon: "corner", hint: "2本の線を、残したい側でタップします。交わる所で角になるように のびたり切れたりします" },
  { tool: "round", label: "角を丸める", icon: "fillet", hint: "2本の線を、残したい側でタップ → 丸める半径(落とす長さ)を入れます" },
  { tool: "cut", label: "とちゅうをけす", icon: "cut2", hint: "けしたい所をタップします。となりの交わる所までが けせます" },
  { tool: "midline", label: "まんなかの線", icon: "midline", hint: "2本の線をタップすると、その まんなかに線を引きます(中心線をかくときに)" },
  { tool: "divide", label: "等分", icon: "divide", hint: "線をタップ → いくつに分けるかを入れます。区切りの点に吸いつけるようになります" },
];

export const FINISH_TOOLS: ToolInfo<FinishTool>[] = [
  { tool: "dimension", label: "寸法", icon: "dimension", hint: "はかる2つの点(はし・中心など)をタップ → 寸法線を置く所をタップ。円や円弧の線をタップすると直径(半径)になります" },
  { tool: "hatch", label: "斜線でぬる", icon: "hatch", hint: "線でかこまれた所の中をタップすると、斜線でぬります(切った面・断面に)" },
  { tool: "measure", label: "はかる", icon: "measure", hint: "2つの点をタップすると、長さと角度が出ます。「面積」にすると、かこまれた所の面積が出ます" },
];

/** 道具の組 */
export type ToolGroup = "draw" | "modify" | "finish";
export const GROUPS: { group: ToolGroup; label: string; first: DraftTool; tip: string }[] = [
  { group: "draw", label: "かく", first: "line", tip: "線・長方形・円・文字などで かく道具" },
  { group: "modify", label: "なおす", first: "offset", tip: "平行にうつす・のばす・角をつなぐ など、かいた線を なおす道具" },
  { group: "finish", label: "しあげる", first: "dimension", tip: "寸法・斜線・はかる など、図面をしあげる道具" },
];

export const isModifyTool = (t: DraftTool): t is ModifyTool => MODIFY_TOOLS.some((x) => x.tool === t);
export const isFinishTool = (t: DraftTool): t is FinishTool => FINISH_TOOLS.some((x) => x.tool === t);
export const groupOf = (t: DraftTool): ToolGroup => (isModifyTool(t) ? "modify" : isFinishTool(t) ? "finish" : "draw");
export const toolsOf = (g: ToolGroup): ToolInfo[] => (g === "modify" ? MODIFY_TOOLS : g === "finish" ? FINISH_TOOLS : DRAW_TOOLS);
export const toolInfo = (t: DraftTool): ToolInfo => [...DRAW_TOOLS, ...MODIFY_TOOLS, ...FINISH_TOOLS].find((x) => x.tool === t)!;

/** かく道具で、1つ目の点を置いたあとの案内 */
export function drawStepHint(tool: DraftTool, placed: number): string | null {
  const slide = "(指を置いたまま動かすと、大きさを見ながら決められます)";
  if (tool === "line") return `次の点をタップ。最後の点はダブルタップで終わる${slide}`;
  if (tool === "rect") return `反対の角をタップ${slide}`;
  if (tool === "circle" || tool === "polygon") return `大きさを決める点をタップ${slide}`;
  if (tool === "spline") return placed === 1 ? "次に通る点をタップ" : "次の点をタップ。始めの点をタップで閉じる、ダブルタップで終わる";
  if (tool === "arc") return placed === 1 ? "円弧の始まりの点をタップ" : "円弧の終わりの点をタップ";
  return null;
}

/** 画面の線の太さ(px)と点線。印刷の太さの差が画面でも分かるようにする */
export const SCREEN_STYLE: Record<LineKind, { width: number; dash?: string }> = {
  thick: { width: 2.6 },
  thin: { width: 1.2 },
  hidden: { width: 1.8, dash: "8 5" },
  center: { width: 1.2, dash: "18 4 3 4" },
};
