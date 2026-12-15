import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseEncryptedEnvelope } from "../src/http-client.js";

describe("Chelaile response envelope parsing", () => {
  it("extracts a JSONP object when strings contain braces and escaped quotes", () => {
    const data = {
      message: "text containing } and { braces",
      quote: 'a quoted value: "hello"',
      escaped: "backslash \\ followed by brace }",
    };
    const raw = "callback(" + JSON.stringify({ jsonr: { data } }) + ");";
    assert.deepEqual(parseEncryptedEnvelope(raw), data);
  });

  it("accepts a plain JSON envelope", () => {
    const data = { ok: true, count: 3 };
    assert.deepEqual(
      parseEncryptedEnvelope(JSON.stringify({ jsonr: { data } })),
      data,
    );
  });

  it("rejects a response with no JSON object", () => {
    assert.throws(() => parseEncryptedEnvelope("upstream unavailable"), /not JSON/);
  });

  it("rejects an incomplete JSON object", () => {
    assert.throws(() => parseEncryptedEnvelope('callback({"jsonr":{"data":{}}'), /incomplete/);
  });

  it("rejects an envelope without jsonr.data", () => {
    assert.throws(() => parseEncryptedEnvelope('{"jsonr":{}}'), /missing jsonr.data/);
  });
});
