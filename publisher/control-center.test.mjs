import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {prepareControlCenter} from './control-center.mjs';

test('a Control Center job renders existing Publisher candidates from an unchanged MOV',
  {skip:['ffmpeg','ffprobe'].some(binary=>spawnSync(binary,['-version']).status!==0)},async()=>{
    const root=await mkdtemp(path.join(tmpdir(),'arwenn-center-'));
    try {
      const source=path.join(root,'originals');
      await mkdir(source);
      const id='12345678-1234-1234-1234-123456789012';
      const file=id+'.mov';
      execFileSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=c=red:s=160x90:r=30',
        '-t','3.5','-c:v','libx264',path.join(source,file)]);
      const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
      const sha256=hash(await readFile(path.join(source,file)));
      const manifest=path.join(root,'intake.json');
      await writeFile(manifest,JSON.stringify({version:1,mode:'review-candidates',eventId:'2026-12-05-local',
        caption:'Zasebni tehnični preizkus',assets:[{id,file,sha256}]}));
      const output=path.join(root,'output');
      const outcome=await prepareControlCenter(manifest,source,output);
      assert.equal(outcome.status,'prepared-not-published');
      const plan=JSON.parse(await readFile(path.join(output,'plan.json'),'utf8'));
      assert.equal(plan.facebook.posts,0);
      assert.deepEqual(plan.gallery,[]);
      assert.deepEqual(plan.stories[0].parts,plan.reels[0].parts);
      assert.equal(plan.stories[0].parts[0].audio,false);
      assert.equal(hash(await readFile(path.join(output,'media',file))),sha256);
      assert.equal(hash(await readFile(path.join(source,file))),sha256);
      await assert.rejects(prepareControlCenter(manifest,source,output),/Output exists/);
    } finally {await rm(root,{force:true,recursive:true});}
  });
