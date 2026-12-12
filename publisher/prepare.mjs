// DJ Arwenn Content Publisher V1: offline staging only. Node.js 20+.
import { readFile, mkdir, mkdtemp, copyFile, link, writeFile, realpath, lstat, rename, rm } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { prepareSocial } from "./story-media.mjs";
export function buildPlan(event) {
  const validId = x => typeof x === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(x);
  if (!event || !validId(event.eventId) || typeof event.caption !== "string" || !event.caption.trim() || !Array.isArray(event.assets)) throw Error("Invalid event manifest");
  const seen = new Set(), hashes = new Set(), facebook = [], stories = [], reels = [], gallery = [], excluded = [];
  for (const asset of event.assets) {
    if (!asset || !validId(asset.id) || seen.has(asset.id)) throw Error("Missing/duplicate asset ID");
    seen.add(asset.id);
    if (asset.approved !== true) { excluded.push(asset.id); continue; }
    if (typeof asset.file !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_. -]{0,180}\.(jpg|jpeg|png|webp|mp4)$/i.test(asset.file) || asset.file.includes("..") || !/^[a-f0-9]{64}$/.test(asset.sha256 || "")) throw Error("Invalid approved asset metadata");
    if (hashes.has(asset.sha256)) throw Error("Duplicate approved content: " + asset.id);
    hashes.add(asset.sha256);
    if (!Array.isArray(asset.targets) || !asset.targets.length || new Set(asset.targets).size !== asset.targets.length || asset.targets.some(t => !["facebook","story","reel","gallery"].includes(t))) throw Error("Invalid approval targets");
    const video = /\.mp4$/i.test(asset.file);
    if (video && !(Number.isFinite(asset.duration) && asset.duration > 0)) throw Error("Missing video duration");
    if (!video && asset.targets.includes("reel")) throw Error("Reels require video");
    const item = {id:asset.id,file:asset.file,sha256:asset.sha256,kind:video?"video":"image",duration:video?asset.duration:null};
    if (asset.targets.includes("facebook")) facebook.push(item);
    if (asset.targets.includes("story")) stories.push({...item,status:video&&asset.duration>60?"needs-splitting":"ready-for-review"});
    if (asset.targets.includes("reel")) reels.push(item);
    if (asset.targets.includes("gallery")) gallery.push(item);
  }
  return {version:1,eventId:event.eventId,facebook:{mode:"manual-profile-then-share-page",caption:event.caption,assets:facebook,posts:facebook.length?1:0},stories,reels,gallery,excluded,status:"prepared-not-published"};
}

async function digest(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export async function prepare(manifest, source, output, { social = false } = {}) {
  const plan = buildPlan(JSON.parse(await readFile(manifest, "utf8")));
  const sourceRoot = await realpath(source);
  const out = path.resolve(output);
  const parent = await realpath(path.dirname(out));
  const destination = path.join(parent, path.basename(out));
  const repo = await realpath(path.join(path.dirname(fileURLToPath(import.meta.url)), ".."));
  const nested = (root, child) => {
    const rel = path.relative(root, child);
    return rel === "" || (!rel.startsWith(".."+path.sep) && rel !== ".." && !path.isAbsolute(rel));
  };
  if (nested(repo,destination) || nested(sourceRoot,destination)) throw Error("Output must be outside repository and source");
  try { await lstat(destination); throw Error("Output exists; will not overwrite"); } catch (e) { if(e.code !== "ENOENT") throw e; }
  const stage = await mkdtemp(path.join(parent,".publisher-"));
  try {
    await mkdir(path.join(stage,"media"));
    const assets = new Map([...plan.facebook.assets,...plan.stories,...plan.reels,...plan.gallery].map(a=>[a.id,a]));
    for (const item of assets.values()) {
      const file = path.join(sourceRoot,item.file);
      const stat = await lstat(file);
      if(!stat.isFile() || stat.isSymbolicLink() || !nested(sourceRoot,await realpath(file))) throw Error("Unsafe source: "+item.id);
      const name = item.id+path.extname(item.file).toLowerCase();
      const dest = path.join(stage,"media",name);
      await copyFile(file,dest);
      if(await digest(dest)!==item.sha256) throw Error("SHA-256 mismatch: "+item.id);
    }
    await mkdir(path.join(stage,"facebook"));
    for (const [i,item] of plan.facebook.assets.entries()) {
      const ext=path.extname(item.file).toLowerCase();
      const sourceFile = path.join(stage, "media", item.id + ext);
      const target = path.join(stage, "facebook", String(i + 1).padStart(3, "0") + "-" + item.id + ext);
      try { await link(sourceFile, target); }
      catch (error) {
        if (!["EPERM", "ENOTSUP", "EXDEV", "ENOSYS", "EACCES", "EINVAL"].includes(error.code)) throw error;
        await copyFile(sourceFile, target);
      }
    }
    if (social) await prepareSocial(plan, stage);
    await writeFile(path.join(stage,"caption.txt"),plan.facebook.caption+"\n","utf8");
    await writeFile(path.join(stage,"plan.json"),JSON.stringify(plan,null,2)+"\n","utf8");
    await writeFile(path.join(stage,"NEXT.txt"),"Private output. Open Facebook profile, select facebook/ files in order, paste caption.txt, schedule once. After publication share to DJ Arwenn Page. Story/Reel entries are plans only; do not duplicate existing Metricool entries. Record actual post links separately. No publication has occurred.\n","utf8");
    await rename(stage,destination);
    return {eventId:plan.eventId,facebookPosts:plan.facebook.posts,facebookAssets:plan.facebook.assets.length,stories:plan.stories.length,storySplitNeeded:plan.stories.filter(s=>s.status==="needs-splitting").length,reels:plan.reels.length,gallery:plan.gallery.length,status:plan.status};
  } finally { await rm(stage,{recursive:true,force:true}); }
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [manifest,source,output,mode,...extra]=process.argv.slice(2);
  if(!manifest||!source||!output||extra.length||(mode&&mode!=="--social")){console.error("Usage: node publisher/prepare.mjs manifest.json private-source private-output [--social]");process.exitCode=2;}
  else try{ console.log(JSON.stringify(await prepare(manifest,source,output,{social:mode==="--social"}),null,2)); } catch(e){console.error(e.message);process.exitCode=1;}
}
