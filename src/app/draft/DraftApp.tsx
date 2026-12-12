// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 2D製図の画面ぜんたい(上の帯・ファイル・自動保存)。2026-12-12 追加。
// トップページの「2Dの図面をかく」から開く。3D の作品とは別の作品として、この端末に自動で保存する。

import { useEffect, useRef, useState } from "react";
import { draftToDXF, draftToSVG } from "../../draft/exportDraft";
import { isDraftDoc, newDraft, scaleLabel, type DraftDoc, type LineKind } from "../../draft/types";
import { docFileName } from "../../util/fileName";
import { DropMenu, type MenuItem } from "../DropMenu";
import { Icon } from "../Icon";
import { ConfirmDialog } from "../ConfirmDialog";
import { downloadFile, loadDraft, saveDraft } from "../persist";
import { toast } from "../store";
import { DraftEditor, type DraftTool } from "./DraftEditor";
import { commitDraft, getDraft, redoDraft, replaceDraft, undoDraft, useDraft } from "./draftStore";
import { PaperDialog } from "./PaperDialog";

interface Props {
  /** トップページの「ファイルをひらく」で えらんだ図面(なければ、保存してある図面を開く) */
  initial?: DraftDoc | null;
  onTop: () => void;
}

/** 2D 図面の作品ファイルの拡張子 */
export const DRAFT_EXT = "draft.json";

export function DraftApp({ initial, onTop }: Props) {
  const doc = useDraft((s) => s.doc);
  const canUndo = useDraft((s) => s.past.length > 0);
  const canRedo = useDraft((s) => s.future.length > 0);
  const [tool, setTool] = useState<DraftTool>("line");
  const [lineKind, setLineKind] = useState<LineKind>("thick");
  const [loaded, setLoaded] = useState(false);
  const [savedDoc, setSavedDoc] = useState<DraftDoc | null>(null);
  const [dialog, setDialog] = useState<"new" | "paper" | null>(null);
  const [pendingOpen, setPendingOpen] = useState<DraftDoc | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // ---- 始めるとき: 開いたファイル・保存してある図面・白紙 ----
  useEffect(() => {
    let alive = true;
    (async () => {
      if (initial) replaceDraft(initial);
      else {
        const saved = await loadDraft();
        if (!alive) return;
        replaceDraft(saved ?? newDraft());
        if (!saved) setDialog("new");
      }
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
    // 開いたときに1回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- 自動保存(かくのをやめて 0.6 秒たったら) ----
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(async () => {
      if (await saveDraft(doc)) setSavedDoc(doc);
      else toast("この端末に保存できませんでした。「ファイル」→「ファイルに保存」で残してください", "error");
    }, 600);
    return () => clearTimeout(t);
  }, [doc, loaded]);

  // ---- キーボード: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.("input, select, textarea") || document.querySelector(".dialog-backdrop")) return;
      if (!(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undoDraft();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        redoDraft();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ---- ファイル ----
  const saveFile = () => downloadFile(JSON.stringify(doc, null, 1), docFileName(doc.name, DRAFT_EXT), "application/json");
  const exportSVG = () => {
    downloadFile(draftToSVG(doc), docFileName(doc.name, "svg"), "image/svg+xml");
    toast("SVG で保存しました");
  };
  const exportDXF = () => {
    downloadFile(draftToDXF(doc), docFileName(doc.name, "dxf"), "application/dxf");
    toast("DXF で保存しました。Jw_cad などで開けます(大きさは実物の mm)");
  };
  const print = () => {
    // 縦の用紙は、印刷する間だけ用紙の向きを縦にする(ふだんは図面の画面に合わせて横)
    const style = document.createElement("style");
    style.textContent = `@page { size: A4 ${doc.orientation}; margin: 0; }`;
    document.head.appendChild(style);
    const old = document.title;
    document.title = docFileName(doc.name, "").replace(/\.$/, "");
    const restore = () => {
      style.remove();
      document.title = old;
      window.removeEventListener("afterprint", restore);
    };
    window.addEventListener("afterprint", restore);
    window.print();
  };
  const openFile = async (file: File) => {
    let d: unknown;
    try {
      d = JSON.parse(await file.text());
    } catch {
      d = null;
    }
    if (!isDraftDoc(d)) return toast("この図面ファイルは開けませんでした(2D の図面ファイル .draft.json をえらんでください)", "error");
    if (doc.shapes.length > 0) setPendingOpen(d);
    else applyOpen(d);
  };
  const applyOpen = (d: DraftDoc) => {
    setPendingOpen(null);
    replaceDraft(d);
    toast(`「${d.name}」を開きました`);
  };

  const fileMenu: MenuItem[] = [
    { id: "draft-file-top", icon: "home", label: "トップページへ", run: onTop },
    { id: "draft-file-new", icon: "blank", label: "新しく作る", desc: "用紙と縮尺をえらんで、白紙から", run: () => setDialog("new") },
    { id: "draft-file-open", icon: "open", label: "ファイルをひらく", desc: "保存した図面(.draft.json)", run: () => fileRef.current?.click() },
    { id: "draft-file-save", icon: "save", label: "ファイルに保存", desc: "あとで続きをかける", run: saveFile },
    { id: "draft-print", icon: "print", label: "印刷 / PDF", desc: `A4 ${doc.orientation === "landscape" ? "横" : "縦"}・${scaleLabel(doc.scale)}`, run: print },
    { id: "draft-svg", icon: "drawing", label: "SVG で保存", desc: "きれいな絵のファイル", run: exportSVG },
    { id: "draft-dxf", icon: "export", label: "DXF で保存", desc: "Jw_cad・レーザー加工機などで開く", run: exportDXF },
  ];

  const saveState = !loaded ? "busy" : savedDoc === doc ? "saved" : "saving";

  return (
    <div className="draft-app app" data-testid="draft-app">
      <header className="topbar">
        <button type="button" className="go-top" onClick={onTop} aria-label="トップページへ" data-testid="draft-go-top">
          <Icon name="home" /> <span className="btn-label">トップ</span>
        </button>
        <span className="draft-badge" aria-hidden>
          <Icon name="draft" /> 2D
        </span>
        <input
          key={doc.name}
          className="doc-name"
          aria-label="図面の名前"
          defaultValue={doc.name}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v && v !== doc.name) commitDraft({ ...doc, name: v });
            else e.target.value = doc.name;
          }}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        <span className={`save-state ${saveState}`} data-testid="draft-save-state">
          {saveState === "saved" && <Icon name="check" size={18} />}
          <span className="save-text">{saveState === "busy" ? "準備中…" : saveState === "saved" ? "保存ずみ" : "保存中…"}</span>
        </span>
        <div className="topbar-group">
          <button type="button" onClick={undoDraft} disabled={!canUndo} aria-label="もどす" data-testid="draft-undo">
            <Icon name="undo" /> <span className="btn-label">もどす</span>
          </button>
          <button type="button" onClick={redoDraft} disabled={!canRedo} aria-label="やりなおす" data-testid="draft-redo">
            <Icon name="redo" />
          </button>
        </div>
        <div className="topbar-group end">
          <button type="button" onClick={() => setDialog("paper")} data-testid="draft-open-paper" data-tip="用紙の向き(横・縦)と縮尺(1:2 など)を変えます">
            <Icon name="blank" /> <span className="btn-label">A4{doc.orientation === "landscape" ? "横" : "縦"} {scaleLabel(doc.scale)}</span>
          </button>
          <DropMenu icon="folder" label="ファイル" testId="draft-file-menu" menuLabel="ファイル" menuClass="file-menu" items={fileMenu} />
          <input
            ref={fileRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void openFile(file);
              e.target.value = "";
            }}
          />
        </div>
      </header>

      <main className="workspace">{loaded && <DraftEditor doc={doc} tool={tool} setTool={setTool} lineKind={lineKind} setLineKind={setLineKind} />}</main>

      {/* 印刷するときだけ出る紙(画面では かくれている) */}
      <div className={`sheet-print draft-print ${doc.orientation}`} dangerouslySetInnerHTML={{ __html: draftToSVG(doc) }} />

      {dialog === "new" && (
        <PaperDialog
          title="新しい図面"
          okText="この用紙でかく"
          askName
          warning={doc.shapes.length > 0 ? `いまの図面「${doc.name}」は閉じます。残したいときは、先に「ファイル」→「ファイルに保存」してください。` : undefined}
          initial={{ orientation: "landscape", scale: { paper: 1, real: 1 } }}
          onOk={({ name, orientation, scale }) => {
            replaceDraft(newDraft(name, orientation, scale));
            setDialog(null);
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog === "paper" && (
        <PaperDialog
          title="用紙と縮尺"
          okText="変える"
          initial={doc}
          onOk={({ orientation, scale }) => {
            commitDraft({ ...doc, orientation, scale });
            setDialog(null);
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      {pendingOpen && (
        <ConfirmDialog
          label="図面をひらく確認"
          title={`「${pendingOpen.name}」を開きますか?`}
          cancelText="やめる"
          okText="ひらく"
          cancelTestId="draft-open-cancel"
          okTestId="draft-open-ok"
          onCancel={() => setPendingOpen(null)}
          onOk={() => applyOpen(pendingOpen)}
        >
          <p className="panel-warning">いまの図面「{getDraft().doc.name}」は閉じます。残したいときは、先に「ファイルに保存」してください。</p>
        </ConfirmDialog>
      )}
    </div>
  );
}
