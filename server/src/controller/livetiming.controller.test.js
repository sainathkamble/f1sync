import assert from "node:assert/strict";
import { test } from "node:test";
import zlib from "node:zlib";
import { decompressMaybe } from "./livetiming.controller.js";

const payload = { Entries: { "123": { Cars: { "1": { Channels: [1, 2, 3] } } } } };
const json = JSON.stringify(payload);

test("decompresses raw-deflate F1 topic data", async () => {
  const compressed = zlib.deflateRawSync(json).toString("base64");

  assert.deepEqual(await decompressMaybe("CarData.z", compressed), payload);
});

test("supports zlib and gzip compressed topic data", async () => {
  for (const compress of [zlib.deflateSync, zlib.gzipSync]) {
    const compressed = compress(json).toString("base64");
    assert.deepEqual(await decompressMaybe("CarData.z", compressed), payload);
  }
});

test("rejects undecodable compressed topic data", async () => {
  await assert.rejects(
    decompressMaybe("CarData.z", "not-valid-compressed-data"),
    /Failed to decode compressed topic "CarData\.z"/,
  );
});
