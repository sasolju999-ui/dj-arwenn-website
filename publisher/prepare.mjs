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
    if (typeof asset.file !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_. -]{0,180}\.(jpg|jpeg|png|webp|mp4|mov|m4v|webm)$/i.test(asset.file) || asset.file.includes("..") || !/^[a-f0-9]{64}$/.test(asset.sha256 || "")) throw Error("Invalid approved asset metadata");
    if (hashes.has(asset.sha256)) throw Error("Duplicate approved content: " + asset.id);
    hashes.add(asset.sha256);
    if (!Array.isArray(asset.targets) || !asset.targets.length || new Set(asset.targets).size !== asset.targets.length || asset.targets.some(t => !["facebook","story","reel","gallery"].includes(t))) throw Error("Invalid approval targets");
    const video = /\.(mp4|mov|m4v|webm)$/i.test(asset.file);
    if (video && !(Number.isFinite(asset.duration) && asset.duration > 0)) throw Error("Missing video duration");
    if (!video && asset.targets.includes("reel")) throw Error("Reels require video");
    const item = {id:asset.id,file:asset.file,sha256:asset.sha256,kind:video?"video":"image",duration:video?asset.duration:null};
    if (asset.targets.includes("facebook")) facebook.push(item);
    const promotion = { ...item, audioAllowed: video && asset.audioAllowed === true,
      status: video ? "needs-promotion-render" : "ready-for-review" };
    if (asset.targets.includes("story")) stories.push({ ...promotion });
    if (asset.targets.includes("reel")) reels.push({ ...promotion });
    if (asset.targets.includes("gallery")) gallery.push(item);
  }
  return {version:1,eventId:event.eventId,facebook:{mode:"manual-profile-then-share-page",caption:event.caption,assets:facebook,posts:facebook.length?1:0},stories,reels,gallery,excluded,status:"prepared-not-published"};
}

async function digest(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

function previewPage(plan) {
  const escape = value => String(value).replace(/[&<>"']/g, char =>
    ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[char]);
  function section(title, items, originals = false) {
    if (!items.length) return "";
    const cards = items.map(item => {
      const source = "media/" + item.id + path.extname(item.file).toLowerCase();
      const parts = originals ? [{ path: source, length: item.duration }] : item.parts ?? [];
      return '<article><h3>' + escape(item.file) + '</h3>' + (parts.length ? parts.map(part => {
        const url = escape(part.path);
        const media = item.kind === "video" ? '<video controls preload="none" src="' + url + '"></video>'
          : '<img loading="lazy" src="' + url + '" alt="' + escape(item.file) + '">';
        const details = part.length ? ' · ' + part.length + ' s' : '';
        return media + '<p><a href="' + url + '">Odpri datoteko</a>' + details + '</p>';
      }).join("") : '<p>Čaka na pripravo ali pregled vira.</p>') + '</article>';
    }).join("");
    return '<section><h2>' + title + '</h2><div class="items">' + cards + '</div></section>';
  }
  return '<!doctype html><html lang="sl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src file:; media-src file:; style-src \'unsafe-inline\'">' +
    '<title>DJ Arwenn – predogled paketa</title><style>body{margin:2rem auto;max-width:62rem;padding:0 1rem;' +
    'background:#191719;color:#fff4ed;font:16px/1.5 system-ui}a{color:#ffb6a2}pre{white-space:pre-wrap}' +
    '.items{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,16rem),1fr));gap:1rem}' +
    'article{padding:1rem;border:1px solid #736367;border-radius:.5rem}h3{overflow-wrap:anywhere}' +
    'video,img{width:100%;max-height:24rem;object-fit:contain}</style><main><h1>Predogled paketa ' +
    escape(plan.eventId) + '</h1><p>Pred načrtovanjem preveri celotne odseke, logotip, zvok, prisotnost otrok in dovoljenja.</p>' +
    '<h2>Besedilo objave</h2><pre>' + escape(plan.facebook.caption) + '</pre>' +
    section("Glavna Facebook objava", plan.facebook.assets, true) + section("Storyji", plan.stories) +
    section("Reelsi", plan.reels) + section("Celotni mediji za galerijo", plan.gallery, true) + '</main></html>';
}

export async function prepare(manifest, source, output, { social = false, encoding } = {}) {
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
    if (social) await prepareSocial(plan, stage, encoding);
    await writeFile(path.join(stage,"caption.txt"),plan.facebook.caption+"\n","utf8");
    await writeFile(path.join(stage,"plan.json"),JSON.stringify(plan,null,2)+"\n","utf8");
    await writeFile(path.join(stage,"preview.html"),previewPage(plan),"utf8");
    await writeFile(path.join(stage,"NEXT.txt"),"Private output. Open Facebook profile, select facebook/ files in order, paste caption.txt, schedule once. After publication share to DJ Arwenn Page. Story/Reel entries are plans only; do not duplicate existing Metricool entries. Record actual post links separately. No publication has occurred.\n","utf8");
    await rename(stage,destination);
    return {eventId:plan.eventId,facebookPosts:plan.facebook.posts,facebookAssets:plan.facebook.assets.length,stories:plan.stories.length,storySplitNeeded:plan.stories.filter(s=>s.status==="needs-promotion-render").length,reels:plan.reels.length,gallery:plan.gallery.length,status:plan.status};
  } finally { await rm(stage,{recursive:true,force:true}); }
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const [manifest,source,output,mode,...extra]=process.argv.slice(2);
  if(!manifest||!source||!output||extra.length||(mode&&mode!=="--social")){console.error("Usage: node publisher/prepare.mjs manifest.json private-source private-output [--social]");process.exitCode=2;}
  else try{ console.log(JSON.stringify(await prepare(manifest,source,output,{social:mode==="--social"}),null,2)); } catch(e){console.error(e.message);process.exitCode=1;}
}
