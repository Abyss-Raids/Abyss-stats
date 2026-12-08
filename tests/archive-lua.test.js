import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,cpSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {readPlusOneArchive,chooseArchiveRevisions} from '../assets/archive-reader.js';
import {selectArchiveSources} from '../assets/archive-imports.js';
import {assemble,makeSource,unwrapImports} from '../assets/parser.js';
import {createCatalog} from '../assets/catalog.js';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const escapeLua=s=>'"'+String(s).replaceAll('\\','\\\\').replaceAll('"','\\"').replaceAll('\n','\\n').replaceAll('\r','\\r')+'"';
function payload(id,awardCount=1,player='Healos'){
 const entries=Array.from({length:awardCount},(_,i)=>({
  entryId:'award-'+i,recipient:player,itemID:10001+i,itemLink:'|cff0070dd|Hitem:'+(10001+i)+':1887:0:0|h[Équipement '+i+']|h|r'
 }));
 const gear=Array.from({length:19},(_,i)=>i===3?{slot:4,empty:true}:{
  slot:i+1,empty:false,itemID:10001+i,iconFileID:123456,itemQuality:3,enchantID:i===0?1887:0,
  itemLink:'|cff0070dd|Hitem:'+(10001+i)+':'+(i===0?1887:0)+':0:0|h[Équipement]|h|r'
 });
 return {schema:'PlusOneRaidHistory-7',addonVersion:'0.4.6-alpha',protocolVersion:5,
  session:{id,sessionId:id,endedAt:1796740000,startedAt:1796739000,
   name:'SYNTHETIC TEST '+id,sessionName:'SYNTHETIC TEST '+id,
   administrative:false,awards:entries,rollEvents:[{roundId:'round',rolls:[{player,value:null,category:'Pass'}]}],
   roster:{[player.toLowerCase()]:{name:player,class:'PALADIN'}},
   gearSnapshots:{[player.toLowerCase()]:{player,playerGUID:'Player-TEST-'+id,slotCount:19,slots:gear}}
  }
 };
}
function makeLua(rows=[],lastUpdated=1796740001){
 let body='';
 for(const {sessionId,updatedAt,payload:entry} of rows){
  const json=JSON.stringify(entry).replaceAll('|','\\u007c');
  const chunks=[];
  for(let i=0;i<json.length;i+=2200)chunks.push(json.slice(i,i+2200));
  const encoded=chunks.map((c,i)=>'['+(i+1)+']='+escapeLua(c)+',').join('');
  body+='['+escapeLua(sessionId)+']={updatedAt='+updatedAt+',byteLength='+Buffer.byteLength(json)+',chunks={'+encoded+'}},';
 }
 return 'PlusOneArchiveDB = { schema="PlusOneArchive-1",rotationCutoff=0,lastUpdatedAt='+lastUpdated+',sessions={'+body+'} }\n';
}
const row=(id,revision,count)=>({sessionId:id,updatedAt:revision,payload:payload(id,count)});
const selected=rows=>selectArchiveSources(rows);
const archiveData=(legacy=[],rows=[])=>assemble(legacy,{authoritativeSources:selected(rows)});
function fixtureRoot(){
 const d=mkdtempSync(join(tmpdir(),'plusone-lua-test-'));
 cpSync(join(root,'index.html'),join(d,'index.html'));
 for(const p of ['assets','scripts'])cpSync(join(root,p),join(d,p),{recursive:true});
 mkdirSync(join(d,'raid-exports'));
 return d;
}
function runBuild(dir){
 try{return {ok:true,out:execFileSync(process.execPath,['scripts/build-archive.mjs'],{cwd:dir,encoding:'utf8'})};}
 catch(e){return {ok:false,out:String(e.stderr||e.message)};}
}
const manifest=dir=>JSON.parse(readFileSync(join(dir,'dist/data/manifest.json'),'utf8'));

test('restricted Lua parser round-trips multi-chunk UTF-8 and \u007c JSON item hyperlinks',()=>{
 const text=makeLua([row('test-20',1,49),row('test-40',2,50)]);
 const parsed=readPlusOneArchive(text);
 assert.equal(parsed.length,2);
 assert.equal(parsed[0].payload.session.awards.length,49);
 assert.equal(parsed[1].payload.session.awards.length,50);
 assert.equal(parsed[0].payload.session.awards[0].itemLink.includes('Équipement'),true);
 const catalog=createCatalog(archiveData([],parsed));
 assert.equal(catalog.sessIndex.length,2);
 assert.ok(catalog.characters.length>=1);
 assert.ok(catalog.characters[0].gearHistory.some(g=>g.gear.slots[0].item.enchantID===1887));
 assert.equal(catalog.rollReport.summary.numericRolls,0);
});

test('same archive twice and highest revision selection do not double-count sessions',()=>{
 const current=row('test-20',19,1),old=row('test-20',18,2),other=row('test-40',15,1);
 assert.equal(chooseArchiveRevisions([old,current,other,old,current]).length,2);
 assert.equal(archiveData([], [old,current,current,other]).sessions.length,2);
 assert.equal(archiveData([], [old,current,current,other]).entries.length,2);
 assert.throws(()=>chooseArchiveRevisions([current,{...current,payload:payload('test-20',2)}]),/Conflicting archive revisions/);
});

test('a corrected archive session overrides old JSON without restoring removed awards',()=>{
 const old=payload('test-20',2),unrelated=payload('test-other',1);
 const wrapped={schema:'PlusOneRaidHistory-7',sessions:[old.session,unrelated.session]};
 const legacy=unwrapImports(wrapped,'multi-legacy.json');
 const result=archiveData(legacy,[row('test-20',6,1)]);
 assert.equal(result.sessions.length,2);
 assert.equal(result.entries.length,2);
 const corrected=result.sessions.find(x=>x.rawId==='test-20');
 assert.equal(corrected.entries.length,1);
 assert.equal(result.sessions.find(x=>x.rawId==='test-other').entries.length,1);
});

test('legacy duplicate JSON records retain original union behavior without archive authority',()=>{
 const first=payload('test-20',1),next=payload('test-20',2);
 assert.equal(archiveData([makeSource(first,'first.json'),makeSource(next,'second.json')]).entries.length,2);
});

test('empty Lua archive is valid and does not introduce synthetic raiders',()=>{
 const text=makeLua([]);
 assert.deepEqual(readPlusOneArchive(text),[]);
 assert.equal(archiveData([],readPlusOneArchive(text)).sessions.length,0);
 const dir=fixtureRoot();
 writeFileSync(join(dir,'raid-exports','PlusOneArchive.lua'),text);
 const result=runBuild(dir);
 assert.ok(result.ok,result.out);
 assert.equal(manifest(dir).counts.sessions,0);
 assert.equal(existsSync(join(dir,'dist','raid-exports')),false);
 assert.equal(existsSync(join(dir,'dist','assets','archive-reader.js')),true);
});

test('publisher accepts Lua and JSON together and obeys authoritative corrections',()=>{
 const dir=fixtureRoot();
 writeFileSync(join(dir,'raid-exports','legacy.json'),JSON.stringify(payload('test-20',2)));
 writeFileSync(join(dir,'raid-exports','PlusOneArchive.lua'),makeLua([row('test-20',10,1),row('test-40',9,1)]));
 let result=runBuild(dir);
 assert.ok(result.ok,result.out);
 assert.equal(manifest(dir).counts.sessions,2);
 assert.equal(JSON.parse(readFileSync(join(dir,'dist/data/overview.json'),'utf8')).counts.awards,2);
 writeFileSync(join(dir,'raid-exports','PlusOneArchive-copy.LUA'),makeLua([row('test-20',10,1),row('test-40',9,1)]));
 result=runBuild(dir);
 assert.ok(result.ok,result.out);
 assert.equal(manifest(dir).counts.sessions,2);
});

test('malformed Lua or executable tail aborts deployment preserving prior published files',()=>{
 const dir=fixtureRoot();
 writeFileSync(join(dir,'raid-exports','PlusOneArchive.lua'),makeLua([row('test-20',10,1)]));
 assert.ok(runBuild(dir).ok);
 const before=readFileSync(join(dir,'dist/data/manifest.json'),'utf8');
 writeFileSync(join(dir,'raid-exports','PlusOneArchive.lua'),makeLua([row('test-20',10,1)])+'print("oops")');
 const r=runBuild(dir);
 assert.equal(r.ok,false);
 assert.match(r.out,/PlusOneArchive\.lua.*Unexpected trailing data/);
 assert.equal(readFileSync(join(dir,'dist/data/manifest.json'),'utf8'),before);
});
test('strict Lua archive rejects unsupported schemas, bad lengths and mismatched IDs',()=>{
 const good=makeLua([row('test-20',10,1)]);
 assert.throws(()=>readPlusOneArchive(good.replace('PlusOneArchive-1','PlusOneArchive-2')));
 assert.throws(()=>readPlusOneArchive(good.replace(/byteLength=\d+/, 'byteLength=1')),/Length mismatch/);
 assert.throws(()=>readPlusOneArchive(good.replace('test-20', 'different-id')),/Invalid session envelope/);
 assert.throws(()=>readPlusOneArchive(good.replace('PlusOneArchiveDB', 'os.execute("oops")')));
 assert.throws(()=>readPlusOneArchive(good.replace('[1]=','[2]=')),/Missing chunk|Duplicate table key/);
});

test('file upload UI accepts Lua and the preview applies authoritative archive selection',()=>{
 const site=readFileSync(join(root,'assets/site.js'),'utf8');
 const html=readFileSync(join(root,'index.html'),'utf8');
 assert.match(site,/readPlusOneArchive\(text\)/);
 assert.match(site,/assemble\(imports,\{authoritativeSources\}\)/);
 assert.match(html,/accept="\.json,\.lua/);
});
