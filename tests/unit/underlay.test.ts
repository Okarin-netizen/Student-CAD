// SPDX-License-Identifier: MIT
// Copyright (c) 2026 技術科　岡田

// 下絵は形の計算に送らない(2026-12-12 追加)。

import { describe, expect, it } from "vitest";
import { withoutUnderlays } from "../../src/app/cadClient";
import { docWith, rectSketch } from "./fixtures";

describe("下絵", () => {
  it("Worker に送る設計図からは下絵をのぞき、もとの設計図は変えない", () => {
    const underlay = { image: "data:image/jpeg;base64,AAAA", aspect: 0.5, x: 0, y: 0, width: 100, opacity: 0.5 };
    const doc = docWith({ ...rectSketch(40, 20), underlay });
    const sent = withoutUnderlays(doc);
    expect(sent.features[0]).not.toHaveProperty("underlay", underlay);
    expect((sent.features[0] as { underlay?: unknown }).underlay).toBeUndefined();
    expect((doc.features[0] as { underlay?: unknown }).underlay).toBe(underlay);
  });

  it("下絵がなければ、同じ設計図をそのまま使う(計算し直しの目印が変わらない)", () => {
    const doc = docWith(rectSketch(40, 20));
    expect(withoutUnderlays(doc)).toBe(doc);
  });
});
