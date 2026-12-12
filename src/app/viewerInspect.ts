// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 3D の画面の「確かめる道具」(はかる・断面・3Dプリント前の点検)の絵。2026-12-12 追加。
// Viewer3D.tsx が大きいので、ここに分けた。数の計算は kernel/meshCheck.ts。

import * as THREE from "three";
import type { BodyMesh } from "../kernel/rebuild";
import type { Vec3 } from "../doc/types";

/** はかる道具でタップした所 */
export interface MeasureHit {
  point: Vec3;
  /** 立体の面の番号(BodyMesh.faces) */
  face: number;
  /** かど(辺のはし)・辺の上・面の上 のどれに すいついたか */
  snap: "corner" | "edge" | "face";
}

/** 断面: どの軸に直角に切るか(0 = x 横・1 = y 奥行き・2 = z 高さ)と、切る位置(mm) */
export interface Section {
  axis: 0 | 1 | 2;
  at: number;
}

/** 切り口の色(えらんだ所と同じオレンジ) */
export const CUT_COLOR = 0xe8590c;

/**
 * 断面の平面。はじめの向き(右・前・上から ななめに見る)で切り口が見えるよう、
 * x と z は位置より小さい側(左・下)、y は位置より大きい側(おく)をのこす
 */
export function sectionPlane(s: Section): THREE.Plane {
  const n = new THREE.Vector3();
  const keepBelow = s.axis !== 1;
  n.setComponent(s.axis, keepBelow ? -1 : 1);
  return new THREE.Plane(n, keepBelow ? s.at : -s.at);
}

/**
 * 切り口に見せる面。立体のうら側の面をオレンジでかくと、切ったところが ぬりつぶされて見える
 * (ふたを計算しなくても、ふつうの向きから見れば切り口に見える)
 */
export function cutFaceMesh(geom: THREE.BufferGeometry, plane: THREE.Plane): THREE.Mesh {
  const m = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ color: CUT_COLOR, side: THREE.BackSide, clippingPlanes: [plane] }));
  m.name = "cut";
  return m;
}

/** 画面の点(px)に近い順に、すいつける長さ(px) */
const SNAP_CORNER_PX = 16;
const SNAP_EDGE_PX = 10;

/**
 * タップした所の、はかる点。かど → 辺 → 面 の順にすいつける。
 * camera・rect は画面の座標にするため、hitPoint・hitDistance は立体にあたった所(裏の辺をえらばないため)
 */
export function snapMeasurePoint(
  mesh: BodyMesh,
  camera: THREE.Camera,
  rect: { width: number; height: number },
  tap: THREE.Vector2,
  hitPoint: THREE.Vector3,
  hitDistance: number,
): { point: Vec3; snap: MeasureHit["snap"] } {
  const toScreen = (v: THREE.Vector3) => {
    const p = v.clone().project(camera);
    return new THREE.Vector2(((p.x + 1) / 2) * rect.width, ((1 - p.y) / 2) * rect.height);
  };
  const limit = hitDistance + Math.max(1, hitDistance * 0.02);
  const camPos = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  let corner: { p: THREE.Vector3; d: number } | null = null;
  let edge: { p: THREE.Vector3; d: number } | null = null;
  for (let i = 0; i < mesh.edges.length / 6; i++) {
    a.fromArray(mesh.edges, i * 6);
    b.fromArray(mesh.edges, i * 6 + 3);
    for (const end of [a, b]) {
      if (end.distanceTo(camPos) > limit) continue;
      const d = toScreen(end).distanceTo(tap);
      if (d < SNAP_CORNER_PX && (!corner || d < corner.d)) corner = { p: end.clone(), d };
    }
    const sa = toScreen(a);
    const ab = toScreen(b).sub(sa);
    const t = Math.max(0, Math.min(1, tap.clone().sub(sa).dot(ab) / (ab.lengthSq() || 1)));
    const d = sa.clone().addScaledVector(ab, t).distanceTo(tap);
    const p = a.clone().lerp(b, t);
    if (d < SNAP_EDGE_PX && p.distanceTo(camPos) <= limit && (!edge || d < edge.d)) edge = { p, d };
  }
  // 線分のはしは、丸い辺のとちゅうの点でもある。本当の かど(辺と辺がまじわる所)だけにしたいので、
  // 辺(edgeGroups)のはしの点だけを かどにする
  if (corner && !isEdgeEnd(mesh, corner.p)) corner = null;
  const pick = corner ? { p: corner.p, snap: "corner" as const } : edge ? { p: edge.p, snap: "edge" as const } : { p: hitPoint, snap: "face" as const };
  return { point: [pick.p.x, pick.p.y, pick.p.z], snap: pick.snap };
}

/** 点が、どれかの辺(edgeGroups)の はしか */
function isEdgeEnd(mesh: BodyMesh, p: THREE.Vector3): boolean {
  const q = new THREE.Vector3();
  for (const g of mesh.edgeGroups) {
    if (g.count === 0) continue;
    for (const i of [g.start * 6, (g.start + g.count - 1) * 6 + 3]) {
      q.fromArray(mesh.edges, i);
      if (q.distanceTo(p) < 1e-4) return true;
    }
  }
  return false;
}

/** はかった点(オレンジの玉)と、2点の間の線をかく。size は玉の大きさ(mm) */
export function drawMeasureMarks(group: THREE.Group, points: Vec3[], size: number) {
  const mat = new THREE.MeshBasicMaterial({ color: CUT_COLOR, depthTest: false });
  for (const p of points) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(size, 16, 12), mat);
    ball.position.set(...p);
    ball.renderOrder = 20;
    group.add(ball);
  }
  if (points.length === 2) {
    const g = new THREE.BufferGeometry().setFromPoints(points.map((p) => new THREE.Vector3(...p)));
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: CUT_COLOR, depthTest: false }));
    line.renderOrder = 20;
    group.add(line);
  }
}

/** 宙に浮いた所(サポートが必要そうな三角形)を赤くぬる */
export function drawOverhangs(group: THREE.Group, mesh: BodyMesh, triangles: number[]) {
  if (!triangles.length) return;
  const idx = new Uint32Array(triangles.length * 3);
  triangles.forEach((t, i) => idx.set(mesh.triangles.subarray(t * 3, t * 3 + 3), i * 3));
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(mesh.vertices, 3));
  geom.setIndex(new THREE.BufferAttribute(idx, 1));
  group.add(
    new THREE.Mesh(
      geom,
      new THREE.MeshBasicMaterial({ color: 0xd92d20, transparent: true, opacity: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    ),
  );
}
