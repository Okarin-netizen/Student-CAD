// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// トップページ(2026-11-25 追加)。
// URL を開くと いきなり作業画面だったので、はじめての生徒が「何から押すか」迷わないよう、入口を1枚おく。
// - つづきから: この端末に保存してある作品を開く(いちばん多い使い方なので、いちばん大きく・みどりに)
// - 新しく作る: 白紙か、課題のひな形をえらぶ(前の「ファイル」→「新しく」と同じひな形)
// - ファイルをひらく: 作品ファイル・先生の課題ファイルを開く
// - 2Dの図面をかく: 用紙に自由に図面をかく 2D製図の画面(2026-12-12)
// - せつめい書(PDF)・このアプリについて
//
// 作業画面(App)は このページのうしろで先に準備を始めておく(計算部品の読みこみに数秒かかるため)。
// URL に ?cad をつけると、トップページをとばして作業画面から始まる(テストや、先生が直接開きたいとき)。

import type { Template } from "../doc/templates";
import { APP_COPYRIGHT, APP_LICENSE, APP_NAME, versionLabel } from "./appInfo";
import { Icon } from "./Icon";
import { TemplateButtons } from "./TemplateButtons";

/** トップページから始めるか(?cad がなければ トップページ) */
export function startsAtTop(): boolean {
  return !new URLSearchParams(location.search).has("cad");
}

/** 生徒用のかんたん説明書(public/manual/ にある PDF) */
export const MANUAL_URL = `${import.meta.env.BASE_URL}manual/student-cad-manual.pdf`;

/** この端末に保存してある作品のようす */
export type SavedWork =
  | { kind: "loading" }
  | { kind: "none" }
  | { kind: "some"; name: string; steps: number; assignment?: string };

interface Props {
  saved: SavedWork;
  onContinue: () => void;
  onNew: (t: Template) => void;
  onOpenFile: () => void;
  onAbout: () => void;
  /** 先生用: 提出をまとめる(2026-12-12) */
  onSummary: () => void;
  /** 先生用: 課題を作る(2026-12-22。前は作業画面の「ファイル」の中にしかなかった) */
  onAssignment: () => void;
  /** 2D製図の画面を開く(2026-12-12) */
  onDraft: () => void;
  /** この端末に保存してある 2D の図面の名前(なければ null) */
  savedDraft: string | null;
}

export function TopPage({ saved, onContinue, onNew, onOpenFile, onAbout, onSummary, onAssignment, onDraft, savedDraft }: Props) {
  // みどりのボタンは1画面に1つだけ: 作品があれば「つづきから」、なければ「白紙」
  const hasWork = saved.kind === "some";
  // 保存した作品を読みこんでいる間は、新しく作る・ひらくを押せなくする。
  // (押せると、あとから読みこんだ作品が、えらんだ ひな形の上に かぶさっていた。2026-11-25)
  const loading = saved.kind === "loading";
  return (
    <div className="top-page" data-testid="top-page">
      <header className="top-head">
        <div>
          <h1>
            <Icon name="cube" size={36} stroke={1.5} /> {APP_NAME}
          </h1>
          <p>立体を作る・図面をかく CAD</p>
        </div>
        {/* 先生用の入口は上に置く(2026-12-22)。下の帯にあると、Chromebook(1366×768)では画面の外にかくれて見つけにくかった */}
        <nav className="top-teacher" aria-label="先生用">
          <span className="top-teacher-label">先生用</span>
          <button type="button" className="top-link" onClick={onAssignment} data-testid="top-assignment">
            <Icon name="assignment" /> 課題を作る
          </button>
          <button type="button" className="top-link" onClick={onSummary} data-testid="top-summary">
            <Icon name="assignment" /> 提出をまとめる
          </button>
        </nav>
      </header>

      <div className="top-body">
        <section className="top-side" aria-label="作品を開く">
          <ContinueButton saved={saved} onContinue={onContinue} />
          <button type="button" className="top-big" onClick={onOpenFile} disabled={loading} data-testid="top-open">
            <Icon name="open" size={28} />
            <span className="top-big-text">
              <strong>ファイルをひらく</strong>
              <small>保存した作品や、先生の課題ファイル</small>
            </span>
          </button>
          {/* 2D製図(2026-12-12): 用紙に線・円・文字で図面をかく。3D の作品とは別に保存される */}
          <button type="button" className="top-big" onClick={onDraft} disabled={loading} data-testid="top-draft">
            <Icon name="draft" size={28} />
            <span className="top-big-text">
              <strong>2Dの図面をかく</strong>
              <small>{savedDraft ? `つづき:「${savedDraft}」` : "用紙に 線・円・文字で 図面をかく"}</small>
            </span>
          </button>
          <HowTo />
        </section>

        <section className="top-new" aria-labelledby="top-new-title">
          <h2 id="top-new-title">新しく作る</h2>
          {hasWork && <p className="top-note">新しく作ると、いまの作品「{saved.name}」は閉じます</p>}
          <TemplateButtons
            className="top-templates"
            testId="top-templates"
            buttonTestIdPrefix="top-template-"
            primaryId={saved.kind === "none" ? "blank" : undefined}
            disabled={loading}
            onPick={onNew}
          />
        </section>
      </div>

      <footer className="top-foot">
        <a className="top-link" href={MANUAL_URL} target="_blank" rel="noreferrer" data-testid="top-manual">
          <Icon name="drawing" /> せつめい書(PDF)
        </a>
        <button type="button" className="top-link" onClick={onAbout} data-testid="top-about">
          <Icon name="help" /> このアプリについて
        </button>
        <span className="top-credit">
          版 {versionLabel()} ・ {APP_COPYRIGHT} ・ {APP_LICENSE}
        </span>
      </footer>
    </div>
  );
}

/** 「つづきから」。保存した作品がなければ、かわりに始め方の案内を出す */
function ContinueButton({ saved, onContinue }: { saved: SavedWork; onContinue: () => void }) {
  if (saved.kind === "none") {
    return (
      <p className="top-empty" data-testid="top-empty">
        まだ作品がありません。「新しく作る」から始めましょう。
      </p>
    );
  }
  const loading = saved.kind === "loading";
  return (
    <button
      type="button"
      className={loading ? "top-big" : "top-big primary"}
      onClick={onContinue}
      disabled={loading}
      data-testid="top-continue"
    >
      <Icon name="play" size={28} />
      <span className="top-big-text">
        <strong>つづきから</strong>
        <small>
          {loading
            ? "保存した作品をさがしています…"
            : `「${saved.name}」 作業 ${saved.steps} こ${saved.assignment ? `・課題「${saved.assignment}」` : ""}`}
        </small>
      </span>
    </button>
  );
}

/** 作り方の3つの手順(作業画面の下の手順バーと同じ番号・アイコン)。はじめての生徒が流れをつかめるように */
function HowTo() {
  return (
    <div className="top-howto" aria-label="作り方">
      <h2>作り方</h2>
      <ol>
        <li>
          <span className="step-num">1</span>
          <Icon name="sketch" /> 絵をかく
        </li>
        <li>
          <span className="step-num">2</span>
          <Icon name="extrude" /> 立体にする
        </li>
        <li>
          <span className="step-num">3</span>
          <Icon name="export" /> 書き出す・図面・提出
        </li>
      </ol>
      <p>わからないボタンは、長押し(パソコンはマウスをのせる)で説明が出ます</p>
    </div>
  );
}
