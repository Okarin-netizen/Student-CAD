// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 先生用の「提出をまとめる」の計算。2026-12-12 追加。
// 生徒の提出 ZIP(学籍番号_氏名_作品名.zip)を いくつも読み、1人1行の一覧にする。
// Classroom・Google ドライブで「まとめてダウンロード」した ZIP(中に生徒の ZIP が入っている)もそのまま読める。
// すべて端末の中で計算し、どこにも送らない(R-NF-04)。画面(React)は app/SubmissionSummary.tsx。

import { fmt, type Measure } from "../doc/assignment";
import { lookOf } from "../doc/looks";
import type { CadDocument } from "../doc/types";
import { isDoc } from "../app/persist";
import type { SubmissionRecord } from "./submission";
import { durationText } from "./submission";
import { looksLikeZip, unzip } from "./unzip";

/** 一覧の1行(1つの提出) */
export interface SummaryRow {
  studentId: string;
  name: string;
  title: string;
  /** 課題の名前(課題なしなら空) */
  assignment: string;
  /** 条件の結果。2026-12-12 より前の提出には入っていないので null */
  checks: { label: string; ok: boolean }[] | null;
  measure: Measure | null;
  /** 作業していた時間(秒) */
  activeSeconds: number | null;
  /** 提出した時刻(ISO 8601) */
  submittedAt: string;
  material: string;
  use: string;
  ideas: string;
  features: number;
  /** 3D の絵(PNG の data URL)。なければ null */
  image: string | null;
  /** どのファイルから読んだか(同じ人が何回も出したときに見分ける) */
  source: string;
  /** 同じ学籍番号の提出が いくつあったか(この行は いちばん新しいもの) */
  count: number;
}

export interface SummaryResult {
  rows: SummaryRow[];
  /** 読めなかったファイルの名前 */
  skipped: string[];
}

/** 入れ子の ZIP を ほどく深さ(まとめた ZIP → 生徒の ZIP、まで。こわれた ZIP で止まらないよう決めておく) */
const MAX_DEPTH = 3;

/** 作品ファイル(.scad.json)と、同じ所にある絵(.png)から1行を作る */
export function rowFromDoc(doc: CadDocument & { submission?: SubmissionRecord }, image: string | null, source: string): SummaryRow {
  const sub = doc.submission;
  const author = doc.meta?.author;
  return {
    studentId: sub?.student.studentId ?? author?.studentId ?? "",
    name: sub?.student.name ?? author?.name ?? "",
    title: doc.name,
    assignment: doc.assignment?.title ?? "",
    checks: sub?.checks ?? null,
    measure: sub?.measure ?? null,
    activeSeconds: doc.meta?.activeSeconds ?? null,
    submittedAt: sub?.submittedAt ?? doc.meta?.updatedAt ?? "",
    material: lookOf(doc.meta?.look).material,
    use: doc.meta?.memo?.use ?? "",
    ideas: doc.meta?.memo?.ideas ?? "",
    features: doc.features.length,
    image,
    source,
    count: 1,
  };
}

function pngDataUrl(data: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(bin)}`;
}

function parseDoc(data: Uint8Array): CadDocument | null {
  try {
    const v = JSON.parse(new TextDecoder().decode(data));
    return isDoc(v) ? (v as CadDocument) : null;
  } catch {
    return null;
  }
}

/** 1つのファイル(ZIP か作品ファイル)を読み、見つかった提出を rows に足す */
async function readOne(name: string, data: Uint8Array, depth: number, out: SummaryResult): Promise<void> {
  if (name.toLowerCase().endsWith(".json")) {
    const doc = parseDoc(data);
    if (doc) out.rows.push(rowFromDoc(doc, null, name));
    else out.skipped.push(name);
    return;
  }
  if (!looksLikeZip(data) || depth > MAX_DEPTH) {
    out.skipped.push(name);
    return;
  }
  let files;
  try {
    files = await unzip(data);
  } catch {
    out.skipped.push(name);
    return;
  }
  // 生徒の提出 ZIP: 作品ファイルが1つ入っている。絵は同じフォルダの .png
  const docs = files.filter((f) => f.name.endsWith(".scad.json"));
  for (const f of docs) {
    const doc = parseDoc(f.data);
    if (!doc) {
      out.skipped.push(`${name} / ${f.name}`);
      continue;
    }
    const folder = f.name.slice(0, f.name.lastIndexOf("/") + 1);
    const png = files.find((p) => p.name.startsWith(folder) && !p.name.slice(folder.length).includes("/") && p.name.endsWith(".png"));
    out.rows.push(rowFromDoc(doc, png ? pngDataUrl(png.data) : null, name));
  }
  // まとめた ZIP: 中の ZIP を読む
  for (const f of files) if (f.name.toLowerCase().endsWith(".zip")) await readOne(f.name.split("/").pop()!, f.data, depth + 1, out);
}

/**
 * えらばれたファイルを読んで一覧にする。
 * 同じ学籍番号(学籍番号がなければ氏名)の提出が いくつもあるときは、いちばん新しいものを残し、回数を count に入れる。
 * 学籍番号の順にならべる。
 */
export async function summarize(files: { name: string; data: Uint8Array }[]): Promise<SummaryResult> {
  const out: SummaryResult = { rows: [], skipped: [] };
  for (const f of files) await readOne(f.name, f.data, 0, out);
  const latest = new Map<string, SummaryRow>();
  for (const r of out.rows) {
    const key = r.studentId || r.name || r.source;
    const prev = latest.get(key);
    if (!prev) latest.set(key, r);
    else {
      const newer = r.submittedAt > prev.submittedAt ? r : prev;
      latest.set(key, { ...newer, count: prev.count + 1 });
    }
  }
  const rows = [...latest.values()].sort((a, b) => a.studentId.localeCompare(b.studentId, "ja", { numeric: true }) || a.name.localeCompare(b.name, "ja"));
  return { rows, skipped: out.skipped };
}

/** 条件の結果を「3 / 4」のように。記録がなければ空 */
export function checksText(r: SummaryRow): string {
  if (!r.checks || r.checks.length === 0) return "";
  return `${r.checks.filter((c) => c.ok).length} / ${r.checks.length}`;
}

export function sizeText(m: Measure | null): string {
  return m ? `${fmt(m.size[0])}×${fmt(m.size[1])}×${fmt(m.size[2])}` : "";
}

/** 表計算ソフトの1つのます。「,」「"」改行をふくむときは "" でかこむ */
function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * CSV(Excel・Google スプレッドシートで開ける)。
 * Excel で文字化けしないよう、先頭に BOM をつける。改行は CRLF。
 */
export function summaryCsv(rows: SummaryRow[]): string {
  const head = ["学籍番号", "氏名", "作品名", "課題", "条件", "できていない条件", "大きさ(mm)", "体積(cm³)", "作業時間", "提出日時", "提出回数", "材料", "だれが・何に使う", "工夫した点", "作業の数"];
  const lines = rows.map((r) =>
    [
      r.studentId,
      r.name,
      r.title,
      r.assignment,
      checksText(r),
      (r.checks ?? []).filter((c) => !c.ok).map((c) => c.label).join("、"),
      sizeText(r.measure),
      r.measure ? fmt(r.measure.volume / 1000) : "",
      r.activeSeconds === null ? "" : durationText(r.activeSeconds),
      r.submittedAt ? new Date(r.submittedAt).toLocaleString("ja-JP") : "",
      r.count,
      r.material,
      r.use,
      r.ideas,
      r.features,
    ]
      .map(csvCell)
      .join(","),
  );
  return "﻿" + [head.join(","), ...lines].join("\r\n") + "\r\n";
}
