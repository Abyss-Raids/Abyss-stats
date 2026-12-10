import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildWarcraftLogsView,emptyWarcraftLogs,normalizeWclTable,normalizePlayerRoles,reportUrl} from '../assets/warcraftlogs-data.js';
import {normalizeFightStats,syncWarcraftLogs,makeGraphClient} from '../scripts/sync-warcraft-logs.mjs';
const reportCode='AbCdEFGH1234567';
const start=Date.parse('2026-12-09T05:30:00Z');
function catalog(){
 return {
  characters:[
   {id:'healos',name:'Healos Animosity',class:'PALADIN'},
   {id:'bun',name:'Bun Bun',class:'WARRIOR'},
   {id:'arc',name:'Arcanet',class:'MAGE'}
  ],
  sessionRecords:[{
   id:'session-xyz',originalId:'raid-0909',name:'Hyjal Summit',
   start:'2026-12-09T05:00:00Z',end:'2026-12-09T08:00:00Z',
   members:[{id:'healos'},{id:'bun'},{id:'arc'}]
  }]
 };
}
function report(){
 const players=[
  {id:1,name:'Healos Animosity',server:'Normal',subType:'Paladin',role:'healer',totalDamage:1200,totalHealing:70000},
  {id:2,name:'Bun Bun',server:'Normal',subType:'Warrior',role:'tank',totalDamage:15000,totalHealing:0},
  {id:3,name:'Arcanet',server:'Normal',subType:'Mage',role:'damage',totalDamage:100000,totalHealing:0}
 ];
 return {code:reportCode,title:'Abyss raid night',startTime:start,endTime:start+7200000,
  zone:{name:'Hyjal Summit'},guild:{id:999,name:'Abyss'},
  fights:[
   {id:7,name:'First Boss',encounterID:4001,difficulty:3,size:10,kill:true,startTime:1000,endTime:101000,players},
   {id:8,name:'Second Boss',encounterID:4002,difficulty:3,size:10,kill:false,startTime:102000,endTime:162000,players}
  ]};
}
const config={guildId:999,serverSlug:'normal',guildName:'Abyss',reportCodes:[]};
test('role-aware averages come only from successful boss kills and preserve size',()=>{
 const data=buildWarcraftLogsView(catalog(),[report()],config);
 assert.equal(data.status,'ready');assert.equal(data.overview.reports,1);
 assert.equal(data.overview.kills,1);assert.equal(data.overview.wipes,1);
 assert.equal(data.overview.linkedCharacters,3);
 assert.equal(data.sessions.length,1);assert.equal(data.sessions[0].id,'session-xyz');
 const heal=data.characters.find(c=>c.id==='healos');
 assert.equal(heal.primaryRole,'healer');assert.equal(heal.avgHps,700);
 assert.equal(heal.bosses[0].kills,1);assert.equal(heal.bosses[0].size,10);
 assert.equal(data.characters.find(c=>c.id==='arc').avgDps,1000);
 assert.equal(data.characters.find(c=>c.id==='bun').primaryRole,'tank');
 assert.equal(data.characters.find(c=>c.id==='healos').fights[0].sessionId,'session-xyz');
});
test('never automatically link reports from a different guild or unverified guild',()=>{
 assert.equal(buildWarcraftLogsView(catalog(),[{...report(),guild:{id:1000}}],config).overview.reports,0);
 assert.equal(buildWarcraftLogsView(catalog(),[{...report(),guild:null}],config).overview.reports,0);
 assert.equal(buildWarcraftLogsView(catalog(),[report()],{...config,guildId:null,reportCodes:[]}).overview.reports,0);
});
test('manually verified report needs multiple roster overlaps and no name-only collisions',()=>{
 assert.equal(buildWarcraftLogsView(catalog(),[{...report(),guild:null}],{...config,guildId:null,reportCodes:[reportCode]}).overview.reports,1);
 const duplicate=catalog();duplicate.characters.push({id:'other-healos',name:'Healos Animosity',class:'PALADIN'});
 const data=buildWarcraftLogsView(duplicate,[report()],config);
 assert.equal(data.characters.some(c=>c.id==='healos'||c.id==='other-healos'),false);
 assert.equal(data.overview.linkedCharacters,2);
 const mismatched=report();mismatched.fights[0].players[1].server='PVP';
 assert.equal(buildWarcraftLogsView(catalog(),[mismatched],config).overview.linkedCharacters,2);
});
test('manual session links resolve by stable originalId, not a guessed time match',()=>{
 const unrelated=report();unrelated.startTime=Date.parse('2026-12-01T05:00:00Z');
 const view=buildWarcraftLogsView(catalog(),[unrelated],{...config,sessionLinks:{[reportCode]:'raid-0909'}});
 assert.equal(view.sessions[0].id,'session-xyz');
 assert.throws(()=>buildWarcraftLogsView(catalog(),[unrelated],{...config,sessionLinks:{[reportCode]:'wrong-id'}}),/Unknown manual session ID/);
});
test('table normalization and roles preserve source actor IDs, not fabricated rankings',()=>{
 const data=normalizeWclTable({data:{entries:[{id:1,name:'Healos Animosity',total:70000,activeTime:90000}]}});
 assert.equal(data[0].total,70000);
 const roles=normalizePlayerRoles({data:{playerDetails:{healers:[{id:1}],tanks:[{id:2}],dps:[]}}});
 assert.equal(roles.get(1).role,'healer');assert.equal(roles.get(2).role,'tank');
 const combined=normalizeFightStats({id:7},{
  reportData:{report:{damage:{data:{entries:[{id:2,total:15000}]}},
    healing:{data:{entries:[{id:1,total:70000}]}},
    details:{data:{playerDetails:{healers:[{id:1}],tanks:[{id:2}]}}}}}
 },[{id:1,name:'Healos Animosity',server:'Normal',subType:'Paladin',type:'Player'},
     {id:2,name:'Bun Bun',server:'Normal',subType:'Warrior',type:'Player'}]);
 assert.equal(combined.players.length,2);
 assert.equal(combined.players[0].totalHealing,70000);assert.equal(combined.players[0].role,'healer');
 assert.equal(combined.players[1].totalDamage,15000);
});
test('safe report URL and disabled UI never invents combat data',()=>{
 assert.equal(reportUrl(reportCode),'https://forever.warcraftlogs.com/reports/'+reportCode);
 assert.equal(reportUrl('javascript:alert(1)'),'');
 const empty=emptyWarcraftLogs();
 assert.equal(empty.status,'not_configured');
 assert.deepEqual(empty.reports,[]);assert.deepEqual(empty.characters,[]);
});
function tempRoot(guildId=null){
 const d=mkdtempSync(path.join(tmpdir(),'abyss-wcl-'));
 mkdirSync(path.join(d,'data'));mkdirSync(path.join(d,'dist','data','characters'),{recursive:true});
 mkdirSync(path.join(d,'dist','data','sessions'),{recursive:true});
 writeFileSync(path.join(d,'data','warcraftlogs-config.json'),JSON.stringify({guildName:'Abyss',guildId,serverSlug:'normal',reportCodes:[]}));
 writeFileSync(path.join(d,'dist','data','characters','index.json'),JSON.stringify(catalog().characters));
 writeFileSync(path.join(d,'dist','data','sessions','index.json'),JSON.stringify(catalog().sessionRecords.map(s=>({id:s.id}))));
 writeFileSync(path.join(d,'dist','data','sessions','session-xyz.json'),JSON.stringify(catalog().sessionRecords[0]));
 return d;
}
test('without credentials writes a valid public empty-state summary, no web calls',async()=>{
 const baseDir=tempRoot();
 const fetchImpl=async()=>{throw Error('Should not call web without configuration')};
 const view=await syncWarcraftLogs({baseDir,env:{},fetchImpl,logger:()=>{}});
 assert.equal(view.status,'needs_guild');
 assert.equal(readFileSync(path.join(baseDir,'dist','data','warcraftlogs.json'),'utf8').includes('needs_guild'),true);
});
test('configured but missing client credentials remains safe for automatic deployment',async()=>{
 const baseDir=tempRoot(999);
 const view=await syncWarcraftLogs({baseDir,env:{},fetchImpl:async()=>{throw Error('Unexpected call')},logger:()=>{}});
 assert.equal(view.status,'needs_credentials');
});
test('mock WCL OAuth and GraphQL sync links public report without publishing secrets',async()=>{
 const baseDir=tempRoot(999);
 let requests=0;
 const fetchImpl=async(url,init)=>{
  requests++;
  if(url.includes('oauth/token'))return {ok:true,status:200,json:async()=>({access_token:'SECRET_TOKEN_MOCK'})};
  const {query,variables}=JSON.parse(init.body);
  if(query.includes('AbyssGuildReports'))return {ok:true,status:200,json:async()=>({data:{reportData:{reports:{
   data:[{code:reportCode,guild:{id:999}}],has_more_pages:false}}}})};
  if(query.includes('AbyssReport'))return {ok:true,status:200,json:async()=>({data:{reportData:{report:{
   ...report(),revision:1,visibility:'public',
   masterData:{actors:[
    {id:1,name:'Healos Animosity',server:'Normal',subType:'Paladin',type:'Player'},
    {id:2,name:'Bun Bun',server:'Normal',subType:'Warrior',type:'Player'},
    {id:3,name:'Arcanet',server:'Normal',subType:'Mage',type:'Player'}
   ]}
  }}}})};
  if(query.includes('AbyssFight'))return {ok:true,status:200,json:async()=>({data:{reportData:{report:{
   damage:{data:{entries:[{id:1,total:1200},{id:2,total:15000},{id:3,total:100000}]}},
   healing:{data:{entries:[{id:1,total:70000},{id:2,total:0},{id:3,total:0}]}},
   details:{data:{playerDetails:{healers:[{id:1}],tanks:[{id:2}],dps:[{id:3}]}}}
  }}}})};
  throw Error('Unknown query '+query.slice(0,90));
 };
 const view=await syncWarcraftLogs({baseDir,env:{WCL_CLIENT_ID:'TEST_ID',WCL_CLIENT_SECRET:'SECRET_TEST'},fetchImpl,logger:()=>{}});
 assert.equal(view.status,'ready');assert.equal(view.overview.reports,1);
 assert.equal(view.overview.linkedCharacters,3);assert.ok(requests>=4);
 const file=readFileSync(path.join(baseDir,'dist','data','warcraftlogs.json'),'utf8');
 assert.ok(!file.includes('SECRET_TOKEN_MOCK'));assert.ok(!file.includes('SECRET_TEST'));
 assert.equal(JSON.parse(file).characters.find(p=>p.id==='arc').avgDps,1000);
});
test('site includes complete WCL UI and static build publishes public data endpoint',()=>{
 const src=readFileSync(new URL('../assets/site.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 const build=readFileSync(new URL('../scripts/build-archive.mjs',import.meta.url),'utf8');
 assert.match(src,/renderCombatInsights/);assert.match(src,/renderCharacterPerformance/);
 assert.match(src,/renderSessionCombat/);assert.match(src,/data\/warcraftlogs\.json/);
 assert.match(html,/data-page="logs"/);
 assert.match(build,/warcraftlogs-view\.js/);assert.match(build,/warcraftlogs\.json/);
});
