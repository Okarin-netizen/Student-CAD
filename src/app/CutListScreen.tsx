// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 部品表と木取り図の画面(2026-12-12 追加)。「書き出す」→「部品表と木取り図」から開く。
// 板の部品(名前・長さ・はば・あつさ・数)を入れるか、立体から読みこむと、市販の板への ならべ方(木取り図)をかく。
// 印刷(PDF)・SVG で保存できる。計算は drawing/cutList.ts。

import { useMemo } from "react";
import { cutListSvg, defaultCutList, layoutCutList, partsFromBoards, type CutList, type CutPart } from "../drawing/cutList";
import type { BoardPiece } from "../kernel/rebuild";
import { authorLabel } from "./author";
import { downloadFile } from "./persist";
import { setCutList, toast, useStore } from "./store";
import { Icon } from "./Icon";
import { useEscape } from "./useEscape";
import { docFileName } from "../util/fileName";

interface Props {
  title: string;
  /** 立体の板の候補(なければ空) */
  boards: BoardPiece[];
  onClose: () => void;
}

/** よく売っている板(長さ×はば×あつさ) */
const STOCKS: { label: string; length: number; width: number; thickness: number }[] = [
  { label: "杉板 1820×210×15", length: 1820, width: 210, thickness: 15 },
  { label: "杉板 1820×180×12", length: 1820, width: 180, thickness: 12 },
  { label: "SPF材 1820×140×19(1×6)", length: 1820, width: 140, thickness: 19 },
  { label: "パイン集成材 910×300×18", length: 910, width: 300, thickness: 18 },
  { label: "シナ合板 910×455×9", length: 910, width: 455, thickness: 9 },
];

/** 数の入力欄(空や数でないときは変えない) */
function NumCell({ value, onChange, label, testid }: { value: number; onChange: (v: number) => void; label: string; testid?: string }) {
  return (
    <input
      type="number"
      inputMode="decimal"
      aria-label={label}
      value={value}
      min={0}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (e.target.value !== "" && Number.isFinite(v) && v >= 0) onChange(v);
      }}
      data-testid={testid}
    />
  );
}

export function CutListScreen({ title, boards, onClose }: Props) {
  useEscape(onClose);
  const saved = useStore((s) => s.meta.cutList);
  const author = useStore((s) => s.meta.author);
  const list: CutList = saved ?? defaultCutList();
  const layout = useMemo(() => layoutCutList(list), [list]);
  const svg = useMemo(() => cutListSvg(list, layout, title, author ? authorLabel(author) : ""), [list, layout, title, author]);

  const update = (p: Partial<CutList>) => setCutList({ ...list, ...p });
  const updatePart = (id: string, p: Partial<CutPart>) => update({ parts: list.parts.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  const nextId = () => `p${Math.max(0, ...list.parts.map((p) => Number(p.id.slice(1)) || 0)) + 1}`;
  const addPart = () => update({ parts: [...list.parts, { id: nextId(), name: `部品${list.parts.length + 1}`, length: 300, width: list.stock.width, thickness: list.stock.thickness, count: 1 }] });
  const fromModel = () => {
    const parts = partsFromBoards(boards);
    if (parts.length === 0) return toast("立体から板を見つけられませんでした。「くっつける」で作った板があるか確かめてください", "error");
    // 立体の板のあつさが1つにそろっていれば、材料の板のあつさも それに合わせる
    const ts = [...new Set(parts.map((p) => p.thickness))];
    update({ parts, stock: ts.length === 1 ? { ...list.stock, thickness: ts[0] } : list.stock });
    toast(`立体から ${parts.reduce((n, p) => n + p.count, 0)} まいの板を読みこみました`);
  };
  const stockId = STOCKS.findIndex((s) => s.length === list.stock.length && s.width === list.stock.width && s.thickness === list.stock.thickness);

  const print = () => {
    const old = document.title;
    document.title = `${title}_木取り図`;
    const restore = () => {
      document.title = old;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.print();
  };

  return (
    <div className="cutlist-screen" role="dialog" aria-label="部品表と木取り図" data-testid="cutlist-screen">
      <header className="summary-head">
        <h2>
          <Icon name="layers" /> 部品表と木取り図
        </h2>
        <div className="summary-actions">
          <button type="button" onClick={print} disabled={list.parts.length === 0} data-testid="cutlist-print">
            <Icon name="drawing" /> 印刷・PDF
          </button>
          <button type="button" onClick={() => downloadFile(svg, docFileName(`${title}_木取り図`, "svg"), "image/svg+xml")} disabled={list.parts.length === 0} data-testid="cutlist-svg">
            <Icon name="save" /> SVG で保存
          </button>
          <button type="button" className="primary" onClick={onClose} data-testid="cutlist-close">
            とじる
          </button>
        </div>
      </header>

      <div className="cutlist-body">
        <section className="cutlist-form" aria-label="材料と部品">
          <h3>材料の板</h3>
          <label className="field">
            <span>よく使う板</span>
            <select
              value={stockId}
              onChange={(e) => {
                const s = STOCKS[Number(e.target.value)];
                if (s) update({ stock: { length: s.length, width: s.width, thickness: s.thickness } });
              }}
              data-testid="cutlist-stock"
            >
              {stockId < 0 && <option value={-1}>自分で入れた大きさ</option>}
              {STOCKS.map((s, i) => (
                <option key={s.label} value={i}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <div className="cutlist-stock">
            <label>
              長さ <NumCell label="板の長さ" value={list.stock.length} onChange={(length) => update({ stock: { ...list.stock, length } })} />
            </label>
            <label>
              はば <NumCell label="板のはば" value={list.stock.width} onChange={(width) => update({ stock: { ...list.stock, width } })} />
            </label>
            <label>
              あつさ <NumCell label="板のあつさ" value={list.stock.thickness} onChange={(thickness) => update({ stock: { ...list.stock, thickness } })} testid="cutlist-stock-thickness" />
            </label>
            <label>
              ひき しろ <NumCell label="のこぎりの ひき しろ" value={list.kerf} onChange={(kerf) => update({ kerf })} />
            </label>
          </div>

          <h3>部品</h3>
          <button type="button" className="wide" onClick={fromModel} disabled={boards.length === 0} data-testid="cutlist-from-model">
            <Icon name="cube" /> 立体から読みこむ
          </button>
          {boards.length === 0 && <p className="muted">立体の板は「立体にする」の「くっつける」で作った形から読みこみます。</p>}
          <table className="cutlist-table">
            <thead>
              <tr>
                <th>名前</th>
                <th>長さ</th>
                <th>はば</th>
                <th>あつさ</th>
                <th>数</th>
                <th aria-label="消す" />
              </tr>
            </thead>
            <tbody>
              {list.parts.map((p) => (
                <tr key={p.id} data-testid="cutlist-part">
                  <td>
                    <input aria-label="部品の名前" value={p.name} onChange={(e) => updatePart(p.id, { name: e.target.value })} />
                  </td>
                  <td>
                    <NumCell label="部品の長さ" value={p.length} onChange={(length) => updatePart(p.id, { length })} />
                  </td>
                  <td>
                    <NumCell label="部品のはば" value={p.width} onChange={(width) => updatePart(p.id, { width })} />
                  </td>
                  <td>
                    <NumCell label="部品のあつさ" value={p.thickness} onChange={(thickness) => updatePart(p.id, { thickness })} />
                  </td>
                  <td>
                    <NumCell label="部品の数" value={p.count} onChange={(count) => updatePart(p.id, { count: Math.round(count) })} />
                  </td>
                  <td>
                    <button type="button" className="danger" aria-label={`${p.name}を消す`} onClick={() => update({ parts: list.parts.filter((x) => x.id !== p.id) })}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" className="wide" onClick={addPart} data-testid="cutlist-add">
            <Icon name="plus" /> 部品を足す
          </button>
          <p className="muted" data-testid="cutlist-summary">
            {list.parts.length === 0
              ? "部品を入れると、右に木取り図ができます。"
              : `板 ${layout.boards.length} まい ・ 使うわりあい ${Math.round(layout.yieldRate * 100)}%${layout.misfit.length ? ` ・ 入らない部品 ${layout.misfit.length}` : ""}`}
          </p>
        </section>

        <section className="cutlist-preview" aria-label="木取り図">
          <div className="sheet-print" data-testid="cutlist-sheet" dangerouslySetInnerHTML={{ __html: svg }} />
        </section>
      </div>
    </div>
  );
}
