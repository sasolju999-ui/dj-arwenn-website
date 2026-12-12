import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { prepareSocial, promotionRanges } from './story-media.mjs';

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

test('29.9 second AAC promotion stays within the actual MP4 duration cap',
  { skip: ['ffmpeg', 'ffprobe'].some(binary => spawnSync(binary, ['-version']).status !== 0) }, async () => {
    const stage = await mkdtemp(path.join(tmpdir(), 'arwenn-promotion-'));
    try {
      const media = path.join(stage, 'media');
      await mkdir(media);
      execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=30',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-t', '29.9',
        '-c:v', 'libx264', '-c:a', 'aac', path.join(media, '1001.mp4')]);
      const video = { id:'1001', file:'tone.mp4', kind:'video', audioAllowed:true, duration:29.9 };
      const plan = { stories:[{ ...video }], reels:[{ ...video }] };
      await prepareSocial(plan, stage);
      const [part] = plan.stories[0].parts;
      assert.ok(part.length >= 29.75 && part.length <= 29.9);
      assert.equal(part.audio, true);
      assert.deepEqual(plan.stories[0].parts, plan.reels[0].parts);
    } finally { await rm(stage, { recursive:true, force:true }); }
  });
