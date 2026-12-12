// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

import { useState } from "react";
import { moveSummary, primitiveSummary } from "../doc/primitive";
import type { CadDocument, Feature, Id, PrimitiveFeature } from "../doc/types";
import type { FeatureStatus } from "../kernel/rebuild";
import { BASE_PLANE_LABELS } from "../doc/planes";
import { dependents } from "../doc/links";
import { ConfirmDialog } from "./ConfirmDialog";
import { featureLabel, term, withFeatureLabels } from "./terms";
import { Icon, type IconName } from "./Icon";

interface Props {
  doc: CadDocument;
  statuses: FeatureStatus[];
  selected: Id | null;
  pro: boolean;
  disabled: boolean;
  onSelect: (id: Id | null) => void;
  onEdit: (id: Id) => void;
  onDelete: (id: Id) => void;
  /** 作り方の再生中なら、いま見せている作業の番号(1 から)。再生中でなければ null */
  replayStep: number | null;
  onReplay: () => void;
}

/** 作業のれきし(フィーチャーツリー)。上から順に実行される */
export function FeatureTree({ doc, statuses, selected, pro, disabled, onSelect, onEdit, onDelete, replayStep, onReplay }: Props) {
  const [confirm, setConfirm] = useState<Feature | null>(null);
  const status = new Map(statuses.map((s) => [s.id, s]));
  // 名前はボタンと同じ言葉で見せる(「押し出し1」→「立体1」)
  const label = (f: Feature) => featureLabel(f.name, pro);
  const nameOf = (id: Id) => {
    const f = doc.features.find((x) => x.id === id);
    return f ? label(f) : "?";
  };
  const names = doc.features.map((f) => f.name);
  const say = (text: string) => withFeatureLabels(text, names, pro);

  return (
    <aside className="tree" aria-label={term("history", pro)}>
      <div className="tree-head">
        <h2>{term("history", pro)}</h2>
        {doc.features.length > 1 && replayStep === null && (
          <button type="button" className="tree-replay" onClick={onReplay} disabled={disabled} data-testid="start-replay">
            <Icon name="replay" /> 作り方を再生
          </button>
        )}
      </div>
      {doc.features.length === 0 && <p className="tree-empty">まだ何もありません。下の「{term("newSketch", pro)}」から始めましょう。</p>}
      <ol data-testid="feature-tree">
        {doc.features.map((f, i) => {
          const st = status.get(f.id);
          const error = st && !st.ok ? st.error : undefined;
          const bad = error !== undefined;
          const summary = featureSummary(f, nameOf);
          return (
            <li
              key={f.id}
              className={[
                selected === f.id ? "selected" : "",
                bad ? "bad" : "",
                replayStep !== null && i + 1 === replayStep ? "replay-current" : "",
                replayStep !== null && i + 1 > replayStep ? "replay-future" : "",
              ].join(" ")}
            >
              <button type="button" className="tree-item" disabled={disabled} onClick={() => onSelect(selected === f.id ? null : f.id)} onDoubleClick={() => onEdit(f.id)}>
                <span className="tree-num">{i + 1}</span>
                <span className="tree-icon" aria-hidden>
                  <Icon name={icon(f)} />
                </span>
                <span className="tree-name">
                  {label(f)}
                  {summary && <small> {summary}</small>}
                </span>
                {bad && (
                  <span className="tree-error" role="img" aria-label="エラー">
                    <Icon name="alert" />
                  </span>
                )}
              </button>
              {bad && <p className="tree-error-text">{say(error)}</p>}
              {st?.ok && st.warning && <p className="tree-warning-text">{say(st.warning)}</p>}
              {selected === f.id && !disabled && (
                <div className="tree-actions">
                  <button type="button" onClick={() => onEdit(f.id)} data-testid="tree-edit">
                    なおす
                  </button>
                  <button type="button" className="danger" onClick={() => setConfirm(f)} data-testid="tree-delete">
                    けす
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {confirm && (
        <ConfirmDialog
          label="けす確認"
          title={`「${label(confirm)}」をけしますか?`}
          cancelText="やめる"
          okText="けす"
          okTestId="confirm-delete"
          onCancel={() => setConfirm(null)}
          onOk={() => {
            onDelete(confirm.id);
            setConfirm(null);
          }}
        >
          {dependents(doc, confirm.id).length > 0 && (
            <p>
              これを使っている {dependents(doc, confirm.id).map((f) => `「${label(f)}」`).join("")} も一緒に消えます。
            </p>
          )}
          <p className="muted">まちがえたら「もどす」で元にもどせます。</p>
        </ConfirmDialog>
      )}
    </aside>
  );
}

/**
 * れきしの名前の横に小さく出す説明(「絵1 ・ 10mm」など)。
 * 新しい作業の種類を足したときは、ここにも1行足す(足さなければ説明なしで出る)
 */
function featureSummary(f: Feature, nameOf: (id: Id) => string): string {
  switch (f.type) {
    case "extrude":
      return `${nameOf(f.sketchId)} ・ ${f.distance}mm`;
    case "revolve":
      return `${nameOf(f.sketchId)} ・ ${f.angle}°`;
    case "fillet":
      return `${f.kind === "fillet" ? "R" : "C"}${f.radius} ・ 辺 ${f.edges.length} 本`;
    case "mirror":
      return `${f.source === "body" ? "立体ぜんぶ" : nameOf(f.source)} ・ ${BASE_PLANE_LABELS[f.plane]}`;
    case "sweep":
      return `${nameOf(f.profileId)} を ${nameOf(f.pathId)} にそって`;
    case "loft":
      return f.sketchIds.map(nameOf).join(" → ");
    case "shell":
      return `あつさ ${f.thickness}mm ・ 面 ${f.faces.length} こ`;
    case "primitive":
      return primitiveSummary(f);
    case "move":
      return moveSummary(f);
    case "pattern":
      return `${nameOf(f.source)} ・ ${f.kind === "linear" ? `${f.count}${f.count2 > 1 ? `×${f.count2}` : ""} こ` : `${f.count} こ / ${f.angle}°`}`;
    default:
      return "";
  }
}

/** 基本の立体のアイコン */
const PRIMITIVE_ICONS: Record<PrimitiveFeature["shape"], IconName> = { box: "cube", cylinder: "cylinder", sphere: "sphere", cone: "cone" };

/** れきしの作業のアイコン */
function icon(f: Feature): IconName {
  switch (f.type) {
    case "sketch":
      return "sketch";
    case "fillet":
      return f.kind === "fillet" ? "fillet" : "chamfer";
    case "mirror":
      return "mirror";
    case "pattern":
      return f.kind === "linear" ? "pattern" : "patternCircle";
    case "shell":
      return "shell";
    case "sweep":
      return f.operation === "cut" ? "cut" : "sweep";
    case "loft":
      return f.operation === "cut" ? "cut" : "loft";
    case "primitive":
      return f.operation === "cut" ? "cut" : PRIMITIVE_ICONS[f.shape];
    case "move":
      return "move";
    default:
      if (f.operation === "cut") return "cut";
      return f.type === "revolve" ? "revolve" : "extrude";
  }
}
