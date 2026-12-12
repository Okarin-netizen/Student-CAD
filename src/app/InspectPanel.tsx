// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 確かめる道具のパネル(2026-12-12 追加)。
// - はかる: タップした所の長さ・角度・面積・直径(言葉は 2D製図の「はかる」とそろえる)
// - 断面: 立体を切って中を見る(くりぬいた かべのあつさ・穴の深さ)
// - 3Dプリント前の点検: 台に入るか・材料の重さ・時間・ねだん・宙に浮いた所・うすすぎる所
// 数の計算は kernel/meshCheck.ts、3D の絵は viewerInspect.ts。

import { useMemo, useState } from "react";
import { fmt, type Measure } from "../doc/assignment";
import type { BodyMesh } from "../kernel/rebuild";
import { faceArea, planeRelation, pointDistance, printCheck, PRINTERS, PRINT_SETTINGS, roundFace, type Printer } from "../kernel/meshCheck";
import type { MeasureHit, Section } from "./viewerInspect";
import { durationText } from "../export/submission";

/** 数を「1,234.5」のように */
function num(v: number): string {
  return Number(fmt(v)).toLocaleString("ja-JP");
}

// ---- はかる ----

/** 1つの面をタップしたときに出すこと */
export function faceText(mesh: BodyMesh, face: number): string {
  const f = mesh.faces[face];
  if (f?.planar) return `面の面積 ${num(faceArea(mesh, face))} mm²`;
  const r = roundFace(mesh, face);
  if (!r) return "曲がった面(長さは、かどや辺をタップしてはかります)";
  return r.full ? `丸い面の直径 Φ${num(r.radius * 2)} mm` : `丸い面の半径 R${num(r.radius)} mm`;
}

/** はかった結果の行(2点なら長さ、そのうえ2つの平らな面なら面と面の長さ・角度) */
export function measureLines(mesh: BodyMesh, hits: MeasureHit[]): string[] {
  if (hits.length === 0) return [];
  if (hits.length === 1) return [faceText(mesh, hits[0].face)];
  const [a, b] = hits;
  const d = pointDistance(a.point, b.point);
  const lines = [`長さ ${num(d.length)} mm`, `(横 ${num(d.dx)} ・ 奥行き ${num(d.dy)} ・ 高さ ${num(d.dz)})`];
  const fa = mesh.faces[a.face];
  const fb = mesh.faces[b.face];
  if (a.face !== b.face && fa?.planar && fb?.planar && a.snap === "face" && b.snap === "face") {
    const rel = planeRelation(fa.origin, fa.normal, fb.origin, fb.normal);
    lines.push(rel.kind === "parallel" ? `面と面の長さ ${num(rel.distance)} mm` : `2つの面の角度 ${num(rel.degrees)}°`);
  }
  return lines;
}

const SNAP_WORDS: Record<MeasureHit["snap"], string> = { corner: "かど", edge: "辺の上", face: "面の上" };

export function MeasurePanel({ mesh, hits, onClear, onClose }: { mesh: BodyMesh; hits: MeasureHit[]; onClear: () => void; onClose: () => void }) {
  const lines = measureLines(mesh, hits);
  return (
    <div className="panel inspect-panel" role="dialog" aria-label="はかる" data-testid="measure-panel">
      <h3>はかる</h3>
      {hits.length === 0 && <p className="muted">はかりたい所をタップしてください。かど・辺・面に すいつきます。</p>}
      {hits.length > 0 && (
        <div className="inspect-result" data-testid="measure-result">
          {lines.map((l, i) => (
            <p key={i} className={i === 0 ? "big" : ""}>
              {l}
            </p>
          ))}
          <p className="muted">
            {hits.map((h, i) => `${i + 1}つ目: ${SNAP_WORDS[h.snap]}`).join(" ・ ")}
            {hits.length === 1 ? "。もう1か所タップすると、その間の長さを出します" : "。もう一度タップすると、はかり直します"}
          </p>
        </div>
      )}
      <div className="dialog-actions">
        <button type="button" onClick={onClear} disabled={hits.length === 0} data-testid="measure-clear">
          消す
        </button>
        <button type="button" className="primary" onClick={onClose} data-testid="inspect-close">
          おわる
        </button>
      </div>
    </div>
  );
}

// ---- 断面 ----

/** 立体の はんい(いちばん小さい・大きい x, y, z) */
export function meshBounds(mesh: BodyMesh): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.vertices.length; i++) {
    const k = i % 3;
    min[k] = Math.min(min[k], mesh.vertices[i]);
    max[k] = Math.max(max[k], mesh.vertices[i]);
  }
  return { min, max };
}

const AXES: { axis: Section["axis"]; label: string }[] = [
  { axis: 1, label: "前から切る" },
  { axis: 0, label: "横から切る" },
  { axis: 2, label: "上から切る" },
];

export function SectionPanel({ mesh, section, onChange, onClose }: { mesh: BodyMesh; section: Section; onChange: (s: Section) => void; onClose: () => void }) {
  const b = useMemo(() => meshBounds(mesh), [mesh]);
  const lo = b.min[section.axis];
  const hi = b.max[section.axis];
  const pick = (axis: Section["axis"]) => onChange({ axis, at: (b.min[axis] + b.max[axis]) / 2 });
  return (
    <div className="panel inspect-panel" role="dialog" aria-label="切って中を見る" data-testid="section-panel">
      <h3>切って中を見る</h3>
      <div className="segmented three" role="radiogroup" aria-label="切る向き">
        {AXES.map((a) => (
          <button key={a.axis} type="button" role="radio" aria-checked={section.axis === a.axis} className={section.axis === a.axis ? "active" : ""} onClick={() => pick(a.axis)} data-testid={`section-axis-${a.axis}`}>
            {a.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>切る位置 {num(section.at - lo)} mm(はしから)</span>
        <input
          type="range"
          min={lo}
          max={hi}
          step={Math.max((hi - lo) / 200, 0.05)}
          value={section.at}
          onChange={(e) => onChange({ ...section, at: Number(e.target.value) })}
          data-testid="section-slider"
        />
      </label>
      <p className="muted">オレンジの所が切り口です。立体をまわすと、中のようすが見えます。</p>
      <div className="dialog-actions">
        <button type="button" className="primary" onClick={onClose} data-testid="inspect-close">
          おわる
        </button>
      </div>
    </div>
  );
}

// ---- 3Dプリント前の点検 ----

const PRINTER_KEY = "student-cad:printer";

export function readPrinter(): Printer {
  try {
    return PRINTERS.find((p) => p.id === localStorage.getItem(PRINTER_KEY)) ?? PRINTERS[0];
  } catch {
    return PRINTERS[0];
  }
}

function savePrinter(id: string) {
  try {
    localStorage.setItem(PRINTER_KEY, id);
  } catch {
    // 覚えられなくても、その場では使える
  }
}

export function PrintPanel({ mesh, measure, onClose, onExport }: { mesh: BodyMesh; measure: Measure; onClose: () => void; onExport: () => void }) {
  const [printer, setPrinter] = useState(readPrinter);
  const c = useMemo(() => printCheck(mesh, measure.size, measure.volume, printer), [mesh, measure, printer]);
  const bed = printer.bed.join("×");
  const rows: { ok: boolean; text: string; testid: string }[] = [
    {
      ok: c.fits,
      text: c.fits ? `台(${bed} mm)に入ります` : c.fitsRotated ? `このままでは台(${bed} mm)に入りません。プリンターのソフトで向きを変えれば入ります` : `台(${bed} mm)より大きいので、入りません。小さくするか、分けて印刷しましょう`,
      testid: "print-fit",
    },
    {
      ok: c.overhangArea < 1,
      text: c.overhangArea < 1 ? "宙に浮いた所はありません" : `宙に浮いた所(赤い所)が ${num(c.overhangArea / 100)} cm² あります。サポートをつけるか、向きを変えましょう`,
      testid: "print-overhang",
    },
    {
      ok: c.thinnest >= PRINT_SETTINGS.thinnest,
      text: c.thinnest >= PRINT_SETTINGS.thinnest ? `いちばん うすい向きで ${num(c.thinnest)} mm あります` : `うすさが ${num(c.thinnest)} mm しかありません。${PRINT_SETTINGS.thinnest} mm より うすいと、印刷できないことがあります`,
      testid: "print-thin",
    },
  ];
  return (
    <div className="panel inspect-panel" role="dialog" aria-label="3Dプリントの前に点検" data-testid="print-panel">
      <h3>3Dプリントの前に点検</h3>
      <label className="field">
        <span>プリンター</span>
        <select
          value={printer.id}
          onChange={(e) => {
            savePrinter(e.target.value);
            setPrinter(PRINTERS.find((p) => p.id === e.target.value) ?? PRINTERS[0]);
          }}
          data-testid="print-printer"
        >
          {PRINTERS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <ul className="print-checks">
        {rows.map((r) => (
          <li key={r.testid} className={r.ok ? "ok" : "ng"} data-testid={r.testid}>
            <span aria-hidden>{r.ok ? "✓" : "!"}</span> {r.text}
          </li>
        ))}
      </ul>
      <dl className="print-estimate" data-testid="print-estimate">
        <dt>材料</dt>
        <dd>約 {num(c.grams)} g(約 {num(c.yen)} 円)</dd>
        <dt>時間</dt>
        <dd>約 {durationText(c.minutes * 60)}</dd>
      </dl>
      <p className="muted">PLA・中のつまりぐあい 15%・かべ 1.2mm で見つもった目安です。本当の時間はプリンターのソフトで確かめてください。</p>
      <div className="dialog-actions">
        <button type="button" onClick={onClose} data-testid="inspect-close">
          おわる
        </button>
        <button type="button" className="primary" onClick={onExport} data-testid="print-export">
          STL を書き出す
        </button>
      </div>
    </div>
  );
}
