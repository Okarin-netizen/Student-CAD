// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// はかる・3Dプリント前の点検の計算(kernel/meshCheck.ts)の単体テスト。2026-12-12 追加。

import { beforeAll, describe, expect, it } from "vitest";
import opencascade from "replicad-opencascadejs";
import { makeBox, makeCylinder, setOC } from "replicad";
import { meshBody, type BodyMesh } from "../../src/kernel/rebuild";
import { faceArea, overhangs, planeRelation, pointDistance, printCheck, PRINTERS, roundFace, surfaceArea } from "../../src/kernel/meshCheck";

beforeAll(async () => {
  setOC(await opencascade());
});

/** 面の番号を、条件にあう最初の面でさがす */
function findFace(m: BodyMesh, ok: (f: BodyMesh["faces"][number], i: number) => boolean): number {
  const i = m.faces.findIndex(ok);
  expect(i).toBeGreaterThanOrEqual(0);
  return i;
}

describe("はかる", () => {
  it("箱の表面積と、1つの面の面積", () => {
    const m = meshBody(makeBox([0, 0, 0], [40, 20, 10]));
    expect(surfaceArea(m)).toBeCloseTo(2 * (40 * 20 + 40 * 10 + 20 * 10), 3);
    const top = findFace(m, (f) => f.planar && f.normal[2] > 0.9);
    expect(faceArea(m, top)).toBeCloseTo(800, 3);
  });

  it("穴(1周)は直径、丸棒の外がわも1周。半分の面は1周ではない", () => {
    const plate = makeBox([-20, -20, 0], [20, 20, 5]).cut(makeCylinder(6, 20, [0, 0, -5]));
    const m = meshBody(plate);
    const hole = findFace(m, (f) => !f.planar);
    const r = roundFace(m, hole)!;
    expect(r.radius).toBeCloseTo(6, 1);
    expect(r.full).toBe(true);
    expect(Math.abs(r.axis[2])).toBeCloseTo(1, 3);

    const half = makeCylinder(10, 30).cut(makeBox([-20, -20, -1], [20, 0, 40]));
    const hm = meshBody(half);
    const side = findFace(hm, (f) => !f.planar);
    const hr = roundFace(hm, side)!;
    expect(hr.radius).toBeCloseTo(10, 1);
    expect(hr.full).toBe(false);
  });

  it("平らな面は roundFace にしない", () => {
    const m = meshBody(makeBox([0, 0, 0], [10, 10, 10]));
    expect(roundFace(m, 0)).toBeNull();
  });

  it("2点の長さと、平行な面の長さ・かどの角度", () => {
    expect(pointDistance([0, 0, 0], [30, 40, 0])).toEqual({ length: 50, dx: 30, dy: 40, dz: 0 });
    expect(planeRelation([0, 0, 0], [0, 0, 1], [5, 5, 12], [0, 0, -1])).toEqual({ kind: "parallel", distance: 12 });
    const box = planeRelation([0, 0, 0], [0, 0, 1], [0, 0, 0], [1, 0, 0]);
    expect(box.kind === "angle" && box.degrees).toBeCloseTo(90);
    const s = Math.SQRT1_2;
    const chamfer = planeRelation([0, 0, 0], [0, 0, 1], [0, 0, 0], [0, s, s]);
    expect(chamfer.kind === "angle" && chamfer.degrees).toBeCloseTo(135);
  });
});

describe("3Dプリント前の点検", () => {
  it("台にのっている底の面は、宙に浮いた所にしない", () => {
    const m = meshBody(makeBox([0, 0, 0], [20, 20, 20]));
    expect(overhangs(m).area).toBe(0);
  });

  it("T の字のように横に出っぱった所の下の面は、宙に浮いた所", () => {
    const t = makeBox([-5, -5, 0], [5, 5, 30]).fuse(makeBox([-20, -5, 30], [20, 5, 40]));
    const o = overhangs(meshBody(t));
    // 出っぱりの下の面: (40 - 10) × 10
    expect(o.area).toBeCloseTo(300, 1);
  });

  it("台に入るか・向きを変えれば入るか・重さ・時間・うすさ", () => {
    const m = meshBody(makeBox([0, 0, 0], [200, 20, 10]));
    const small = PRINTERS.find((p) => p.id === "adventurer3")!;
    const big = PRINTERS.find((p) => p.id === "a1")!;
    const c1 = printCheck(m, [200, 20, 10], 200 * 20 * 10, small);
    expect(c1.fits).toBe(false);
    expect(c1.fitsRotated).toBe(false);
    const c2 = printCheck(m, [200, 20, 10], 200 * 20 * 10, big);
    expect(c2.fits).toBe(true);
    const tall = printCheck(m, [20, 10, 200], 200 * 20 * 10, { ...big, bed: [256, 256, 180] });
    expect(tall.fits).toBe(false);
    expect(tall.fitsRotated).toBe(true);
    // 表面積 12400mm² × 1.2mm = 14.88cm³ がかべ、のこり 25.12cm³ の 15%。合わせて 18.648cm³ × 1.24g
    expect(c2.grams).toBeCloseTo(18.648 * 1.24, 1);
    expect(c2.minutes).toBeCloseTo((c2.grams / 25) * 60, 5);
    expect(c2.thinnest).toBe(10);
  });
});

// はかるで、タップした所を かど → 辺 → 面 の順にすいつける(app/viewerInspect.ts)。
// e2e では立体のふちの上をタップすると CI で立体の外にあたることがあるので、ここで確かめる(2026-12-12)
describe("snapMeasurePoint", () => {
  it("かどの近くは かど、辺の近くは辺、面のまん中は面の上", async () => {
    const THREE = await import("three");
    const { snapMeasurePoint } = await import("../../src/app/viewerInspect");
    const mesh = meshBody(makeBox([0, 0, 0], [40, 40, 30]));
    const rect = { width: 800, height: 600 };
    const camera = new THREE.PerspectiveCamera(40, rect.width / rect.height, 1, 2000);
    camera.position.set(120, -150, 110);
    camera.up.set(0, 0, 1);
    camera.lookAt(20, 20, 15);
    camera.updateMatrixWorld();
    const toScreen = (x: number, y: number, z: number) => {
      const p = new THREE.Vector3(x, y, z).project(camera);
      return new THREE.Vector2(((p.x + 1) / 2) * rect.width, ((1 - p.y) / 2) * rect.height);
    };
    const snap = (tap: InstanceType<typeof THREE.Vector2>, hit: [number, number, number]) => {
      const h = new THREE.Vector3(...hit);
      return snapMeasurePoint(mesh, camera, rect, tap, h, h.distanceTo(camera.position));
    };
    // 手前の上の かど(40, 0, 30)から 3px ずれた所
    const c = snap(toScreen(40, 0, 30).add(new THREE.Vector2(3, 2)), [39.5, 0, 29.5]);
    expect(c.snap).toBe("corner");
    expect(c.point.map((v) => Math.round(v))).toEqual([40, 0, 30]);
    // 手前の上の辺のまん中(20, 0, 30)の近く
    const e = snap(toScreen(20, 0, 30).add(new THREE.Vector2(0, 3)), [20, 0, 29.5]);
    expect(e.snap).toBe("edge");
    expect(Math.round(e.point[2])).toBe(30);
    // 前の面のまん中
    const f = snap(toScreen(20, 0, 15), [20, 0, 15]);
    expect(f.snap).toBe("face");
  });
});
