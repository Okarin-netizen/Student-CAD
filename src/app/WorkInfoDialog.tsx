// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 「作品について」: 材料と見た目・作品メモ(だれが何に使うか・工夫した点)を入れる画面。2026-12-12 追加。
// 材料をえらぶと 3D の立体の色が変わり、図面の表題欄の「材料」にも入る。
// メモは提出カードにのせて、先生が「どんな問題を、どう解決したか」を読めるようにする。

import { useState } from "react";
import { LOOKS, lookOf } from "../doc/looks";
import type { LookId, WorkMemo } from "../doc/types";
import { cssColor } from "./viewerColors";
import { setLook, setMemo, useStore } from "./store";
import { saveDrawingMaterial } from "./persist";
import { useEscape } from "./useEscape";

interface Props {
  onClose: () => void;
}

export const EMPTY_MEMO: WorkMemo = { use: "", ideas: "" };

export function WorkInfoDialog({ onClose }: Props) {
  const meta = useStore((s) => s.meta);
  const [memo, setDraft] = useState<WorkMemo>(meta.memo ?? EMPTY_MEMO);
  const close = () => {
    setMemo({ use: memo.use.trim(), ideas: memo.ideas.trim() });
    onClose();
  };
  useEscape(close);

  const pick = (id: LookId) => {
    setLook(id);
    // 図面の表題欄の「材料」も同じにする(白い紙は材料ではないので変えない)
    const material = lookOf(id).material;
    if (material) saveDrawingMaterial(material);
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div className="dialog work-info-dialog" role="dialog" aria-label="作品について" data-testid="work-info">
        <h3>作品について</h3>
        <p className="field-label">材料と見た目</p>
        <div className="look-buttons" role="radiogroup" aria-label="材料と見た目">
          {LOOKS.map((l) => (
            <button
              key={l.id}
              type="button"
              role="radio"
              aria-checked={lookOf(meta.look).id === l.id}
              className={lookOf(meta.look).id === l.id ? "look selected" : "look"}
              onClick={() => pick(l.id)}
              data-testid={`look-${l.id}`}
            >
              <span className={l.grain ? "look-chip grain" : "look-chip"} style={{ background: cssColor(l.color), opacity: l.opacity < 1 ? 0.7 : 1 }} aria-hidden />
              {l.label}
            </button>
          ))}
        </div>
        <label className="field">
          だれが・何に使う?
          <textarea rows={2} value={memo.use} onChange={(e) => setDraft({ ...memo, use: e.target.value })} placeholder="例: 弟が、机の上でペンを立てる" data-testid="memo-use" />
        </label>
        <label className="field">
          工夫した点
          <textarea rows={3} value={memo.ideas} onChange={(e) => setDraft({ ...memo, ideas: e.target.value })} placeholder="例: たおれないように、底を広くした" data-testid="memo-ideas" />
        </label>
        <p className="muted">メモは提出カードにのります。材料は図面の表題欄にも入ります。</p>
        <div className="dialog-actions">
          <button type="button" className="primary" onClick={close} data-testid="work-info-close">
            とじる
          </button>
        </div>
      </div>
    </div>
  );
}
