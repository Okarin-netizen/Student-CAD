// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の「図をかえる」画面。2026-12-25 追加。
// かいた図(第三角法・等角図・キャビネット図)を読んで立体を組み立て、ほかの種類の図にかき直して用紙に足す。
// 読み方: src/draft/convert/readViews.ts、立体の組み立て: src/kernel/fromViews.ts(Worker の中)、
// 線にする: src/draft/convert/toDraft.ts、置き場所: src/draft/convert/place.ts

import { useState } from "react";
import { guessKind, KIND_LABEL, readDrawing, type DrawingKind } from "../../draft/convert/readViews";
import { sameAsSource, viewsToShapes } from "../../draft/convert/toDraft";
import { placeResult } from "../../draft/convert/place";
import { moveShapes } from "../../draft/modify";
import { scaleFactor, type DraftDoc, type DraftShape, type Vec2 } from "../../draft/types";
import { useEscape } from "../useEscape";
import { commitDraft } from "./draftStore";
import { convertViews } from "./convertClient";

interface Props {
  doc: DraftDoc;
  /** 読む線(えらんだ線。えらんでいなければ図面ぜんぶ) */
  shapes: DraftShape[];
  onClose: () => void;
}

const KINDS: DrawingKind[] = ["thirdAngle", "isometric", "cabinet"];

/** 図の種類ごとの、かき方の注意(読めるように かくには) */
const HOW_TO_READ: Record<DrawingKind, string> = {
  thirdAngle: "正面図の真上に平面図、真右に右側面図をならべた図を読みます(右側面図は なくても読めます)。中の円は、ほかの図にかくれ線があれば 通りぬける穴にします。",
  isometric: "斜眼紙のマス目の向き(右上・たて・左上)の線を読みます。左の面を正面として読みます。見えない所は、ふつうの形(へこみのない形)とみなします。",
  cabinet: "横・たて・右上 45°(奥行きは半分の長さ)の線を読みます。見えない所は、ふつうの形(へこみのない形)とみなします。",
};

type Phase = { step: "choose" } | { step: "busy" } | { step: "done"; notes: string[]; differs: boolean; replaced: boolean; made: string };

export function ConvertDialog({ doc, shapes, onClose }: Props) {
  const [from, setFrom] = useState<DrawingKind>(() => guessKind(shapes) ?? "thirdAngle");
  const others = KINDS.filter((k) => k !== from);
  /** かえる先: 1つ(others の番号)か、両方 */
  const [to, setTo] = useState<0 | 1 | "both">(0);
  const [replace, setReplace] = useState(false);
  /** 等角図・キャビネット図にも かくれ線をかくか(2026-12-26。学校の図では ふつう かかないので、はじめは かかない) */
  const [withHidden, setWithHidden] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ step: "choose" });
  useEscape(() => phase.step !== "busy" && onClose());

  const targets = to === "both" ? others : [others[to]];

  const run = async () => {
    setError(null);
    const read = readDrawing(shapes, from);
    if (!read.ok) return setError(read.reason);
    setPhase({ step: "busy" });
    let views;
    try {
      // くらべるために、もとの図の種類も いっしょに かいてもらう。
      // もとの等角図・キャビネット図に かくれ線があれば、くらべる図にも かくれ線を入れる
      const sourceHidden = shapes.some((s) => s.kind === "hidden");
      views = await convertViews(read.views, [...targets.map((kind) => ({ kind, hidden: withHidden })), { kind: from, hidden: sourceHidden }]);
    } catch (err) {
      console.error(err);
      views = null;
    }
    if (!views) {
      setPhase({ step: "choose" });
      return setError("立体を組み立てられませんでした。図と図の はば・高さ・奥行きが そろっているか確かめてください");
    }
    // 図と図の間: 用紙の上で 15mm
    const gap = 15 / scaleFactor(doc.scale);
    // かき直した図を ならべる(両方のときは 横に)
    let all: DraftShape[] = [];
    let size: Vec2 = [0, 0];
    for (const k of targets) {
      const r = viewsToShapes(views[targets.indexOf(k)] ?? [], k, gap);
      const x = size[0] ? size[0] + gap : 0;
      all = [...all, ...moveShapes(r.shapes, [x, 0])];
      size = [x + r.size[0], Math.max(size[1], r.size[1])];
    }
    const placed = placeResult(doc, all, size, read.area, gap, replace);
    commitDraft(placed.doc);
    const differs = !sameAsSource(read.source, views[targets.length] ?? []);
    setPhase({ step: "done", notes: read.notes, differs, replaced: placed.replaced, made: targets.map((k) => KIND_LABEL[k]).join("と") });
  };

  if (phase.step === "done") {
    return (
      <div className="dialog-backdrop">
        <div className="dialog convert-dialog" role="dialog" aria-label="図をかえる" data-testid="draft-convert-dialog">
          <h3>{phase.made}を かきました</h3>
          <p data-testid="draft-convert-result">
            {phase.replaced ? "もとの図を消して、その場所に置きました(「もどす」で もとにもどせます)。" : "もとの図の となりに置きました。"}
          </p>
          {phase.differs && (
            <p className="panel-warning" data-testid="draft-convert-differs">
              もとの図と ちがう所があります。図だけでは立体が1つに決まらないので、いちばん ふつうの形で かきました。かいた図が思った形になっているか、確かめてください。
            </p>
          )}
          {phase.notes.length > 0 && (
            <ul className="convert-notes" data-testid="draft-convert-notes">
              {phase.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
          <div className="dialog-actions">
            <button type="button" className="primary" onClick={onClose} data-testid="draft-convert-close">
              とじる
            </button>
          </div>
        </div>
      </div>
    );
  }

  const busy = phase.step === "busy";
  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="dialog convert-dialog" role="dialog" aria-label="図をかえる" data-testid="draft-convert-dialog">
        <h3>図をかえる</h3>
        <div className="field">
          <span>いまの図</span>
          <div className="segmented" role="radiogroup" aria-label="いまの図">
            {KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={from === k}
                className={from === k ? "active" : ""}
                onClick={() => {
                  setFrom(k);
                  setError(null);
                }}
                data-testid={`draft-convert-from-${k}`}
              >
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
          <small className="muted">{HOW_TO_READ[from]}</small>
        </div>
        <div className="field">
          <span>かえる先</span>
          <div className="segmented" role="radiogroup" aria-label="かえる先">
            {([0, 1, "both"] as const).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={to === t} className={to === t ? "active" : ""} onClick={() => setTo(t)} data-testid={`draft-convert-to-${t === "both" ? "both" : others[t]}`}>
                {t === "both" ? "両方" : KIND_LABEL[others[t]]}
              </button>
            ))}
          </div>
        </div>
        <div className="field">
          <span>置き方</span>
          <div className="segmented two" role="radiogroup" aria-label="置き方">
            <button type="button" role="radio" aria-checked={!replace} className={!replace ? "active" : ""} onClick={() => setReplace(false)} data-testid="draft-convert-beside">
              となりに足す
            </button>
            <button type="button" role="radio" aria-checked={replace} className={replace ? "active" : ""} onClick={() => setReplace(true)} data-testid="draft-convert-replace">
              もとの図とおきかえる
            </button>
          </div>
          <small className="muted">{replace ? "もとの図(まわりの寸法もふくむ)を消して、その場所にかきます" : "用紙のあいている所にかきます。入りきらないときは、もとの図とおきかえます"}</small>
        </div>
        {targets.some((k) => k !== "thirdAngle") && (
          <label className="check">
            <input type="checkbox" checked={withHidden} onChange={(e) => setWithHidden(e.target.checked)} data-testid="draft-convert-hidden" />
            等角図・キャビネット図にも かくれ線(破線)をかく
          </label>
        )}
        {shapes.length < doc.shapes.length && <p className="muted">えらんだ線だけを読みます。</p>}
        {error && (
          <p className="panel-warning" role="alert" data-testid="draft-convert-error">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" onClick={onClose} disabled={busy} data-testid="draft-convert-cancel">
            やめる
          </button>
          <button type="button" className="primary" onClick={() => void run()} disabled={busy} data-testid="draft-convert-ok">
            {busy ? "考え中…" : "かえる"}
          </button>
        </div>
        {busy && <p className="muted">はじめての時は、準備に少し時間がかかります。</p>}
      </div>
    </div>
  );
}
