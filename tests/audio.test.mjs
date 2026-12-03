import { test } from "node:test";
import assert from "node:assert/strict";
import { PcmResampler } from "../public/audio/resampler.mjs";
for (const rate of [16000, 44100, 48000]) {
  test(`resamples one second from ${rate} Hz to exactly 16000 PCM samples`, () => {
    const input = Float32Array.from(
      { length: rate },
      (_, i) => Math.sin((i * 2 * Math.PI * 440) / rate) * 0.5,
    );
    const expected = new PcmResampler(rate).process(input);
    assert.equal(expected.length, 16000);
    const streaming = new PcmResampler(rate),
      result = [];
    for (let i = 0; i < input.length; i += 128)
      result.push(...streaming.process(input.subarray(i, i + 128)));
    assert.deepEqual(Int16Array.from(result), expected);
    assert.ok(expected.some((sample) => sample > 10000));
  });
}
test("clips loud input and preserves signed PCM bounds", () => {
  assert.deepEqual(
    [...new PcmResampler(16000).process([2, -2, 0])],
    [32767, -32768, 0],
  );
});
