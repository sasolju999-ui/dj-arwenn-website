import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {hasVramHeadroom,processJob,runnerSettings} from './studio-runner.mjs';

const mediaToolsAvailable=['ffmpeg','ffprobe'].every(tool=>spawnSync(tool,['-version']).status===0);
const hash=data=>createHash('sha256').update(data).digest('hex');
const id='12345678-1234-1234-1234-123456789012';

async function fixture(t,video,{tone,silence,bar}={}) {
  const root=await mkdtemp(path.join(tmpdir(),'arwenn-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const name=video?'short.mp4':'photo.jpg';
  const file=path.join(root,name);
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i',bar?'color=red:s=160x112:r=30':'color=blue:s=160x90:r=30',
    ...(tone||silence?['-f','lavfi','-i',tone?'sine=frequency=440:sample_rate=48000':'anullsrc=r=48000:cl=stereo','-c:a','aac']:[]),
    ...(bar?['-vf','pad=160:256:0:0']:[]),
    ...(video?['-t',tone||silence?'6':'4','-c:v','libx264']:['-frames:v','1']),'-threads','1',file]);
  const data=await readFile(file);
  const job={id,mode:'render',source:{name,mime:video?'video/mp4':'image/jpeg',sha256:hash(data),bytes:data.length}};
  const actions=[];
  const outputs=[];
  const request=async(method,received,options)=>{
    assert.equal(received,job);
    if(method==='GET') return new Response(data);
    if(method==='POST') {actions.push(JSON.parse(options.body));return;}
    const blocks=[];
    for await(const block of options.body) blocks.push(block);
    const output=Buffer.concat(blocks);
    assert.equal(hash(output),options.headers['X-SHA256']);
    assert.equal(output.length,Number(options.headers['Content-Length']));
    outputs.push({part:options.part,headers:options.headers});
  };
  return {job,request,outputs,actions};
}

test('Windows runner produces verified JPEG and H.264 candidates without publishing',
  {skip:!mediaToolsAvailable},async t=>{
    for(const video of [false,true]) {
      const {job,request,outputs,actions}=await fixture(t,video);
      await processJob(job,request);
      assert.equal(outputs.length,1);
      const {part,headers}=outputs[0];
      assert.equal(part,1);
      assert.equal(headers['X-Format'],video?'mp4':'jpg');
      assert.equal(headers['X-Video-Codec'],video?'h264':'mjpeg');
      assert.equal(headers['X-Audio-Codec'],'');
      assert.ok(Math.abs(Number(headers['X-Duration'])-(video?4:0))<0.15);
      assert.equal(actions.at(-1).action,'complete');
      assert.equal(typeof actions.at(-1).analysis.meanBrightness,'number');
    }
  });

test('SHA-256 mismatch prevents analysis and media upload',{skip:!mediaToolsAvailable},async t=>{
  const {job,request,outputs,actions}=await fixture(t,false);
  job.source.sha256='b'.repeat(64);
  await assert.rejects(processJob(job,request),/SHA-256/);
  assert.deepEqual(outputs,[]);
  assert.equal(actions.at(-1).action,'failed');
});

test('Gaming continues processing, LOTRO uses the light preset, and Pause stops acquisition',()=>{
  assert.deepEqual(runnerSettings('gaming'),{mode:'Gaming',paused:false,threads:1,filterThreads:1});
  const lotro='"lotroclient64.exe","42","Console",1,"567 K"';
  assert.deepEqual(runnerSettings('Turbo',lotro),runnerSettings('Gaming'));
  assert.equal(runnerSettings('Pause',lotro).paused,true);
  assert.equal(runnerSettings('Turbo').threads,4);
  assert.equal(runnerSettings('bad').threads,2);
});

test('VRAM guard requires more headroom to resume and waits on missing telemetry',()=>{
  assert.equal(hasVramHeadroom(null,false),false);
  assert.equal(hasVramHeadroom(383,false),false);
  assert.equal(hasVramHeadroom(384,false),true);
  assert.equal(hasVramHeadroom(450,true),false);
  assert.equal(hasVramHeadroom(512,true),true);
});

test('VRAM deferral does not upload outputs',{skip:!mediaToolsAvailable},async t=>{
  const {job,request,outputs,actions}=await fixture(t,true);
  const waitForGpu=async()=>{ throw Object.assign(Error('LOTRO: premalo prostega VRAM za montažo.'),{code:'ARWENN_GPU_BUSY'}); };
  await assert.rejects(processJob(job,request,{encoder:'h264_nvenc',waitForGpu}),/VRAM/);
  assert.deepEqual(outputs,[]);
  assert.equal(actions.at(-1).action,'defer');
});

test('one trimmed render yields plain and branded variants with verified sound and a black-bar logo',{skip:!mediaToolsAvailable},async t=>{
  const {job,request,outputs}=await fixture(t,true,{tone:true,bar:true});
  job.recipe={purpose:'story-reel',logo:'auto',cutStart:2};
  job.audioAllowed=true;
  await processJob(job,request,{threads:1,filterThreads:1});
  assert.deepEqual(outputs.map(x=>x.headers['X-Arwenn-Logo']),['none','bottom-bar']);
  assert.ok(outputs.every(x=>x.headers['X-Arwenn-Audio-Verified']==='1'));
  assert.ok(outputs.every(x=>Math.abs(Number(x.headers['X-Duration'])-4)<.15));
});

test('silent AAC fails with permission and is omitted without permission',{skip:!mediaToolsAvailable},async t=>{
  const {job,request,outputs,actions}=await fixture(t,true,{silence:true});
  job.recipe={purpose:'story',logo:'auto',cutStart:0};
  job.audioAllowed=true;
  await assert.rejects(processJob(job,request,{threads:1,filterThreads:1}),/neslišna/);
  assert.equal(outputs.length,0);
  assert.equal(actions.at(-1).action,'failed');
  job.audioAllowed=false;
  await processJob(job,request,{threads:1,filterThreads:1});
  assert.equal(outputs[0].headers['X-Audio-Codec'],'');
  assert.equal(outputs[0].headers['X-Arwenn-Logo'],'none');
});

test('promotion photos can have separate clean and branded JPEGs',{skip:!mediaToolsAvailable},async t=>{
  const {job,request,outputs}=await fixture(t,false);
  job.recipe={purpose:'promotion',logo:'both',cutStart:0};
  await processJob(job,request);
  assert.deepEqual(outputs.map(x=>x.headers['X-Arwenn-Logo']),['none','photo']);
  assert.notEqual(outputs[0].headers['X-SHA256'],outputs[1].headers['X-SHA256']);
});
