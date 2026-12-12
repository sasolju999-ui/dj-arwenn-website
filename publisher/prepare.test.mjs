import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { buildPlan, prepare } from "./prepare.mjs";

const hash = data => createHash("sha256").update(data).digest("hex");
const photo = { id:"photo", file:"photo.jpg", sha256:hash("photo"), approved:true, targets:["facebook","story","gallery"] };
const video = { id:"video", file:"video.mp4", sha256:hash("video"), approved:true, duration:150, targets:["facebook","story","gallery"] };
const event = { eventId:"sample-event", caption:"Test only", assets:[photo,video,{id:"private",approved:false}] };

test("one mixed Facebook package, pending promotion and private exclusion", () => {
  const p=buildPlan(event);
  assert.equal(p.facebook.posts,1);
  assert.deepEqual(p.facebook.assets.map(x=>x.id),["photo","video"]);
  assert.equal(p.stories[1].status,"needs-promotion-render");
  assert.deepEqual(p.excluded,["private"]);
  assert.equal(p.gallery.length,2);
  assert.equal(p.status,"prepared-not-published");
});
test("reject duplicate bytes, traversal, missing video duration and photo Reel", () => {
  for(const item of [{...video,sha256:photo.sha256},{...video,file:"../bad.mp4"},{...video,duration:null},{...photo,id:"other",sha256:hash("other"),targets:["reel"]}])
    assert.throws(()=>buildPlan({...event,assets:[photo,item]}));
});
async function fixture(t) {
  const root=await mkdtemp(path.join(tmpdir(),"arwenn-publisher-"));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source=path.join(root,"source"), out=path.join(root,"out"), manifest=path.join(root,"event.json");
  await mkdir(source);
  await writeFile(path.join(source,"photo.jpg"),"photo");
  await writeFile(path.join(source,"video.mp4"),"video");
  await writeFile(path.join(source,"private.jpg"),"not approved");
  await writeFile(manifest,JSON.stringify(event));
  return {root,source,out,manifest};
}
test("copies exact approved bytes, preserves order and refuses overwrite",async t=>{
  const {source,out,manifest}=await fixture(t);
  const p=await prepare(manifest,source,out);
  assert.equal(p.facebookAssets,2);
  assert.deepEqual((await readdir(path.join(out,"facebook"))).sort(),["001-photo.jpg","002-video.mp4"]);
  assert.equal(await readFile(path.join(out,"facebook","002-video.mp4"),"utf8"),"video");
  assert.deepEqual((await readdir(path.join(out,"media"))).sort(),["photo.jpg","video.mp4"]);
  assert.equal(await readFile(path.join(out,"caption.txt"),"utf8"),"Test only\n");
  assert.match(await readFile(path.join(out,"preview.html"),"utf8"), /Glavna Facebook objava/);
  await assert.rejects(prepare(manifest,source,out),/exists/);
});
test("hash mismatch fails closed without final output",async t=>{
  const {root,source,out,manifest}=await fixture(t);
  await writeFile(path.join(source,"video.mp4"),"changed");
  await assert.rejects(prepare(manifest,source,out),/SHA-256 mismatch/);
  assert.deepEqual((await readdir(root)).sort(),["event.json","source"]);
});
test("reject output inside source folder",async t=>{
  const {source,manifest}=await fixture(t);
  await assert.rejects(prepare(manifest,source,path.join(source,"out")),/outside/);
});
