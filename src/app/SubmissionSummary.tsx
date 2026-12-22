// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 先生用の「提出をまとめる」画面。2026-12-12 追加。
// 生徒の提出 ZIP を いくつも(または Classroom・ドライブでまとめてダウンロードした ZIP を)えらぶと、
// 学籍番号・氏名・条件・大きさ・体積・作業時間・メモ・見た目の絵を1人1行の表にする。CSV でも保存できる。
// 読んだファイルは端末の中だけで使い、どこにも送らない。計算は export/summary.ts。

import { useRef, useState } from "react";
import { fmt } from "../doc/assignment";
import { checksText, sizeText, summarize, summaryCsv, type SummaryResult, type SummaryRow } from "../export/summary";
import { durationText } from "../export/submission";
import { downloadFile } from "./persist";
import { Icon } from "./Icon";
import { useEscape } from "./useEscape";

interface Props {
  onClose: () => void;
}

export function SubmissionSummary({ onClose }: Props) {
  const [result, setResult] = useState<SummaryResult | null>(null);
  const [reading, setReading] = useState(false);
  /** 大きく見ている絵の行 */
  const [zoom, setZoom] = useState<SummaryRow | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useEscape(() => (zoom ? setZoom(null) : onClose()));

  const read = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setReading(true);
    try {
      const files = await Promise.all([...list].map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
      setResult(await summarize(files));
    } finally {
      setReading(false);
    }
  };

  const saveCsv = () => {
    if (!result) return;
    const day = new Date().toLocaleDateString("ja-JP").replace(/\//g, "-");
    downloadFile(summaryCsv(result.rows), `提出のまとめ_${day}.csv`, "text/csv");
  };

  const rows = result?.rows ?? [];
  return (
    <div className="summary-screen" role="dialog" aria-label="提出をまとめる(先生用)" data-testid="summary-screen">
      <header className="summary-head">
        <h2>
          <Icon name="assignment" /> 提出をまとめる(先生用)
        </h2>
        <div className="summary-actions">
          <button type="button" className={result ? "" : "primary"} onClick={() => fileRef.current?.click()} disabled={reading} data-testid="summary-pick">
            <Icon name="open" /> {reading ? "読んでいます…" : "提出 ZIP をえらぶ"}
          </button>
          <button type="button" onClick={saveCsv} disabled={rows.length === 0} data-testid="summary-csv">
            <Icon name="save" /> CSV で保存
          </button>
          <button type="button" onClick={onClose} data-testid="summary-close">
            とじる
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          multiple
          accept=".zip,.json,application/zip,application/json"
          hidden
          data-testid="summary-file"
          onChange={(e) => {
            void read(e.target.files);
            e.target.value = "";
          }}
        />
      </header>

      {!result && (
        <div className="summary-empty">
          <p>生徒の提出 ZIP(学籍番号_氏名_作品名.zip)を、いくつでもまとめてえらべます。</p>
          <p>Classroom やドライブで「すべてダウンロード」した ZIP も、そのまま えらべます。</p>
          <p className="muted">読んだファイルは この端末の中だけで使い、どこにも送りません。</p>
        </div>
      )}

      {result && (
        <div className="summary-body">
          <p className="summary-count" data-testid="summary-count">
            {rows.length} 人の提出
            {result.skipped.length > 0 && <span className="muted"> ・ 読めなかったファイル {result.skipped.length} こ({result.skipped.slice(0, 3).join("、")}{result.skipped.length > 3 ? " など" : ""})</span>}
          </p>
          <div className="summary-table-wrap">
            <table className="summary-table" data-testid="summary-table">
              <thead>
                <tr>
                  <th>学籍番号</th>
                  <th>氏名</th>
                  <th>見た目</th>
                  <th>作品名</th>
                  <th>条件</th>
                  <th>大きさ(mm)</th>
                  <th>体積</th>
                  <th>作業時間</th>
                  <th>提出</th>
                  <th>メモ</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.studentId}-${r.name}-${r.source}`} data-testid="summary-row">
                    <td>{r.studentId}</td>
                    <td className="nowrap">{r.name}</td>
                    <td>
                      {r.image ? (
                        <button type="button" className="summary-thumb" onClick={() => setZoom(r)} aria-label={`${r.name} の作品を大きく見る`}>
                          <img src={r.image} alt="" />
                        </button>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td>
                      {r.title}
                      {r.assignment && <small className="muted block">課題: {r.assignment}</small>}
                    </td>
                    <td className={r.checks && r.checks.every((c) => c.ok) ? "ok summary-checks" : "summary-checks"}>
                      <span className="nowrap">{checksText(r) || <span className="muted">—</span>}</span>
                      {/* できていない条件を、マウスをのせなくても見えるように出す(タブレットでは見られなかった。2026-12-22) */}
                      {(r.checks ?? [])
                        .filter((c) => !c.ok)
                        .map((c) => (
                          <small key={c.label} className="muted block" data-testid="summary-not-yet">
                            まだ: {c.label}
                          </small>
                        ))}
                    </td>
                    <td className="nowrap">{sizeText(r.measure) || <span className="muted">—</span>}</td>
                    <td className="nowrap">{r.measure ? `${fmt(r.measure.volume / 1000)} cm³` : <span className="muted">—</span>}</td>
                    <td className="nowrap">{r.activeSeconds === null ? "—" : durationText(r.activeSeconds)}</td>
                    <td className="nowrap">
                      {r.submittedAt ? new Date(r.submittedAt).toLocaleDateString("ja-JP") : "—"}
                      {r.count > 1 && <small className="muted block">{r.count} 回(新しいもの)</small>}
                    </td>
                    <td className="summary-memo">
                      {r.material && <small className="muted block">材料: {r.material}</small>}
                      {r.use && <span className="block">使う: {r.use}</span>}
                      {r.ideas && <span className="block">工夫: {r.ideas}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {zoom?.image && (
        <div className="dialog-backdrop" onPointerDown={() => setZoom(null)}>
          <div className="dialog summary-zoom" role="dialog" aria-label="作品の見た目">
            <h3>
              {zoom.studentId} {zoom.name} 「{zoom.title}」
            </h3>
            <img src={zoom.image} alt={`${zoom.name} の作品`} />
            <div className="dialog-actions">
              <button type="button" onClick={() => setZoom(null)}>
                とじる
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
