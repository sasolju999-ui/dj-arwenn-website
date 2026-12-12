import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, stat } from 'node:fs/promises';
import path from 'node:path';

const run = promisify(execFile);

// A little room for rounding and AAC encoder padding below the platforms' 60 s cap.
const STORY_MAX = 59.9;
const MAX_VIDEO_BYTES = 100_000_000;

export function storyRanges(duration) {
  if (!Number.isFinite(duration) || duration < 3) throw Error('Story video must be at least 3 seconds');
  const units = Math.ceil(duration * 1_000_000);
  const count = Math.ceil(units / (STORY_MAX * 1_000_000));
  return Array.from({ length: count }, (_, index) => {
    const start = Math.round(units * index / count);
    const end = Math.round(units * (index + 1) / count);
    return { start: start / 1_000_000, length: (end - start) / 1_000_000 };
  });
}

async function probe(file) {
  const { stdout } = await run('ffprobe', [
    '-v', 'error', '-show_entries',
    'format=duration:stream=codec_name,codec_type,width,height,pix_fmt,field_order,avg_frame_rate',
    '-of', 'json', file
  ], { windowsHide: true });
  const result = JSON.parse(stdout);
  return {
    duration: Number(result.format?.duration),
    video: result.streams.find(stream => stream.codec_type === 'video'),
    audio: result.streams.find(stream => stream.codec_type === 'audio'),
    bytes: (await stat(file)).size
  };
}

function dimensions(video) {
  return video && video.width >= 540 && video.width <= 1920 && video.height >= 960;
}

function frameRate(video) {
  const [frames, seconds] = video?.avg_frame_rate?.split('/').map(Number) || [];
  return frames / seconds;
}

function reelChecks(item, media) {
  const warnings = [];
  if (!(media.duration >= 3 && media.duration <= 90)) warnings.push('Za skupni FB/IG Reel je potrebnih 3–90 sekund.');
  if (media.video?.codec_name !== 'h264' || media.video?.pix_fmt !== 'yuv420p' ||
      media.video?.field_order !== 'progressive' || media.audio?.codec_name !== 'aac') {
    warnings.push('Preveri kodek H.264 in zvok AAC.');
  }
  if (!(frameRate(media.video) >= 24 && frameRate(media.video) <= 60)) warnings.push('Preveri hitrost sličic (24–60).');
  if (Math.abs(item.duration - media.duration) > 1) warnings.push('Trajanje se razlikuje od izvoza odobritev.');
  return warnings;
}

export async function prepareSocial(plan, stage) {
  const folder = path.join(stage, 'stories');
  if (plan.stories.length) await mkdir(folder);
  for (const item of plan.stories) {
    const ext = path.extname(item.file).toLowerCase();
    const file = path.join(stage, 'media', item.id + ext);
    if (item.kind === 'image') {
      const media = await probe(file);
      if (/^\.jpe?g$/.test(ext) && media.video?.codec_name === 'mjpeg' && media.bytes <= 4_000_000) {
        item.parts = [{ path: 'media/' + item.id + ext }];
      } else {
        const name = item.id + '.jpg';
        const destination = path.join(folder, name);
        await run('ffmpeg', ['-nostdin', '-v', 'error', '-i', file, '-frames:v', '1',
          '-vf', 'scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2',
          '-map_metadata', '-1', '-q:v', '3', '-threads', '1', destination], { windowsHide: true });
        if ((await stat(destination)).size > 4_000_000) throw Error('Story image exceeds 4 MB for ' + item.id);
        item.parts = [{ path: 'stories/' + name }];
      }
      item.status = 'ready-for-review';
      continue;
    }
    const original = await probe(file);
    if (!(original.duration >= 3) || Math.abs(item.duration - original.duration) > 1 || !original.video) {
      item.status = 'needs-video-review';
      continue;
    }
    const ranges = storyRanges(original.duration);
    const fps = frameRate(original.video);
    const profile = dimensions(original.video) && original.video.codec_name === 'h264' &&
      original.video.pix_fmt === 'yuv420p' && original.video.field_order === 'progressive' &&
      original.audio?.codec_name === 'aac' && fps >= 23 && fps <= 60 && original.bytes <= MAX_VIDEO_BYTES;
    if (ranges.length === 1 && profile) {
      item.parts = [{ path: 'media/' + item.id + ext, start: 0, length: original.duration }];
    } else {
      item.parts = [];
      for (const [index, range] of ranges.entries()) {
        const name = item.id + '-' + String(index + 1).padStart(2, '0') + '.mp4';
        const destination = path.join(folder, name);
        await run('ffmpeg', ['-nostdin', '-v', 'error', '-ss', String(range.start), '-i', file,
          '-t', String(range.length), '-map', '0:v:0', '-map', '0:a:0?',
          '-vf', 'scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2',
          '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-maxrate', '10M', '-bufsize', '20M',
          '-pix_fmt', 'yuv420p', '-r', '30', '-g', '60', '-flags', '+cgop',
          '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2',
          '-map_metadata', '-1', '-movflags', '+faststart', '-use_editlist', '0', '-threads', '4', destination
        ], { windowsHide: true });
        const part = await probe(destination);
        if (!dimensions(part.video) || !(part.duration >= 3 && part.duration <= 60) ||
            Math.abs(part.duration - range.length) > .25 || part.bytes > MAX_VIDEO_BYTES) {
          throw Error('Incompatible Story segment for ' + item.id);
        }
        item.parts.push({ path: 'stories/' + name, ...range });
      }
    }
    item.status = 'ready-for-review';
  }
  for (const item of plan.reels) {
    const media = await probe(path.join(stage, 'media', item.id + '.mp4'));
    item.warnings = reelChecks(item, media);
    item.status = item.warnings.length ? 'needs-video-review' : 'ready-for-review';
  }
}
