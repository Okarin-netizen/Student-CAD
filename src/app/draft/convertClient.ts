// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の「図をかえる」で使う、形の計算の Worker への窓口。2026-12-25 追加。
// 2D製図の画面は ふだん OpenCascade を使わないので、はじめて「図をかえる」ときに Worker を作る
// (読みこみに少し時間がかかる。2回目からは すぐ)。

import * as Comlink from "comlink";
import type { CadWorkerApi } from "../../worker/cad.worker";
import type { DrawingKind, ViewSet } from "../../draft/convert/readViews";
import type { ViewLines } from "../../draft/convert/toDraft";

let api: Comlink.Remote<CadWorkerApi> | null = null;

function worker(): Comlink.Remote<CadWorkerApi> {
  api ??= Comlink.wrap<CadWorkerApi>(new Worker(new URL("../../worker/cad.worker.ts", import.meta.url), { type: "module" }));
  return api;
}

/** 立体を組み立てて、たのんだ種類の図の線を返す(たのんだ順)。hidden なら等角図・キャビネット図にも かくれ線をかく。組み立てられなければ null */
export async function convertViews(views: ViewSet, requests: { kind: DrawingKind; hidden: boolean }[]): Promise<ViewLines[][] | null> {
  return (await worker().convertViews(views, requests)) as ViewLines[][] | null;
}
