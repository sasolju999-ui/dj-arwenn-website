import {ffmpeg, ffprobe} from './studio-tools.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = promisify(execFile);

export const PROMOTION_MAX = 29.9;
const MAX_VIDEO_BYTES = 100_000_000;
const MIN_VIDEO_SECONDS = 3;

const seconds = value => Math.round(value * 1_000_000) / 1_000_000;

export function promotionRanges(duration, scores = []) {
  if (!Number.isFinite(duration) || duration < MIN_VIDEO_SECONDS) throw Error('Promotion requires at least 3 seconds');
  if (duration <= PROMOTION_MAX) return [{ start: 0, length: duration }];
  if (duration >= 45 && duration <= 2 * PROMOTION_MAX) {
    const midpoint = seconds(duration / 2);
    return [{ start: 0, length: midpoint }, { start: midpoint, length: seconds(duration - midpoint) }];
  }
  const count = duration < 45 ? 1 : 2;
  const section = duration / count;
  return Array.from({ length: count }, (_, index) => {
    const first = index * section;
    const last = first + section - PROMOTION_MAX;
    const candidates = Array.from({ length: 5 }, (_, step) => first + (last - first) * step / 4);
    const ranked = candidates.map(start => {
      const samples = scores.filter(point => point.time >= start && point.time < start + PROMOTION_MAX);
      const score = samples.length ? samples.reduce((sum, point) => sum + point.value, 0) / samples.length : 0;
      return { start, score };
    });
    ranked.sort((a, b) => b.score - a.score || Math.abs(a.start - (first + last) / 2) - Math.abs(b.start - (first + last) / 2));
    return { start: seconds(ranked[0].start), length: PROMOTION_MAX };
  });
}

// Sample luminance and motion to rank usable footage. Editorial review still checks
// the subject, any children, audio rights and the logo placement throughout the cut.
async function visualScores(file, duration, limitDecode) {
  const width = 32, height = 18, frameSize = width * height;
  const interval = Math.max(1, Math.ceil(duration / 240));
  const { stdout } = await run(ffmpeg, ['-nostdin', '-v', 'error', ...(limitDecode?['-threads','1','-filter_threads','1']:[]), '-i', file, '-an',
    '-vf', 'fps=1/' + interval + ',scale=' + width + ':' + height + ',format=gray',
    '-threads', '1', '-f', 'rawvideo', 'pipe:1'
  ], { encoding: 'buffer', windowsHide: true });
  const result = [];
  for (let offset = 0; offset + frameSize <= stdout.length; offset += frameSize) {
    let light = 0, motion = 0;
    for (let pixel = 0; pixel < frameSize; pixel++) {
      const level = stdout[offset + pixel];
      light += level;
      if (offset) motion += Math.abs(level - stdout[offset + pixel - frameSize]);
    }
    const exposure = Math.max(0, 1 - Math.abs(light / frameSize - 122) / 122);
    const movement = Math.min(1, motion / frameSize / 16);
    result.push({ time: offset / frameSize * interval, value: exposure * (0.65 + 0.35 * movement) });
  }
  return result;
}

async function probe(file) {
  const { stdout } = await run(ffprobe, [
    '-v', 'error', '-show_entries',
    'format=duration:stream=codec_name,codec_type,width,height,pix_fmt,field_order,avg_frame_rate,sample_rate,channels,start_time,duration',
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

export async function testNvenc() {
  try {
    await run(ffmpeg, ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=s=128x128:r=30',
      '-frames:v', '4', '-c:v', 'h264_nvenc', '-preset', 'p5', '-f', 'null', '-'],
    {windowsHide:true,timeout:15_000});
    return true;
  } catch { return false; }
}


export async function verifyOriginalAudio(file, media) {
  const {audio,video}=media;
  const [audioStart,videoStart,audioLength,videoLength]=
    [audio?.start_time,video?.start_time,audio?.duration,video?.duration].map(Number);
  if (!audio || ![audioStart,videoStart,audioLength,videoLength].every(Number.isFinite) ||
      Math.abs(audioStart-videoStart)>.25 || Math.abs(audioStart+audioLength-videoStart-videoLength)>.4) {
    throw Error('Izvoz nima časovno usklajene izvirne zvočne sledi.');
  }
  const {stderr}=await run(ffmpeg,['-nostdin','-xerror','-v','info','-i',file,
    '-map','0:a:0','-vn','-af','volumedetect','-f','null','-'],{windowsHide:true,timeout:90_000});
  const peak=stderr.match(/max_volume:\s*(-?[0-9.]+) dB/);
  if(!peak||Number(peak[1])<=-85) throw Error('Izvirna zvočna sled v izvozu je neslišna.');
}

const reelCanvas='scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,setsar=1';
const safeBottom=1480;
const logoWidth=220;

async function bottomBar(file,start,length,limitDecode) {
  const width=72,height=128,frameBytes=width*height;
  const {stdout}=await run(ffmpeg,['-nostdin','-v','error','-ss',String(start),
    ...(limitDecode?['-threads','1','-filter_threads','1']:[]),'-i',file,'-t',String(length),
    '-an','-vf','fps='+Math.min(1,6/length)+','+reelCanvas+',scale='+width+':'+height+',format=gray',
    '-frames:v','6','-threads','1','-f','rawvideo','pipe:1'],
  {encoding:'buffer',windowsHide:true,timeout:90_000});
  const depths=[];
  for(let offset=0;offset+frameBytes<=stdout.length;offset+=frameBytes) {
    let brightRows=0,depth=0;
    for(let row=height-1;row>=0;row--) {
      const strip=stdout.subarray(offset+row*width+6,offset+(row+1)*width-6);
      if(strip.filter(level=>level>22).length>3) brightRows++;
      else if(brightRows===0) depth++;
    }
    if(brightRows>=height/5) depths.push(depth*1920/height);
  }
  return depths.length>=3 ? Math.min(...depths) : 0;
}

export function logoPlacement(barDepth, logoHeight) {
  const top=1920-barDepth;
  return safeBottom-top>=logoHeight+24
    ? Math.round((top+safeBottom-logoHeight)/2)
    : safeBottom-logoHeight;
}

async function promotionParts(item, file, stage, original, {encoder='libx264',threads=4,filterThreads=2,limitDecode=false,onEncode,waitForGpu,allowCpuFallback=true,cutStart=0,logo=true}={}) {
  const logoUrl = new URL('../assets/dj-arwenn-logo-transparent.png', import.meta.url);
  const logoPath = fileURLToPath(logoUrl);
  const duration=original.duration-cutStart;
  const scores = duration > PROMOTION_MAX && (duration < 45 || duration > 2 * PROMOTION_MAX)
    ? (await visualScores(file, original.duration, limitDecode)).filter(point=>point.time>=cutStart)
      .map(point=>({...point,time:point.time-cutStart})) : [];
  const ranges = promotionRanges(duration, scores).map((range,index)=>({...range,start:seconds(cutStart>0&&index===0?cutStart:range.start+cutStart)}));
  const logoVideo=logo ? (await probe(logoPath)).video : null;
  const logoHeight=logoVideo ? Math.ceil(logoWidth*logoVideo.height/logoVideo.width/2)*2 : 0;
  const parts = [];
  for (const [index, range] of ranges.entries()) {
    const name = item.id + '-' + String(index + 1).padStart(2, '0') + '.mp4';
    const destination = path.join(stage, 'promotions', name);
    const audio = item.audioAllowed && original.audio;
    const copyAudio = audio?.codec_name === 'aac' && Number(audio.sample_rate) <= 48000 &&
      audio.channels <= 2 && range.start === 0 && range.length === original.duration && range.length < PROMOTION_MAX - .15;
    // Leave room for frame and AAC container rounding at the published cap.
    const limit = Math.min(range.length, PROMOTION_MAX - .06);
    const barDepth=logo ? await bottomBar(file,range.start,limit,limitDecode) : 0;
    const overlayY=logoPlacement(barDepth,logoHeight);
    const filters = logo
      ? '[0:v]'+reelCanvas+'[base];[1:v]scale='+logoWidth+':-2[logo];[base][logo]overlay=(W-w)/2:'+overlayY+'[out]'
      : '[0:v]'+reelCanvas+'[out]';
    const args = ['-nostdin', '-v', 'error', '-ss', String(range.start), ...(limitDecode?['-threads','1']:[]), '-i', file,
      ...(logo?['-i',logoPath]:[]), '-t', String(limit), '-filter_complex_threads', String(filterThreads),
      '-filter_complex', filters,
      '-map', '[out]', ...(audio ? ['-map', '0:a:0'] : ['-an']),
      '-maxrate', '10M', '-bufsize', '20M',
      '-pix_fmt', 'yuv420p', '-r', '30', '-g', '60', '-flags', '+cgop',
      ...(audio ? (copyAudio ? ['-c:a', 'copy'] : ['-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2']) : []),
      '-map_metadata', '-1', '-movflags', '+faststart', '-threads', String(threads)];
    const cpu = ['-c:v', 'libx264', '-preset', 'fast', '-crf', '18'];
    const nvenc = ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '19', '-b:v', '0', '-bf', '0'];
    async function encode(options) {
      await run(ffmpeg, [...args, ...options, destination], {windowsHide:true,timeout:20*60_000});
    }
    let used=encoder;
    if(encoder==='h264_nvenc') {
      await waitForGpu?.();
      try { await encode(nvenc); }
      catch (error) {
        if(typeof error?.stderr!=='string'||!/nvenc|cuda|unsupported device|driver/i.test(error.stderr)) throw error;
        const canUseCpu=typeof allowCpuFallback==='function'?await allowCpuFallback():allowCpuFallback;
        if (!canUseCpu) {
          const pressure = /out of memory|resource temporarily unavailable|insufficient memory|cannot allocate memory/i.test(error.stderr);
          if (pressure && waitForGpu) {
            await waitForGpu(true);
            await rm(destination,{force:true});
            await encode(nvenc);
          } else throw error;
        } else {
          await rm(destination,{force:true});
          used='libx264';
          await encode(cpu);
        }
      }
    } else await encode(cpu);
    onEncode?.(used);
    const output = await probe(destination);
    if (!dimensions(output.video) || output.video.codec_name !== 'h264' || output.video.pix_fmt !== 'yuv420p' ||
        output.video.field_order !== 'progressive' || frameRate(output.video) !== 30 ||
        Boolean(output.audio) !== Boolean(audio) || (audio && output.audio.codec_name !== 'aac') ||
        !(output.duration >= MIN_VIDEO_SECONDS && output.duration <= PROMOTION_MAX) ||
        Math.abs(output.duration - range.length) > .15 || output.bytes > MAX_VIDEO_BYTES) {
      throw Error('Incompatible promotion segment for ' + item.id);
    }
    if (audio) await verifyOriginalAudio(destination,output);
    parts.push({path:'promotions/'+name,start:range.start,length:output.duration,audio:Boolean(output.audio),
      logo:logo ? (overlayY>1920-barDepth?'bottom-bar':'safe-area') : 'none'});
  }
  return parts;
}

export async function prepareSocial(plan, stage, encoding) {
  const folder = path.join(stage, 'stories');
  if (plan.stories.some(item => item.kind === 'image')) await mkdir(folder);
  const videos = [...plan.stories.filter(item => item.kind === 'video'), ...plan.reels];
  if (videos.length) await mkdir(path.join(stage, 'promotions'));
  for (const item of plan.stories.filter(item => item.kind === 'image')) {
    const ext = path.extname(item.file).toLowerCase();
    const file = path.join(stage, 'media', item.id + ext);
    const media = await probe(file);
    if (/^\.jpe?g$/.test(ext) && media.video?.codec_name === 'mjpeg' && media.bytes <= 4_000_000) {
      item.parts = [{ path: 'media/' + item.id + ext }];
    } else {
      const name = item.id + '.jpg';
      const destination = path.join(folder, name);
      await run(ffmpeg, ['-nostdin', '-v', 'error', '-i', file, '-frames:v', '1',
        '-vf', 'scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=1080:1920:(ow-iw)/2:(oh-ih)/2',
        '-map_metadata', '-1', '-q:v', '3', '-threads', '1', destination], { windowsHide: true });
      if ((await stat(destination)).size > 4_000_000) throw Error('Story image exceeds 4 MB for ' + item.id);
      item.parts = [{ path: 'stories/' + name }];
    }
    item.status = 'ready-for-review';
  }
  const prepared = new Map();
  for (const item of videos) {
    if (!prepared.has(item.id)) {
      const file = path.join(stage, 'media', item.id + path.extname(item.file).toLowerCase());
      const original = await probe(file);
      if (!(original.duration >= MIN_VIDEO_SECONDS) || Math.abs(item.duration - original.duration) > 1 || !original.video) {
        prepared.set(item.id, []);
      } else {
        prepared.set(item.id, await promotionParts(item, file, stage, original, encoding));
      }
    }
    item.parts = prepared.get(item.id);
    item.status = item.parts.length ? 'ready-for-review' : 'needs-video-review';
  }
}
