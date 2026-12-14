import {ffmpeg} from './studio-tools.mjs';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {availableParallelism,constants,setPriority,tmpdir} from 'node:os';
import path from 'node:path';
import {promisify} from 'node:util';
import {prepareControlCenter} from './control-center.mjs';
import {runnerSettings} from './studio-runner.mjs';
import {testNvenc} from './story-media.mjs';

const run=promisify(execFile);
const [input,resultFile,...options]=process.argv.slice(2);
if(!input||!resultFile||options.some(option=>!['--nvenc','--headroom'].includes(option))) throw Error('Uporaba: node publisher/studio-benchmark.mjs zasebni-posnetek.mp4 rezultat.json [--nvenc] [--headroom]');
const {threads,filterThreads}=runnerSettings('Gaming');
const priority=process.platform==='win32'?'BelowNormal':'current';
if(process.platform==='win32') setPriority(0,constants.priority.PRIORITY_BELOW_NORMAL);
const headroom=options.includes('--headroom');
const ext=path.extname(input).toLowerCase();
if(!['.mp4','.mov','.webm','.m4v'].includes(ext)) throw Error('Izberi podprt video.');
const root=await mkdtemp(path.join(tmpdir(),'arwenn-benchmark-'));
try {
  const id='12345678-1234-1234-1234-123456789012';
  const name=id+ext;
  const originals=path.join(root,'originals');
  await mkdir(originals);
  const local=path.join(originals,name);
  await copyFile(input,local);
  const sha256=createHash('sha256').update(await readFile(local)).digest('hex');
  const manifest=path.join(root,'intake.json');
  await writeFile(manifest,JSON.stringify({version:1,mode:'review-candidates',eventId:'benchmark',
    caption:'Lokalni preizkus',assets:[{id,file:name,sha256,audioAllowed:true}]}));
  const nvencRequested=options.includes('--nvenc');
  const hasNvenc=nvencRequested?await testNvenc():null;
  const results=[];
  for(const encoder of ['libx264',...(hasNvenc?['h264_nvenc']:[])]) {
    const destination=path.join(root,encoder);
    const used=[];
    const started=Date.now();
    await prepareControlCenter(manifest,originals,destination,{encoder,threads,filterThreads,limitDecode:true,allowCpuFallback:false,onEncode:name=>used.push(name)});
    const finished=Date.now();
    const plan=JSON.parse(await readFile(path.join(destination,'plan.json'),'utf8'));
    const parts=await Promise.all((plan.stories[0]?.parts??[]).map(async part=>({
      ...part,bytes:(await stat(path.join(destination,part.path))).size
    })));
    results.push({encoder,used,started,finished,seconds:(finished-started)/1000,parts});
  }
  const comparison=[];
  if(results[1]?.used.length&&results[1].used.every(encoder=>encoder==='h264_nvenc')) {
    const previews=path.join(path.dirname(resultFile),path.basename(resultFile,'.json')+'-previews');
    await mkdir(previews);
    for(const part of results[0].parts) {
      const name=path.basename(part.path);
      for(const row of results)await copyFile(path.join(root,row.encoder,part.path),path.join(previews,row.encoder+'-'+name));
      const {stderr}=await run(ffmpeg,['-nostdin','-hide_banner','-i',path.join(root,'h264_nvenc',part.path),
        '-i',path.join(root,'libx264',part.path),'-lavfi','ssim','-an','-f','null','-'],
      {windowsHide:true,timeout:120_000});
      comparison.push({part:part.path.split('/').at(-1),ssimVsCpu:Number(stderr.match(/All:([\d.]+)/)?.[1])||null});
    }
  }
  await writeFile(resultFile,JSON.stringify({availableThreads:availableParallelism(),profile:{name:'Gaming',threads,filterThreads,priority,headroom},nvencRequested,hasNvenc,results,comparison},null,2));
} finally { await rm(root,{recursive:true,force:true}); }
