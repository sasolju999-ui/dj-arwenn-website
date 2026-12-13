import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {processJob,runnerSettings} from './studio-runner.mjs';

const mediaToolsAvailable=['ffmpeg','ffprobe'].every(tool=>spawnSync(tool,['-version']).status===0);
const hash=data=>createHash('sha256').update(data).digest('hex');
const id='12345678-1234-1234-1234-123456789012';

async function fixture(t,video) {
  const root=await mkdtemp(path.join(tmpdir(),'arwenn-test-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const name=video?'short.mp4':'photo.jpg';
  const file=path.join(root,name);
  execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','color=blue:s=160x90:r=30',
    ...(video?['-t','4','-c:v','libx264']:['-frames:v','1']),'-threads','1',file]);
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
