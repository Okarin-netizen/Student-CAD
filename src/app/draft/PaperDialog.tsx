// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の 用紙と縮尺をえらぶ画面。2026-12-12 追加。
// 新しく作るときと、「用紙・縮尺」ボタンから出す。

import { useState } from "react";
import { SCALES, scaleLabel, type DraftScale, type PaperOrientation } from "../../draft/types";
import { useEscape } from "../useEscape";

interface Props {
  title: string;
  okText: string;
  initial: { orientation: PaperOrientation; scale: DraftScale; titleBlock: boolean };
  /** 新しく作るときだけ、作品の名前も入れる */
  askName?: boolean;
  /** 上に出す注意(いまの図面を閉じる、など) */
  warning?: string;
  onOk: (v: { name?: string; orientation: PaperOrientation; scale: DraftScale; titleBlock: boolean }) => void;
  onCancel: () => void;
}

/** 縮尺のとなりに出す、使いどころの説明 */
const SCALE_USE: Record<string, string> = {
  "2:1": "小さい部品を大きくかく",
  "1:1": "実物と同じ大きさ(名札・小物)",
  "1:2": "半分の大きさ(本立て・小さい箱)",
  "1:5": "大きい物(いす・たな)",
  "1:10": "とても大きい物(机・部屋)",
};

export function PaperDialog({ title, okText, initial, askName, warning, onOk, onCancel }: Props) {
  const [orientation, setOrientation] = useState(initial.orientation);
  const [scale, setScale] = useState(initial.scale);
  const [name, setName] = useState("図面");
  const [titleBlock, setTitleBlock] = useState(initial.titleBlock);
  useEscape(onCancel);
  const same = (a: DraftScale, b: DraftScale) => a.paper === b.paper && a.real === b.real;

  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog paper-dialog" role="dialog" aria-label={title} data-testid="draft-paper-dialog">
        <h3>{title}</h3>
        {warning && <p className="panel-warning">{warning}</p>}
        {askName && (
          <label className="field">
            <span>図面の名前</span>
            <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} data-testid="draft-name-input" />
          </label>
        )}
        <div className="field">
          <span>用紙(A4)の向き</span>
          <div className="segmented" role="radiogroup">
            {(["landscape", "portrait"] as const).map((o) => (
              <button key={o} type="button" role="radio" aria-checked={orientation === o} className={orientation === o ? "active" : ""} onClick={() => setOrientation(o)} data-testid={`draft-paper-${o}`}>
                {o === "landscape" ? "横" : "縦"}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>縮尺(用紙 : 実物)</span>
          <div className="scale-list" role="radiogroup">
            {SCALES.map((s) => {
              const label = scaleLabel(s);
              return (
                <button key={label} type="button" role="radio" aria-checked={same(s, scale)} className={same(s, scale) ? "active" : ""} onClick={() => setScale(s)} data-testid={`draft-scale-${s.paper}-${s.real}`}>
                  <strong>{label}</strong> <small>{SCALE_USE[label]}</small>
                </button>
              );
            })}
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={titleBlock} onChange={(e) => setTitleBlock(e.target.checked)} data-testid="draft-title-block" />
          表題欄をつける(図面の名前・尺度・学籍番号と氏名・日付)
        </label>
        <p className="muted">寸法は いつも実物の mm で入れます。縮尺を変えても、かいた形の大きさ(mm)は変わりません。</p>
        <div className="dialog-actions">
          <button type="button" onClick={onCancel} data-testid="draft-paper-cancel">
            やめる
          </button>
          <button type="button" className="primary" onClick={() => onOk({ name: askName ? name.trim() || "図面" : undefined, orientation, scale, titleBlock })} data-testid="draft-paper-ok">
            {okText}
          </button>
        </div>
      </div>
    </div>
  );
}
