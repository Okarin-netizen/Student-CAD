// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 日本語の字の形で出すための書体の並び。2026-12-26 追加。
// 漢字は日本と中国で同じ文字コードでも形が少しちがう(「角」のたて線、「直」など)。
// 前は書体の並びに system-ui を入れていたので、日本語の書体が見つからない端末では
// system-ui に入っている中国語の書体(例: WenQuanYi)が選ばれ、漢字が中国語の形になっていた。
// system-ui を外し、最後は sans-serif にする(sans-serif は lang="ja" を見て日本語の書体をさがす)。
// SVG の属性の中にも入れられるように、名前は ' でかこむ。

/** 画面・図面・印刷で使う書体の並び(読みまちがえにくい UD 書体を先に) */
export const JA_FONT_FAMILY = [
  "'BIZ UDPGothic'", // Windows
  "'BIZ UDPゴシック'",
  "'Hiragino Sans'", // iPad・Mac
  "'Hiragino Kaku Gothic ProN'",
  "'Noto Sans JP'", // Chromebook・Android
  "'Noto Sans CJK JP'",
  "'Source Han Sans JP'",
  "'Yu Gothic UI'", // Windows(BIZ UDP がないとき)
  "'Yu Gothic'",
  "Meiryo",
  "'IPAexGothic'", // Linux
  "'IPAPGothic'",
  "sans-serif",
].join(", ");
