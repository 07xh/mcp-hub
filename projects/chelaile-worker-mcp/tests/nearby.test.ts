import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { reshapeNearby } from "../src/tools/stops.js";

describe("nearby-stop proximity confidence", () => {
  it("flags results when the upstream omits distances", () => {
    const result = reshapeNearby({
      nearSts: [
        { sId: "450-1", sn: "City fallback stop" },
        { sId: "450-2", sn: "Another fallback stop" },
      ],
    }, 8);

    assert.equal(result.proximityVerified, false);
    assert.match(result.note ?? "", /Proximity is unverified/);
    assert.equal(result.stops.length, 2);
  });

  it("verifies proximity only when every returned stop has a distance", () => {
    const result = reshapeNearby({
      nearSts: [
        { sId: "0377-99", sn: "火车站", distance: 15 },
        { sId: "0377-3326", sn: "店子口（南）", distance: 316 },
      ],
    }, 8);

    assert.equal(result.proximityVerified, true);
    assert.equal(result.note, undefined);
  });

  it("does not claim proximity when the upstream returns no stops", () => {
    const result = reshapeNearby({ nearSts: [] }, 8);
    assert.equal(result.proximityVerified, false);
    assert.equal(result.note, undefined);
  });
});
