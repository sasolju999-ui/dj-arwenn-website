import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promotionRanges } from './story-media.mjs';

test('promotion limits at 29.9, 45 and 59.8 seconds and for long sources', () => {
  for (const [duration, count] of [[25,1],[29.899,1],[29.9,1],[29.901,1],[38,1],[44.999,1],
    [45,2],[59.8,2],[59.801,2],[84,2],[150,2],[3600,2]]) {
    const ranges = promotionRanges(duration);
    assert.equal(ranges.length, count, String(duration));
    let end = 0;
    for (const part of ranges) {
      assert.ok(part.start >= end - .000001);
      assert.ok(part.length >= 3 && part.length <= 29.9);
      end = part.start + part.length;
      assert.ok(end <= duration + .000001);
    }
    if (duration <= 29.9) assert.deepEqual(ranges, [{ start:0, length:duration }]);
  }
  assert.deepEqual(promotionRanges(45), [{start:0,length:22.5},{start:22.5,length:22.5}]);
  assert.throws(() => promotionRanges(2), /at least 3 seconds/);
});

test('long footage selects differently scored nonoverlapping ranges', () => {
  const preferred = i => ({ time:i, value:(i >= 44 && i < 74) || i >= 120 ? 1 : 0 });
  const selected = promotionRanges(150, Array.from({length:150}, (_, i) => preferred(i)));
  assert.ok(selected[0].start > 30);
  assert.ok(selected[1].start > 105);
});
