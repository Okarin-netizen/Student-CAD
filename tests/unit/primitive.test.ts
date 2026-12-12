// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 基本の立体(直方体・円柱・球・円すい)と、立体ぜんぶを うごかす・回す(2026-12-12)

import { beforeAll, describe, expect, it } from "vitest";
import opencascade from "replicad-opencascadejs";
import { measureVolume, setOC } from "replicad";
import { make_gcs_wrapper, type GcsWrapper } from "@salusoft89/planegcs";
import { rebuild } from "../../src/kernel/rebuild";
import { moveSummary, primitiveDefaults, primitiveError, primitiveSummary } from "../../src/doc/primitive";
import { docWith } from "./fixtures";
import type { MoveFeature, PrimitiveFeature, PrimitiveShape } from "../../src/doc/types";

let gcs: GcsWrapper;
beforeAll(async () => {
  gcs = await make_gcs_wrapper();
  setOC(await opencascade());
});

let n = 0;
const prim = (shape: PrimitiveShape, over: Partial<PrimitiveFeature> = {}): PrimitiveFeature => ({
  ...primitiveDefaults(shape),
  id: `pr${++n}`,
  name: `形${n}`,
  operation: "add",
  ...over,
} as PrimitiveFeature);

const move = (over: Partial<MoveFeature>): MoveFeature => ({ id: "mv1", type: "move", name: "うごかす1", dx: 0, dy: 0, dz: 0, axis: "z", angle: 0, ...over });

const bounds = (f: ReturnType<typeof rebuild>) => f.body!.boundingBox.bounds.map((p) => p.map((v) => Math.round(v * 100) / 100));

describe("基本の立体", () => {
  it("直方体は底のまん中が置く場所になる", () => {
    const out = rebuild(docWith(prim("box", { width: 30, depth: 20, height: 10 })), gcs);
    expect(out.statuses.every((s) => s.ok)).toBe(true);
    expect(bounds(out)).toEqual([
      [-15, -10, 0],
      [15, 10, 10],
    ]);
    expect(measureVolume(out.body!)).toBeCloseTo(6000, 0);
  });

  it("円柱・球・円すいの体積", () => {
    const cyl = rebuild(docWith(prim("cylinder", { diameter: 20, height: 10 })), gcs);
    expect(measureVolume(cyl.body!)).toBeCloseTo(Math.PI * 100 * 10, 0);
    const sph = rebuild(docWith(prim("sphere", { diameter: 20 })), gcs);
    expect(measureVolume(sph.body!)).toBeCloseTo((4 / 3) * Math.PI * 1000, 0);
    // 球も底が高さ 0 にのる
    expect(bounds(sph)[0][2]).toBeCloseTo(0, 1);
    const cone = rebuild(docWith(prim("cone", { diameter: 20, diameter2: 0, height: 30 })), gcs);
    expect(measureVolume(cone.body!)).toBeCloseTo((Math.PI * 100 * 30) / 3, 0);
    const frustum = rebuild(docWith(prim("cone", { diameter: 20, diameter2: 10, height: 30 })), gcs);
    expect(measureVolume(frustum.body!)).toBeCloseTo((Math.PI * 30 * (100 + 50 + 25)) / 3, 0);
  });

  it("円柱でけずると穴になる", () => {
    const out = rebuild(docWith(prim("box", { width: 30, depth: 30, height: 10 }), prim("cylinder", { diameter: 10, height: 10, operation: "cut" })), gcs);
    expect(out.statuses.every((s) => s.ok)).toBe(true);
    expect(measureVolume(out.body!)).toBeCloseTo(9000 - Math.PI * 25 * 10, 0);
  });

  it("置く場所と回す角度", () => {
    // 高さ 10 の直方体を X のまわりに 90° 回すと、高さの向きが Y になる
    const out = rebuild(docWith(prim("box", { width: 30, depth: 20, height: 10, rx: 90, x: 100, z: 5 })), gcs);
    const [lo, hi] = bounds(out);
    expect(hi[0] - lo[0]).toBeCloseTo(30);
    expect(hi[1] - lo[1]).toBeCloseTo(10);
    expect(hi[2] - lo[2]).toBeCloseTo(20);
    expect((lo[0] + hi[0]) / 2).toBeCloseTo(100);
  });

  it("けずるものがないときと、大きさが 0 のときは知らせる", () => {
    const out = rebuild(docWith(prim("cylinder", { operation: "cut" })), gcs);
    expect(out.statuses[0].ok).toBe(false);
    expect(primitiveError(prim("box", { width: 0 }))).toContain("0 より大きく");
    expect(primitiveError(prim("cone", { diameter: 0, diameter2: 0 }))).toContain("直径");
    expect(primitiveError(prim("cone", { diameter: 0, diameter2: 10 }))).toBeNull();
  });

  it("れきしの説明", () => {
    expect(primitiveSummary(prim("box", { width: 30, depth: 20, height: 10 }))).toBe("直方体 30×20×10");
    expect(primitiveSummary(prim("cylinder", { diameter: 8, height: 5, operation: "cut" }))).toBe("円柱 φ8 高さ5 ・ けずる");
  });
});

describe("うごかす・回す", () => {
  it("立体ぜんぶを うごかしてから回す", () => {
    const out = rebuild(docWith(prim("box", { width: 30, depth: 20, height: 10 }), move({ dz: 5, axis: "z", angle: 90 })), gcs);
    expect(out.statuses.every((s) => s.ok)).toBe(true);
    expect(bounds(out)).toEqual([
      [-10, -15, 5],
      [10, 15, 15],
    ]);
    expect(moveSummary(move({ dz: 5, angle: 90 }))).toBe("Z+5 ・ Z のまわりに 90°");
    expect(moveSummary(move({}))).toBe("そのまま");
  });

  it("立体がないと知らせる", () => {
    const out = rebuild(docWith(move({ dx: 10 })), gcs);
    expect(out.statuses[0]).toMatchObject({ ok: false });
  });
});
