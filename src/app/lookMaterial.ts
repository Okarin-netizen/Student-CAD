// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 材料と見た目(doc/looks.ts)を three.js の材質にする。2026-12-12 追加。
// 木目は画像ファイルを使わず、その場でかく(外のファイルを読まないため。R-NF-02)。

import * as THREE from "three";
import type { Look } from "../doc/looks";

/** 木目の絵(1まい)がうつる長さ(mm) */
const GRAIN_MM = 120;

let grainTexture: THREE.CanvasTexture | null = null;

/** 木目の絵。年輪のような すじを、少しゆらしてかく。1回かいたら使い回す */
function woodGrain(): THREE.CanvasTexture {
  if (grainTexture) return grainTexture;
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, size, size);
  // 決まった乱数(毎回同じ木目になるように)
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 26; i++) {
    const y0 = rand() * size;
    g.strokeStyle = `rgba(120, 72, 30, ${0.12 + rand() * 0.22})`;
    g.lineWidth = 1 + rand() * 3;
    g.beginPath();
    for (let x = 0; x <= size; x += 8) {
      // 左右がつながるよう、ゆれは 1 周期(size)でくり返す
      const y = y0 + Math.sin((x / size) * Math.PI * 2 + i) * 4;
      if (x === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  }
  grainTexture = new THREE.CanvasTexture(canvas);
  grainTexture.wrapS = grainTexture.wrapT = THREE.RepeatWrapping;
  grainTexture.colorSpace = THREE.SRGBColorSpace;
  return grainTexture;
}

/**
 * 木目をはるための UV。面の向き(法線)にいちばん近い軸で、立体を箱のように投影する。
 * 木目の すじは x 方向(はば)にそろえ、上から見た面と横から見た面で向きが変わらないようにする。
 */
export function boxUv(positions: ArrayLike<number>, normals: ArrayLike<number>): Float32Array {
  const n = positions.length / 3;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    const [ax, ay, az] = [Math.abs(normals[i * 3]), Math.abs(normals[i * 3 + 1]), Math.abs(normals[i * 3 + 2])];
    // x を向いた面は y を横に、それ以外は x を横にする
    const [u, v] = ax >= ay && ax >= az ? [y, z] : ay >= az ? [x, z] : [x, y];
    uv[i * 2] = u / GRAIN_MM;
    uv[i * 2 + 1] = v / GRAIN_MM;
  }
  return uv;
}

/** 立体の材質。ghost(作業中の半すけ)のときは、すけぐあいを強める */
export function bodyMaterial(look: Look, ghost: boolean, geom: THREE.BufferGeometry): THREE.MeshStandardMaterial {
  const opacity = ghost ? Math.min(look.opacity, 0.85) : look.opacity;
  const m = new THREE.MeshStandardMaterial({
    color: look.color,
    roughness: look.roughness,
    metalness: 0.05,
    transparent: opacity < 1,
    opacity,
    // すける立体は、うらの面も見えるようにする(アクリルの板の向こう側のふちが見える)
    side: opacity < 1 && !ghost ? THREE.DoubleSide : THREE.FrontSide,
    depthWrite: opacity >= 1,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  if (look.grain) {
    const pos = geom.getAttribute("position");
    const nor = geom.getAttribute("normal");
    geom.setAttribute("uv", new THREE.BufferAttribute(boxUv(pos.array, nor.array), 2));
    m.map = woodGrain();
  }
  return m;
}
