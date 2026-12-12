// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 小さな ZIP の読みこみ。2026-12-12 追加(先生用の「提出をまとめる」で、生徒の提出 ZIP を開くため)。
// - 圧縮なし(格納): Student-CAD が作る ZIP
// - deflate: Google ドライブ・Classroom で「まとめてダウンロード」した ZIP、Windows の「圧縮フォルダー」
// deflate はブラウザの DecompressionStream("deflate-raw") でほどく(ライブラリを足さない)。
// ZIP64(4GB をこえる ZIP)と、暗号つきの ZIP は読まない。

export interface UnzippedFile {
  /** ZIP の中の名前(フォルダつき。例 "2年1組/2312_技術太郎_名札.zip") */
  name: string;
  data: Uint8Array;
}

/** 終わりの目印(中央ディレクトリの場所が書いてある)をうしろから探す */
function findEnd(view: DataView): number {
  // 終わりの目印は 22 バイト + コメント(最大 65535 バイト)
  const min = Math.max(0, view.byteLength - 22 - 0xffff);
  for (let i = view.byteLength - 22; i >= min; i--) if (view.getUint32(i, true) === 0x06054b50) return i;
  return -1;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** ZIP の目印で始まっているか */
export function looksLikeZip(data: Uint8Array): boolean {
  return data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04;
}

/**
 * ZIP の中のファイルをすべて取り出す(フォルダは入れない)。
 * 読めない ZIP なら例外を投げる。1つのファイルだけ読めない(暗号つき・知らない圧縮)ときは、そのファイルをとばす。
 */
export async function unzip(bytes: Uint8Array): Promise<UnzippedFile[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEnd(view);
  if (end < 0) throw new Error("ZIP ではありません");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const utf8 = new TextDecoder("utf-8");
  const out: UnzippedFile[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error("ZIP がこわれています");
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const compressed = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const localAt = view.getUint32(at + 42, true);
    // 名前は UTF-8 として読む(UTF-8 の印がない古い ZIP でも、日本語の名前はたいてい UTF-8 で入っている)
    const name = utf8.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;

    const encrypted = (flags & 1) !== 0;
    if (name.endsWith("/") || encrypted) continue;
    // データは、ローカルヘッダ(名前と追加の長さは中央ディレクトリとちがうことがある)のうしろ
    const dataAt = localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true);
    const raw = bytes.subarray(dataAt, dataAt + compressed);
    if (method === 0) out.push({ name, data: raw });
    else if (method === 8) out.push({ name, data: await inflateRaw(raw) });
  }
  return out;
}
