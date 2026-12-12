import { test } from 'node:test';
import assert from 'node:assert/strict';
import { storyRanges } from './story-media.mjs';

test('Story splits cover the whole timeline and avoid a sub-three-second tail', () => {
  for (const [seconds, count] of [[18, 1], [60.2, 2], [62.932, 2], [84.351, 2], [150.12, 3]]) {
    const ranges = storyRanges(seconds);
    assert.equal(ranges.length, count);
    assert.equal(ranges[0].start, 0);
    for (const [index, range] of ranges.entries()) {
      assert.ok(range.length >= 3 && range.length < 60);
      const next = ranges[index + 1]?.start ?? seconds;
      assert.ok(Math.abs(range.start + range.length - next) <= 0.000002);
    }
  }
  assert.throws(() => storyRanges(2), /at least 3 seconds/);
});
