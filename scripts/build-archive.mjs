/** Deterministic GitHub Pages build. Read-only original exports are source of truth.
 * Derived indexes are published but are never committed back to Git.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {assemble, unwrapImports, normalizeSource} from '../assets/parser.js';
import {createCatalog} from '../assets/catalog.js';
import {enrichItemMetadata} from './resolve-item-metadata.mjs';
import {emptyWarcraftLogs} from '../assets/warcraftlogs-data.js';
import {readPlusOneArchive} from '../assets/archive-reader.js';
import {selectArchiveSources} from '../assets/archive-imports.js';
const repo=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=path.join(repo,'raid-exports');
const dist=path.join(repo,'dist');
const LIMIT_FILE=32*1024*1024; // per upload safeguard; not a 500-session archive cap
const LIMIT_COMBINED=900*1024*1024; // safeguard below Pages' 1 GB publication limit
const MAX_OUTPUT=950*1024*1024;
async function gather(root){
 const out=[];
 async function walk(p){for(const ent of await fs.readdir(p,{withFileTypes:true})){
   const full=path.join(p,ent.name);
   if(ent.isSymbolicLink())throw Error(`Symlinks prohibited in raid-exports: ${full}`);
   if(ent.isDirectory())await walk(full);
   else if(ent.isFile() && /\.(json|lua)$/i.test(ent.name))out.push(full);
 }}
 await walk(root);return out.sort();
}
function recognized(v){
 if(!v||typeof v!=='object'||Array.isArray(v))return false;
 if(/^plusone/i.test(String(v.schema||v.format||'')))return true;
 if(['sessions','raidSessions','archivedSessions','raidHistory','completedSessions','sessionHistory'].some(k=>Array.isArray(v[k])&&v[k].length))return true;
 if(['sessionID','sessionId','sessionName','raidName','raidZone','raidInstance'].some(k=>v[k]!=null))return true;
 if(['loot','lootHistory','awards','drops','entries','lootEntries'].some(k=>Array.isArray(v[k])&&v[k].length))return true;
 return false;
}
// Fail the build if the entry HTML or a static JavaScript import points to an
// asset we forgot to publish. This catches silent blank-screen regressions.
async function verifyPublishedAssets(root){
 const html=await fs.readFile(path.join(root,'index.html'),'utf8');
 const entryAssets=[...html.matchAll(/\b(?:href|src)=[\"'](assets\/[^\\"'?#]+)[\"']/g)].map(m=>m[1]);
 const visited=new Set();
 async function check(relative){
  const full=path.resolve(root,relative);
  if(!full.startsWith(root+path.sep))throw Error('Invalid published asset path: '+relative);
  let contents;
  try{contents=await fs.readFile(full,'utf8');}
  catch(e){if(e.code==='ENOENT')throw Error('Missing published asset: '+relative);throw e;}
  if(!relative.endsWith('.js')||visited.has(relative))return;
  visited.add(relative);
  const imports=contents.matchAll(/(?:^|\n)\s*(?:import|export)\s+(?:[^'\";]*?\s+from\s*)?[\"'](\.[^\\"']+)[\"']/g);
  for(const match of imports){
   const dependency=path.posix.normalize(path.posix.join(path.posix.dirname(relative),match[1]));
   await check(dependency);
  }
 }
 for(const asset of entryAssets)await check(asset);
}
export async function build(){
 await fs.mkdir(dir,{recursive:true});
 const paths=await gather(dir); const seen=new Set(), sources=[],archiveRecords=[];let duplicates=0,bytes=0,archiveFiles=0;
 for(const file of paths){
  const rel=path.relative(dir,file).replaceAll(path.sep,'/');const stat=await fs.stat(file);
  if(stat.size>LIMIT_FILE)throw Error(`${rel}: file exceeds 32 MiB upload safeguard`);
  bytes+=stat.size;if(bytes>LIMIT_COMBINED)throw Error('Exports exceed the 900 MiB safeguard; review archive size before deployment.');
  const fileText=await fs.readFile(file,'utf8');
  if(/\.lua$/i.test(file)){
   archiveFiles++;
   try{
    const rows=readPlusOneArchive(fileText);
    for(const row of rows)archiveRecords.push({...row,sourceName:rel});
   }catch(e){throw Error(`${rel}: invalid PlusOneArchive.lua (${e.message})`);}
   continue;
  }
  let raw;try{raw=JSON.parse(fileText);}catch(e){throw Error(`${rel}: invalid JSON (${e.message})`);}
  let imports;try{imports=unwrapImports(raw,rel);}catch(e){throw Error(`${rel}: not a PlusOne export (${e.message})`);}
  if(!imports.length)throw Error(`${rel}: archive contains no sources`);
  for(const source of imports){
   if(!recognized(source.payload))throw Error(`${rel}: not a recognizable PlusOne raid export`);
   let sessions;try{sessions=normalizeSource(source);}catch(e){throw Error(`${rel}: invalid raid session (${e.message})`);}
   if(!sessions.length||sessions.every(s=>!(s.entries.length||s.softRes.length||s.players.length||['sessionId','sessionID','sessionName','raidName','raidZone','raidInstance','instance'].some(k=>s.raw?.[k]!=null))))
    throw Error(`${rel}: no recognizable raid session records`);
   if(seen.has(source.id)){duplicates++;continue;}
   seen.add(source.id);sources.push(source);
  }
 }
 let overrides={};
 const overrideFile=path.join(repo,'data','item-overrides.json');
 try{overrides=JSON.parse(await fs.readFile(overrideFile,'utf8'));if(!overrides||typeof overrides!=='object'||Array.isArray(overrides))throw Error('Expected object');}
 catch(e){if(e.code!=='ENOENT')throw Error(`data/item-overrides.json: ${e.message}`);}
 let authoritativeSources;
 try{authoritativeSources=selectArchiveSources(archiveRecords);}
 catch(e){throw Error('Cumulative PlusOne archive: '+e.message);}
 const data=assemble(sources,{authoritativeSources});
 const generatedAt=new Date().toISOString();
 let catalog=createCatalog(data,{generatedAt,overrides});
 let metadataDiagnostics=null;
 if(process.env.ABYSS_RESOLVE_ITEMS==='1'){
  // Resolve the same item ID once for the entire archive. Preserve explicit
  // site overrides and the original JSON history unchanged.
  const missing=catalog.itemIndex.filter(item=>Number.isSafeInteger(item.id)&&item.id>0&&(!item.icon&&!item.iconUrl||item.quality===null));
  const outcome=await enrichItemMetadata(missing,{
   cacheFile:path.join(repo,'.cache','forever-item-metadata-v1.json'),
   log:message=>console.log(message)
  });
  metadataDiagnostics={requested:outcome.requested,iconLookups:outcome.resolvedIcon,qualityLookups:outcome.resolvedQuality};
  const found={};
  for(const [id,item] of outcome.metadata){
   found[id]={icon:item.icon,iconUrl:item.iconUrl,quality:item.quality,name:item.name};
  }
  overrides={...found,...overrides};
  catalog=createCatalog(data,{generatedAt,overrides});
 }
 // Validate and create candidate output before replacing the previous build.
 const temp=path.join(repo,'dist-next');await fs.rm(temp,{recursive:true,force:true});
 const write=async(relative,object)=>{const dest=path.join(temp,relative);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,JSON.stringify(object)+'\n');};
 await fs.mkdir(path.join(temp,'assets'),{recursive:true});
 await fs.copyFile(path.join(repo,'index.html'),path.join(temp,'index.html'));
  try { await fs.copyFile(path.join(repo,'404.html'),path.join(temp,'404.html')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
 // Keep the published asset list in sync with the browser's module graph.
 for(const asset of ['site.js','site.css','catalog.js','parser.js','archive-reader.js','archive-imports.js','item-metadata.js','warcraftlogs-data.js','warcraftlogs-view.js','combat-lab.js','combat-analytics.js','character-portraits.js','enchant-names.js','abyss-crest.svg','abyss-theme.css','combat-lab.css','character-portraits.css','character-silhouette.svg'])await fs.copyFile(path.join(repo,'assets',asset),path.join(temp,'assets',asset));
 await verifyPublishedAssets(temp);
 await fs.writeFile(path.join(temp,'.nojekyll'),'');
 // Raw exports remain in raid-exports within Git. Do not duplicate them into the public site.
 // Legacy PlusOne web-archive-v1 inputs are still recognized by unwrapImports.
 await write('data/manifest.json',catalog.manifest);
 await write('data/overview.json',catalog.overview);
 await write('data/characters/index.json',catalog.characterIndex);
 await write('data/items/index.json',catalog.itemIndex);
 await write('data/rolls/overview.json',catalog.rollReport);
 // The public site always has a safe, valid combat-data endpoint even before OAuth is configured.
 await write('data/warcraftlogs.json',emptyWarcraftLogs('needs_guild'));
 await write('data/sessions/index.json',catalog.sessIndex);
 for(const p of catalog.characters)await write(`data/characters/${p.id}.json`,p);
 for(const s of catalog.sessionRecords)await write(`data/sessions/${s.id}.json`,s);
 for(const it of catalog.itemRecords)await write(`data/items/${it.slug}.json`,it);
 const unresolved=catalog.itemIndex.filter(i=>!String(i.icon||'').trim());
 await write('data/diagnostics.json',{generatedAt,sourceFiles:paths.length,sources:sources.length,originalBytes:bytes,
   publishedCharacters:catalog.characters.length,publishedSessions:catalog.sessIndex.length,distinctItems:catalog.itemIndex.length,
   cumulativeLuaFiles:archiveFiles,selectedArchiveSessions:authoritativeSources.length,
   missingExportedIconSlugs:unresolved.length,missingIconExamples:unresolved.slice(0,50).map(i=>({id:i.id,name:i.name})),
   metadataResolution:metadataDiagnostics,missingQuality:catalog.itemIndex.filter(i=>i.quality===null).length,
   note:'Missing icon slug does not guarantee Wowhead cannot render an icon at runtime; provider support must be browser-verified.'});
 let total=0;async function sizeWalk(p){for(const e of await fs.readdir(p,{withFileTypes:true})){const f=path.join(p,e.name);if(e.isDirectory())await sizeWalk(f);else total+=(await fs.stat(f)).size;}}await sizeWalk(temp);
 if(total>MAX_OUTPUT){await fs.rm(temp,{recursive:true,force:true});throw Error(`Generated data ${total} bytes exceeds safety threshold. Split published data before deploying.`);}
 await fs.rm(dist,{recursive:true,force:true});await fs.rename(temp,dist);
 console.log(`PASS: ${paths.length} export file(s), ${sources.length} distinct JSON source(s), ${archiveFiles} Lua archive file(s), ${authoritativeSources.length} authoritative archive session(s), ${duplicates} duplicate(s) skipped`);
 console.log(`PASS: ${data.sessions.length} raid session(s), ${data.entries.length} awards, ${data.players.length} raider(s), ${data.sessions.reduce((n,s)=>n+s.softRes.length,0)} soft-reserve slots`);
 console.log(`PASS: ${catalog.characters.length} indexed characters, ${catalog.itemIndex.length} distinct items, ${unresolved.filter(i=>!i.iconUrl).length} without icon assets, ${catalog.itemIndex.filter(i=>i.quality===null).length} without rarity`);
 console.log(`PASS: site output ${Math.round(total/1024)} KiB written to ${dist}`);
 return {sources:sources.length,sessions:catalog.sessIndex.length,characters:catalog.characters.length,items:catalog.itemIndex.length};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))try{await build();}catch(e){console.error('BUILD FAILED:',e.message);process.exitCode=1;}
