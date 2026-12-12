// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 材料と見た目(2026-12-12 追加)。
// 作品ごとに「木」「アクリル」「PLA の色」などをえらぶと、3D の立体の色・すけぐあいが変わり、
// 図面の表題欄の「材料」にも入る。画面(three.js)を使わないので、単体テストで確かめられる。

import type { LookId } from "./types";

export interface Look {
  id: LookId;
  /** えらぶボタンに出す名前 */
  label: string;
  /** 図面の表題欄に入れる材料の名前(白い紙は材料ではないので空) */
  material: string;
  /** 立体の色(0xRRGGBB) */
  color: number;
  /** 立体のふちの線の色。黒い立体では墨の線が見えないので、明るくする */
  edge: number;
  /** 1 = すけない。アクリルだけ すける */
  opacity: number;
  /** 表面のつや(0 つるつる 〜 1 ざらざら) */
  roughness: number;
  /** 木目をかくか */
  grain: boolean;
  /** 1cm³ あたりの重さ(g)。3Dプリント前の点検で使う。白い紙は PLA とみなす */
  density: number;
}

const INK = 0x14201b;

/** えらべる見た目。いちばん上が、えらんでいないときの見た目(いままでの「紙と墨」) */
export const LOOKS: Look[] = [
  { id: "paper", label: "白い紙", material: "", color: 0xf4f1ea, edge: INK, opacity: 1, roughness: 0.55, grain: false, density: 1.24 },
  { id: "wood", label: "木(ヒノキ)", material: "ヒノキ", color: 0xf3d6a6, edge: 0x5b3a1a, opacity: 1, roughness: 0.8, grain: true, density: 0.41 },
  { id: "acrylic", label: "アクリル", material: "アクリル", color: 0xbfe3ef, edge: 0x2c6e86, opacity: 0.55, roughness: 0.1, grain: false, density: 1.19 },
  { id: "plaWhite", label: "PLA 白", material: "PLA(白)", color: 0xfafafa, edge: INK, opacity: 1, roughness: 0.45, grain: false, density: 1.24 },
  { id: "plaRed", label: "PLA 赤", material: "PLA(赤)", color: 0xe6463a, edge: 0x4a0f0a, opacity: 1, roughness: 0.45, grain: false, density: 1.24 },
  { id: "plaBlue", label: "PLA 青", material: "PLA(青)", color: 0x2f6fdf, edge: 0x0c2350, opacity: 1, roughness: 0.45, grain: false, density: 1.24 },
  { id: "plaYellow", label: "PLA 黄", material: "PLA(黄)", color: 0xf2c230, edge: 0x5a4300, opacity: 1, roughness: 0.45, grain: false, density: 1.24 },
  { id: "plaBlack", label: "PLA 黒", material: "PLA(黒)", color: 0x2b2b2b, edge: 0x9aa5a0, opacity: 1, roughness: 0.45, grain: false, density: 1.24 },
];

/** 見た目を名前から引く。知らない名前(新しい版で足した見た目を古い版で開いたなど)は「白い紙」にする */
export function lookOf(id: LookId | undefined): Look {
  return LOOKS.find((l) => l.id === id) ?? LOOKS[0];
}
