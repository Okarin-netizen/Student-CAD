// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 下絵(2026-12-12 追加)。紙にかいた構想図をカメラでとって、絵のうしろにうすく出し、なぞってかけるようにする。
// 画像は端末の中で ちぢめてから作品に入れる(作品ファイルが大きくなりすぎないように)。外には送らない。

import { useRef, useState } from "react";
import type { Underlay } from "../../doc/types";
import { useEscape } from "../useEscape";

/** 画像の長い辺の画素数。これより大きい写真は ちぢめる */
const MAX_PX = 1600;

/** えらんだ画像を ちぢめて JPEG にする */
export async function loadUnderlayImage(file: File): Promise<{ image: string; aspect: number }> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    g.fillStyle = "#ffffff"; // すけた PNG は白い紙の上に
    g.fillRect(0, 0, w, h);
    g.drawImage(img, 0, 0, w, h);
    return { image: c.toDataURL("image/jpeg", 0.8), aspect: h / w };
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface Props {
  underlay: Underlay | undefined;
  onChange: (u: Underlay | undefined) => void;
  onMessage: (text: string, kind?: "info" | "error") => void;
  onClose: () => void;
}

/** 数を入れる欄と −・+ のボタン */
function Stepper({ label, value, step, min, onChange, testid }: { label: string; value: number; step: number; min?: number; onChange: (v: number) => void; testid: string }) {
  const set = (v: number) => onChange(min !== undefined ? Math.max(min, v) : v);
  return (
    <label className="field">
      <span>{label}</span>
      <div className="stepper">
        <button type="button" aria-label={`${label}を小さく`} onClick={() => set(value - step)}>
          −
        </button>
        <input type="number" inputMode="decimal" value={Math.round(value * 10) / 10} onChange={(e) => e.target.value !== "" && set(Number(e.target.value))} data-testid={testid} />
        <button type="button" aria-label={`${label}を大きく`} onClick={() => set(value + step)}>
          +
        </button>
      </div>
    </label>
  );
}

export function UnderlayDialog({ underlay, onChange, onMessage, onClose }: Props) {
  useEscape(onClose);
  const fileRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    try {
      const { image, aspect } = await loadUnderlayImage(file);
      // はじめは、原点を まん中に 100mm のはばで置く。前の下絵があれば、位置と大きさはそのまま
      onChange({ x: 0, y: 0, width: 100, opacity: 0.5, ...underlay, image, aspect });
    } catch {
      onMessage("この画像は読みこめませんでした。JPEG か PNG の画像をえらんでください", "error");
    } finally {
      setLoading(false);
    }
  };
  const set = (p: Partial<Underlay>) => underlay && onChange({ ...underlay, ...p });

  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog underlay-dialog" role="dialog" aria-label="下絵" data-testid="underlay-dialog">
        <h3>下絵</h3>
        <p className="muted">紙にかいた構想図などの写真を、絵のうしろにうすく出して、なぞってかけます。形には入りません。</p>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          data-testid="underlay-file"
          onChange={(e) => {
            void pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button type="button" className={underlay ? "wide" : "wide primary"} onClick={() => fileRef.current?.click()} disabled={loading} data-testid="underlay-pick">
          {loading ? "読みこんでいます…" : underlay ? "画像をかえる" : "写真・画像をえらぶ(カメラでとる)"}
        </button>
        {underlay && (
          <>
            <Stepper label="よこの長さ(mm)" value={underlay.width} step={10} min={1} onChange={(width) => set({ width })} testid="underlay-width" />
            <div className="underlay-pos">
              <Stepper label="横に動かす(mm)" value={underlay.x} step={5} onChange={(x) => set({ x })} testid="underlay-x" />
              <Stepper label="たてに動かす(mm)" value={underlay.y} step={5} onChange={(y) => set({ y })} testid="underlay-y" />
            </div>
            <label className="field">
              <span>こさ</span>
              <input type="range" min={0.1} max={1} step={0.05} value={underlay.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} data-testid="underlay-opacity" />
            </label>
            <p className="muted">ものさしなど長さが分かるものを いっしょにとると、よこの長さを合わせやすくなります。</p>
          </>
        )}
        <div className="dialog-actions">
          {underlay && (
            <button type="button" onClick={() => onChange(undefined)} data-testid="underlay-remove">
              下絵を消す
            </button>
          )}
          <button type="button" className="primary" onClick={onClose} data-testid="underlay-close">
            とじる
          </button>
        </div>
      </div>
    </div>
  );
}
