// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

import { useState } from "react";
import type { CheckResult, Measure } from "../doc/assignment";
import type { Author, CadDocument } from "../doc/types";
import { buildSheet, sheetToSVG } from "../drawing/sheet";
import { makeSubmission, submissionName } from "../export/submission";
import type { CadClient } from "./cadClient";
import { downloadFile } from "./persist";
import { setAuthor, setMemo, toast, useStore } from "./store";
import { EMPTY_MEMO } from "./WorkInfoDialog";
import { authorLabel, digitsOnly, isStudentId, readDeviceAuthor } from "./author";
import { snapshot3D } from "./Viewer3D";
import { useEscape } from "./useEscape";

interface Props {
  client: CadClient;
  doc: CadDocument;
  checks: CheckResult[];
  measure: Measure | null;
  onClose: () => void;
}

/**
 * 提出用ファイル(ZIP)を作る画面。学籍番号・氏名は作品に保存し、端末にも覚えておく。
 * 2026-11-11 図面の表題欄と同じ「学籍番号・氏名」にした(前は組・番号・名前で、2回ちがう形で入れていた)。
 */
export function SubmitDialog({ client, doc, checks, measure, onClose }: Props) {
  useEscape(onClose);
  const saved = useStore((s) => s.meta.author);
  const [student, setStudent] = useState<Author>(() => (saved && saved.name ? saved : readDeviceAuthor()));
  const [working, setWorking] = useState(false);
  // 作品メモ(2026-12-12)。「作品について」で書いたものが入っている。ここで書いても同じ所に残る
  const savedMemo = useStore((s) => s.meta.memo);
  const [memo, setMemoDraft] = useState(savedMemo ?? EMPTY_MEMO);
  const missing = !isStudentId(student.studentId) || !student.name.trim();
  const notYet = checks.filter((c) => !c.ok);

  const set = (p: Partial<Author>) => setStudent((s) => ({ ...s, ...p }));

  const submit = async () => {
    setWorking(true);
    setAuthor(student);
    const cleanMemo = { use: memo.use.trim(), ideas: memo.ideas.trim() };
    setMemo(cleanMemo);
    try {
      const [stl, views] = await Promise.all([client.exportSTL(), client.drawing("thirdAngle", true)]);
      const drawingSvg = views ? sheetToSVG(buildSheet(views, { kind: "thirdAngle", title: doc.name, author: authorLabel(student), dimensions: true })) : null;
      // doc はこの画面を開いたときのもの。いま入れた学籍番号・氏名を、作品の記録にも入れる
      // (初めて提出するとき、ZIP の中の作品ファイルの「作った人」が空のままだった。2026-11-22)
      const withAuthor: CadDocument = doc.meta ? { ...doc, meta: { ...doc.meta, author: student, memo: cleanMemo } } : doc;
      const bytes = makeSubmission({ doc: withAuthor, student, stl, drawingSvg, image: snapshot3D(), checks, measure });
      downloadFile(bytes as BlobPart, submissionName(student, doc.name), "application/zip");
      toast("提出用ファイルを作りました。先生の言う場所(Classroom など)に出してください");
      onClose();
    } catch {
      toast("提出用ファイルを作れませんでした", "error");
    } finally {
      setWorking(false);
    }
  };

  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog submit-dialog" role="dialog" aria-label="提出用ファイルを作る">
        <h3>提出用ファイルを作る</h3>
        <p className="muted">作品・STL・図面・見た目の絵・提出カードを1つのファイル(ZIP)にまとめます。</p>
        <div className="submit-fields">
          <label className="field">
            学籍番号(4けた)
            <input
              value={student.studentId}
              inputMode="numeric"
              maxLength={4}
              onChange={(e) => set({ studentId: digitsOnly(e.target.value) })}
              placeholder="例: 2312"
              data-testid="submit-student-id"
            />
          </label>
          <label className="field grow">
            氏名
            <input value={student.name} onChange={(e) => set({ name: e.target.value })} placeholder="例: 技術 太郎" data-testid="submit-name" />
          </label>
        </div>
        <label className="field">
          だれが・何に使う?(なくてもよい)
          <textarea rows={2} value={memo.use} onChange={(e) => setMemoDraft({ ...memo, use: e.target.value })} placeholder="例: 弟が、机の上でペンを立てる" data-testid="submit-memo-use" />
        </label>
        <label className="field">
          工夫した点(なくてもよい)
          <textarea rows={2} value={memo.ideas} onChange={(e) => setMemoDraft({ ...memo, ideas: e.target.value })} placeholder="例: たおれないように、底を広くした" data-testid="submit-memo-ideas" />
        </label>
        {doc.assignment && notYet.length > 0 && (
          <div className="panel-warning" data-testid="submit-not-yet">
            まだできていない条件があります: {notYet.map((c) => c.label).join("、")}
            <br />
            このまま提出することもできます。
          </div>
        )}
        {/* 2026-12-27 伝わるデザイン: なぜ押せないかの説明は、ボタンより先(上)に読めるようにする */}
        {missing && <p className="muted">学籍番号(4けた)と氏名を入れてください。図面と同じものが使われ、次からは覚えています</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>
            やめる
          </button>
          <button type="button" className="primary" disabled={missing || working} onClick={() => void submit()} data-testid="submit-ok">
            {working ? "作っています…" : "提出用ファイルを作る"}
          </button>
        </div>
      </div>
    </div>
  );
}
