import {ffprobe} from './studio-tools.mjs';
import {execFile} from 'node:child_process';
import {lstat, mkdtemp, readFile, realpath, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {prepare} from './prepare.mjs';

const run = promisify(execFile);
const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const eventPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const videoTypes = new Set(['mp4','mov','m4v','webm']);
const supportedTypes = new Set(['jpg','jpeg','png','webp',...videoTypes]);

export async function prepareControlCenter(manifest, originals, destination, encoding) {
  const request = JSON.parse((await readFile(manifest,'utf8')).replace(/^\uFEFF/,''));
  if (!request || request.version !== 1 || request.mode !== 'review-candidates' ||
      !eventPattern.test(request.eventId || '') || typeof request.caption !== 'string' ||
      !request.caption.trim() || request.caption.length > 16192 || !Array.isArray(request.assets) ||
      !request.assets.length || request.assets.length > 500) throw Error('Neveljaven paket Control Centra.');
  const source = await realpath(originals);
  const assets = [];
  for (const asset of request.assets) {
    const id = typeof asset?.id === 'string' ? asset.id : '';
    const ext = typeof asset?.file === 'string' ? path.extname(asset.file).toLowerCase().slice(1) : '';
    if (!idPattern.test(id) || !supportedTypes.has(ext) || asset.file !== id+'.'+ext ||
        !/^[a-f0-9]{64}$/.test(asset.sha256 || '')) throw Error('Neveljaven izvirnik v paketu.');
    const file = path.join(source,asset.file);
    const stat = await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink()) throw Error('Izvirnik mora biti običajna datoteka.');
    const video = videoTypes.has(ext);
    let duration = null;
    if (video) {
      const {stdout} = await run(ffprobe,['-v','error','-select_streams','v:0','-show_entries',
        'format=duration:stream=codec_type','-of','json',file],{windowsHide:true});
      const metadata = JSON.parse(stdout);
      duration = Number(metadata.format?.duration);
      if (!metadata.streams?.some(stream=>stream.codec_type==='video') || !Number.isFinite(duration) || duration<=0) {
        throw Error('Video nima potrjenega trajanja: '+asset.file);
      }
    }
    assets.push({id,file:asset.file,sha256:asset.sha256,approved:true,duration,
      targets:video?['story','reel']:['story'],audioAllowed:video&&asset.audioAllowed===true});
  }
  const temp = await mkdtemp(path.join(tmpdir(),'arwenn-intake-'));
  try {
    const enriched = path.join(temp,'manifest.json');
    await writeFile(enriched,JSON.stringify({eventId:request.eventId,caption:request.caption,assets}));
    return await prepare(enriched,source,destination,{social:true,encoding});
  } finally { await rm(temp,{recursive:true,force:true}); }
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [manifest,originals,destination,...extra] = process.argv.slice(2);
  if (!manifest || !originals || !destination || extra.length) {
    console.error('Uporaba: node publisher/control-center.mjs intake.json izvirniki rezultat');
    process.exitCode = 2;
  } else {
    try { console.log(JSON.stringify(await prepareControlCenter(manifest,originals,destination),null,2)); }
    catch (error) { console.error(error.message);process.exitCode=1; }
  }
}
