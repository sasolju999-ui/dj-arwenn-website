import {ffmpeg, ffprobe} from './studio-tools.mjs';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {createReadStream,createWriteStream,existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import {constants as osConstants,setPriority,tmpdir} from 'node:os';
import path from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {prepareControlCenter} from './control-center.mjs';
import {testNvenc} from './story-media.mjs';

const run=promisify(execFile);
const allowed=/\.(?:jpg|jpeg|png|webp|mp4|mov|m4v|webm)$/i;
const trustedOrigin='https://arwenn-scout-center.delovni-pros-7543.chatgpt.site';
const probeKeys='format=duration:stream=codec_name,codec_type,width,height';

async function hash(file) {
  const sha=createHash('sha256');
  for await(const data of createReadStream(file)) sha.update(data);
  return sha.digest('hex');
}

async function probe(file) {
  const {stdout}=await run(ffprobe,['-v','error','-show_entries',probeKeys,'-of','json',file],
    {windowsHide:true,timeout:30_000});
  const result=JSON.parse(stdout);
  const video=result.streams.find(stream=>stream.codec_type==='video');
  if(!video||!video.width||!video.height) throw Error('Izvirnik nima berljive slike.');
  return {width:video.width,height:video.height,codec:video.codec_name,
    audioCodec:result.streams.find(stream=>stream.codec_type==='audio')?.codec_name??null,
    duration:Number(result.format?.duration)||null};
}

export async function inspectMedia(file,video,limitDecode=false) {
  const meta=await probe(file);
  const stride=Math.max(1,Math.min(10,Math.floor((meta.duration??1)/5)));
  const args=['-nostdin','-v','error',...(limitDecode?['-threads','1','-filter_threads','1']:[]),'-i',file,'-an','-vf',(video?'fps=1/'+stride+',':'')+'scale=48:32,format=gray',
    '-frames:v',video?'12':'1','-threads','1','-f','rawvideo','pipe:1'];
  const {stdout}=await run(ffmpeg,args,{windowsHide:true,encoding:'buffer',timeout:90_000});
  let brightness=0,edge=0,count=0;
  for(let i=0;i<stdout.length;i++){
    brightness+=stdout[i];
    if(i%48){edge+=Math.abs(stdout[i]-stdout[i-1]);count++;}
  }
  return {...meta,duration:video?meta.duration:null,
    meanBrightness:stdout.length?Math.round(brightness/stdout.length*10)/10:null,
    sharpnessProxy:count?Math.round(edge/count*10)/10:null};
}

async function preparePhoto(file,destination,limitDecode) {
  await run(ffmpeg,['-nostdin','-v','error',...(limitDecode?['-threads','1','-filter_threads','1']:[]),'-i',file,'-frames:v','1',
    '-vf',"scale='min(iw,2400)':'min(ih,2400)':force_original_aspect_ratio=decrease,eq=contrast=1.025:saturation=1.015,unsharp=5:5:0.23:5:5:0",
    '-map_metadata','-1','-q:v','2','-threads','1',destination],{windowsHide:true,timeout:90_000});
}

function createClient(siteToken,runnerKey) {
  if(typeof siteToken!=='string'||siteToken.length<25||typeof runnerKey!=='string'||runnerKey.length<40) {
    throw Error('Manjkata zaščitena konfiguracija Site in namenski ključ izvajalca.');
  }
  const route=trustedOrigin+'/api/control/review/studio/runner';
  const base={'OAI-Sites-Authorization':'Bearer '+siteToken,'X-Arwenn-Runner-Key':runnerKey};
  return async function request(method,job,{body,headers={},part}={}) {
    const query=new URLSearchParams();
    if(job) query.set('job',job.id);
    if(part) query.set('part',String(part));
    const result=await fetch(route+(query.size?'?'+query:''),{method,redirect:'error',signal:AbortSignal.timeout(method==='GET'?600_000:90_000),
      headers:{...base,...(job?{'X-Arwenn-Lease':job.lease}:{}),...headers},body,
      ...(body&&typeof body!=='string'?{duplex:'half'}:{})});
    if(!result.ok) throw Error('Center je zavrnil zahtevo ('+result.status+').');
    return result;
  };
}

export async function processJob(job,request,encoding) {
  if(!job||!/^[a-f0-9-]{36}$/.test(job.id)||!allowed.test(job.source?.name??'')||
    !/^[a-f0-9]{64}$/.test(job.source.sha256??'')||!Number.isInteger(job.source.bytes)||
    job.source.bytes<1||job.source.bytes>600*1024*1024) throw Error('Neveljaven izvirnik.');
  const root=await mkdtemp(path.join(tmpdir(),'arwenn-studio-'));
  const signal=async (action,values={})=>request('POST',job,{
    headers:{'Content-Type':'application/json'},body:JSON.stringify({action,...values})
  });
  let beat;
  let progress=0;
  try {
    beat=setInterval(()=>{void signal('progress',{progress}).catch(()=>{});},25_000);
    const originals=path.join(root,'originals');
    await mkdir(originals);
    const ext=path.extname(job.source.name).toLowerCase();
    const item=job.id+ext;
    const input=path.join(originals,item);
    const response=await request('GET',job);
    const sizeHeader=response.headers.get('x-arwenn-source-bytes')??response.headers.get('content-length');
    if(!response.body||(sizeHeader!==null&&Number(sizeHeader)!==job.source.bytes)) throw Error('Velikost izvirnika se ne ujema.');
    let received=0;
    const limit=new Transform({transform(chunk,_encoding,callback){
      received+=chunk.length;
      if(received>job.source.bytes) callback(Error('Velikost izvirnika se ne ujema.'));
      else callback(null,chunk);
    }});
    await pipeline(Readable.fromWeb(response.body),limit,createWriteStream(input,{flags:'wx'}));
    if((await stat(input)).size!==job.source.bytes||await hash(input)!==job.source.sha256) throw Error('SHA-256 izvirnika se ne ujema.');
    progress=25;
    await signal('progress',{progress});
    const video=job.source.mime.startsWith('video/');
    const summary=await inspectMedia(input,video,encoding?.limitDecode);
    const outputs=[];
    const recipe=job.recipe;
    const variants=recipe?.logo==='both'||(recipe?.logo==='auto'&&recipe.purpose==='story-reel')
      ? [false,true] : [recipe?recipe.logo==='with'||(recipe.logo==='auto'&&['reel','promotion'].includes(recipe.purpose)):video];
    if(job.mode==='render'&&video){
      const cutStart=recipe?.cutStart??0;
      if(!Number.isFinite(cutStart)||cutStart<0||summary.duration-cutStart<3) throw Error('Rez mora pustiti vsaj tri sekunde posnetka.');
      const probeFile=path.join(root,'intake.json');
      await writeFile(probeFile,JSON.stringify({version:1,mode:'review-candidates',eventId:'studio-'+job.id,
        caption:'Zasebna montaža za pregled',assets:[{id:job.id,file:item,sha256:job.source.sha256,audioAllowed:job.audioAllowed===true}]}));
      for(const [index,logo] of variants.entries()) {
        const out=path.join(root,'result-'+index);
        await prepareControlCenter(probeFile,originals,out,{...encoding,cutStart,logo});
        const plan=JSON.parse(await readFile(path.join(out,'plan.json'),'utf8'));
        const parts=plan.stories[0]?.parts??[];
        if(parts.length!==(summary.duration-cutStart>=45?2:1)) throw Error('Publisher ni potrdil vseh zahtevanih odsekov.');
        for(const part of parts){
          if(!/^promotions\/[a-f0-9-]+\.mp4$/.test(part.path)) throw Error('Neveljaven rezultat Publisherja.');
          outputs.push({file:path.join(out,part.path),format:'mp4',audioVerified:part.audio,logo:part.logo});
        }
      }
    } else if(job.mode==='render'){
      const photo=path.join(root,'review.jpg');
      await preparePhoto(input,photo,encoding?.limitDecode);
      for(const logo of variants) {
        const destination=path.join(root,'review-logo.jpg');
        if(logo) await run(ffmpeg,['-nostdin','-v','error','-i',photo,'-i',
          fileURLToPath(new URL('../assets/dj-arwenn-logo-transparent.png',import.meta.url)),
          '-filter_complex_threads','1','-filter_complex','[1:v][0:v]scale2ref=w=main_w*0.13:h=ow/mdar[mark][base];[base][mark]overlay=(W-w)/2:H-h-max(16\\,H*0.06)',
          '-frames:v','1','-map_metadata','-1','-q:v','2','-threads','1',destination],{windowsHide:true,timeout:90_000});
        outputs.push({file:logo?destination:photo,format:'jpg',logo:logo?'photo':'none'});
      }
    }
    progress=70;
    await signal('progress',{progress});
    for(const [index,output] of outputs.entries()){
      const meta=await probe(output.file);
      const {size}=await stat(output.file);
      await request('PUT',job,{part:index+1,body:createReadStream(output.file),headers:{
        'Content-Length':String(size),'X-Arwenn-Output-Bytes':String(size),'X-SHA256':await hash(output.file),'X-Format':output.format,
        'X-Duration':String(output.format==='mp4'?meta.duration:0),'X-Width':String(meta.width),'X-Height':String(meta.height),
        'X-Video-Codec':meta.codec,'X-Audio-Codec':meta.audioCodec??'',
        'X-Arwenn-Audio-Verified':output.audioVerified?'1':'0','X-Arwenn-Logo':output.logo??'none'
      }});
      progress=75+Math.floor((index+1)*20/outputs.length);
      await signal('progress',{progress});
    }
    await signal('complete',{analysis:summary});
  }catch(error){
    const reason=error instanceof Error&&!/command failed|\/tmp\/|[A-Z]:\\/i.test(error.message)?
      error.message.split('\n')[0].slice(0,180):'FFmpeg ali FFprobe ni mogel dokončati opravila.';
    await signal(error?.code==='ARWENN_GPU_BUSY'?'defer':'failed',{reason}).catch(()=>{});
    throw Error(reason);
  }finally{
    clearInterval(beat);
    await rm(root,{recursive:true,force:true});
  }
}

export function runnerSettings(text,processList='') {
  const selected=['Pause','Gaming','Balanced','Turbo'].find(candidate=>candidate.toLowerCase()===text.trim().toLowerCase())??'Balanced';
  const playing=/(^|[\r\n])"(?:lotroclient(?:64)?|lotroclient_awesomium)\.exe",/im.test(processList);
  const mode=playing&&selected!=='Pause'?'Gaming':selected;
  return {mode,paused:mode==='Pause',threads:mode==='Turbo'?4:mode==='Gaming'?1:2,filterThreads:mode==='Turbo'?2:1};
}

export function hasVramHeadroom(freeMib, waiting) {
  return Number.isInteger(freeMib) && freeMib >= (waiting ? 512 : 384);
}

async function freeVram() {
  const legacy=path.join(process.env.ProgramFiles??'C:/Program Files','NVIDIA Corporation','NVSMI','nvidia-smi.exe');
  const executable=existsSync(legacy)?legacy:'nvidia-smi.exe';
  try {
    const {stdout}=await run(executable,['--id=0','--query-gpu=memory.free','--format=csv,noheader,nounits'],
      {windowsHide:true,timeout:3000});
    return /^\d+$/.test(stdout.trim())?Number(stdout.trim()):null;
  } catch { return null; }
}

async function processList() {
  return process.platform==='win32'?(await run('tasklist.exe',['/FO','CSV','/NH'],
    {windowsHide:true,timeout:8000})).stdout:'';
}

async function main() {
  const request=createClient(process.env.ARWENN_SITES_SERVICE_TOKEN,process.env.ARWENN_STUDIO_RUNNER_KEY);
  await run(ffmpeg,['-version'],{windowsHide:true,timeout:10000});
  await run(ffprobe,['-version'],{windowsHide:true,timeout:10000});
  if(process.platform==='win32') setPriority(0,osConstants.priority.PRIORITY_BELOW_NORMAL);
  const allowNvenc=process.env.ARWENN_ENABLE_NVENC==='1';
  let nvenc=allowNvenc&&await testNvenc();
  if(allowNvenc) console.log(nvenc?'NVENC hardware smoke test passed.':'NVENC unavailable at startup.');
  let waiting=false;
  const modeFile=process.env.ARWENN_STUDIO_MODE_FILE;
  for(;;){
    try{
      const mode=modeFile?await readFile(modeFile,'utf8').catch(error=>{
        if(error.code==='ENOENT') return 'Balanced';
        throw error;
      }):'Balanced';
      const gaming=runnerSettings('Balanced',await processList()).mode==='Gaming';
      const settings=runnerSettings(gaming&&mode.trim().toLowerCase()!=='pause'?'Gaming':mode);
      if(settings.paused) {await delay(15_000);continue;}
      const gpuReady=!gaming||!allowNvenc||hasVramHeadroom(await freeVram(),waiting);
      if (allowNvenc&&!nvenc&&gpuReady) nvenc=await testNvenc();
      if (allowNvenc && gaming && (!nvenc || !gpuReady)) {
        if (!waiting) console.log('LOTRO: opravila čakajo na razpoložljiv NVENC in VRAM.');
        waiting=true;
        // Update the connection timestamp without leasing an item when the GPU is busy.
        await request('POST',null,{headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'idle'})});
        await delay(15_000);
        continue;
      }
      waiting=false;
      const response=await request('POST',null,{headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'claim',recipeVersion:1})});
      const {job}=await response.json();
      if(job) {
        const start=performance.now();
        const encoders=new Set();
        const waitForGpu=async (recovering=false)=>{
          const deadline=Date.now()+10*60_000;
          if (recovering) await delay(15_000);
          while (runnerSettings('Balanced',await processList()).mode==='Gaming') {
            if (hasVramHeadroom(await freeVram(),recovering)) return;
            if (Date.now()>=deadline) {
              const error=Error('LOTRO: premalo prostega VRAM za montažo.');
              error.code='ARWENN_GPU_BUSY';
              throw error;
            }
            recovering=true;
            await delay(15_000);
          }
        };
        await processJob(job,request,{...settings,limitDecode:settings.mode==='Gaming',
          encoder:nvenc?'h264_nvenc':'libx264',allowCpuFallback:async()=>runnerSettings('Balanced',await processList()).mode!=='Gaming',
          waitForGpu:allowNvenc?waitForGpu:undefined,onEncode:name=>encoders.add(name)});
        console.log(JSON.stringify({job:job.id,mode:settings.mode,seconds:Math.round((performance.now()-start)/100)/10,encoders:[...encoders]}));
      }
    }catch(error){console.error(error instanceof Error?error.message:'Izvajalec je izgubil povezavo.');}
    await delay(15_000);
  }
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await main();}
  catch(error){console.error(error instanceof Error?error.message:'Izvajalec se ni zagnal.');process.exitCode=1;}
}
