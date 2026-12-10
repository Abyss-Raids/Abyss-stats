import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {buildWarcraftLogsView,emptyWarcraftLogs,normalizeWclTable,normalizePlayerRoles,reportUrl} from '../assets/warcraftlogs-data.js';
import {normalizeFightStats,syncWarcraftLogs,makeGraphClient,parseGuildUrl,resolveGuildIdentity,discoverCodesByName} from '../scripts/sync-warcraft-logs.mjs';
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
test('configured but missing client credentials remains safe and visible in the Actions summary',async()=>{
 const baseDir=tempRoot(999),summaryFile=path.join(baseDir,'action-summary.md');
 const view=await syncWarcraftLogs({baseDir,env:{GITHUB_STEP_SUMMARY:summaryFile},fetchImpl:async()=>{throw Error('Unexpected call')},logger:()=>{}});
 assert.equal(view.status,'needs_credentials');
 const summary=readFileSync(summaryFile,'utf8');
 assert.match(summary,/Not connected: GitHub Actions credentials missing/);
 assert.match(summary,/This result is separate from the website deployment status/);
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

test('owner-provided Forever guild URL is accepted without guessing a numeric ID',()=>{
 assert.deepEqual(parseGuildUrl('https://forever.warcraftlogs.com/guild/us/normal/abyss'),{
  guildName:'Abyss',region:'US',serverSlug:'normal'
 });
 assert.deepEqual(parseGuildUrl('https://forever.warcraftlogs.com/guild/us/normal/abyss/'),{
  guildName:'Abyss',region:'US',serverSlug:'normal'
 });
 for(const url of [
  'https://classic.warcraftlogs.com/guild/us/normal/abyss',
  'https://forever.warcraftlogs.com/guild/us/pvp/abyss',
  'https://forever.warcraftlogs.com/guild/us/normal/another',
  'https://forever.warcraftlogs.com/guild/us/normal/abyss?preview=1',
  'javascript:alert(1)'
 ])assert.throws(()=>parseGuildUrl(url),/guild|Guild|Forever/);
});
test('authenticated Forever lookup verifies guild name, realm, region and optional pinned ID',async()=>{
 const expected={id:999,name:'Abyss',server:{slug:'normal',region:{slug:'US'}}};
 const result=await resolveGuildIdentity(async(query,vars)=>{
  assert.match(query,/guildData/);
  assert.deepEqual(vars,{name:'Abyss',serverSlug:'normal',serverRegion:'US'});
  return {guildData:{guild:expected}};
 },{guildName:'Abyss',serverSlug:'normal',region:'US'});
 assert.equal(result,999);
 for(const wrong of [
  {...expected,id:998},{...expected,name:'Another'},
  {...expected,server:{slug:'pvp',region:{slug:'US'}}},
  {...expected,server:{slug:'normal',region:{slug:'EU'}}}
 ]){
  const params={guildName:'Abyss',serverSlug:'normal',region:'US',guildId:wrong.id===998?999:null};
  await assert.rejects(()=>resolveGuildIdentity(async()=>({guildData:{guild:wrong}}),params),/identity|conflicts/);
 }
});
test('owner URL activates WCL guild discovery using the Forever GraphQL endpoint with no preknown ID',async()=>{
 const baseDir=tempRoot();
 const cfgPath=path.join(baseDir,'data','warcraftlogs-config.json');
 const cfg=JSON.parse(readFileSync(cfgPath,'utf8'));
 cfg.guildUrl='https://forever.warcraftlogs.com/guild/us/normal/abyss';
 writeFileSync(cfgPath,JSON.stringify(cfg));
 let calls=0,guildResolved=false;
 const fetchImpl=async(url,init)=>{
  if(url.includes('/oauth/token'))return {ok:true,status:200,json:async()=>({access_token:'MOCK_ACCESS_TOKEN'})};
  assert.equal(url,'https://www.warcraftlogs.com/api/v2/client');
  const {query,variables}=JSON.parse(init.body);calls++;
  if(query.includes('AbyssGuildIdentity')){
   guildResolved=true;
   assert.deepEqual(variables,{name:'Abyss',serverSlug:'normal',serverRegion:'US'});
   return {ok:true,status:200,json:async()=>({data:{guildData:{guild:{id:999,name:'Abyss',server:{slug:'normal',region:{slug:'US'}}}}}})};
  }
  if(query.includes('AbyssGuildReports')){
   assert.equal(variables.guildID,999);
   return {ok:true,status:200,json:async()=>({data:{reportData:{reports:{data:[],has_more_pages:false}}}})};
  }
  throw Error('Unexpected WCL GraphQL operation');
 };
 const view=await syncWarcraftLogs({baseDir,env:{WCL_CLIENT_ID:'MOCK_ID',WCL_CLIENT_SECRET:'MOCK_SECRET'},fetchImpl,logger:()=>{}});
 assert.equal(guildResolved,true);
 assert.equal(calls,2);
 assert.equal(view.status,'no_verified_reports');
 assert.equal(view.guild.id,999);
 const serialized=readFileSync(path.join(baseDir,'dist','data','warcraftlogs.json'),'utf8');
 assert.ok(!serialized.includes('MOCK_SECRET'));
 assert.ok(!serialized.includes('MOCK_ACCESS_TOKEN'));
});


test('verified guild name and realm fallback accepts matching public reports only',async()=>{
 const code1='AaBbCcDd1234',code2='BbCcDdEe5678';
 let pageCalls=0;
 const found=await discoverCodesByName(async(query,vars)=>{
  assert.match(query,/guildServerSlug/);
  assert.deepEqual({name:vars.guildName,slug:vars.serverSlug,region:vars.serverRegion},
   {name:'Abyss',slug:'normal',region:'US'});
  pageCalls++;
  return {reportData:{reports:{has_more_pages:false,data:[
   {code:code1,guild:{name:'Abyss',server:{slug:'normal',region:{slug:'US'}}}},
   {code:code2,guild:{name:'Abyss',server:{slug:'pvp',region:{slug:'US'}}}},
   {code:'CcDdEeFf9012',guild:{name:'Another',server:{slug:'normal',region:{slug:'US'}}}},
   {code:'DdEeFfGg0123',guild:{name:'Abyss',server:{slug:'normal',region:{slug:'EU'}}}}
  ]}}};
 },{guildName:'Abyss',serverSlug:'normal',region:'US'});
 assert.deepEqual(found,[code1]);assert.equal(pageCalls,1);
});

test('public guild not indexed does not masquerade as an API outage',async()=>{
 const baseDir=tempRoot();
 const cfgPath=path.join(baseDir,'data','warcraftlogs-config.json');
 const cfg=JSON.parse(readFileSync(cfgPath,'utf8'));
 cfg.guildUrl='https://forever.warcraftlogs.com/guild/us/normal/abyss';
 writeFileSync(cfgPath,JSON.stringify(cfg));
 const fetchImpl=async(url,init)=>{
  if(url==='https://www.warcraftlogs.com/oauth/token')return {ok:true,status:200,json:async()=>({access_token:'mock-www'})};
  if(url==='https://forever.warcraftlogs.com/oauth/token')return {ok:false,status:401,json:async()=>({})};
  const {query}=JSON.parse(init.body);
  assert.equal(url,'https://www.warcraftlogs.com/api/v2/client');
  if(query.includes('AbyssGuildIdentity'))return {ok:true,status:200,json:async()=>({data:{guildData:{guild:null}}})};
  if(query.includes('AbyssReportsByName'))return {ok:true,status:200,json:async()=>({data:{reportData:{reports:{data:[],has_more_pages:false}}}})};
  throw Error('Unexpected GraphQL operation');
 };
 const view=await syncWarcraftLogs({
  baseDir,env:{WCL_CLIENT_ID:'mock',WCL_CLIENT_SECRET:'mock'},
  fetchImpl,logger:()=>{}
 });
 assert.equal(view.status,'no_verified_reports');
 assert.equal(view.guild.url,cfg.guildUrl);
 assert.equal(view.overview.reports,0);
 assert.ok(view.warnings.some(w=>w.includes('No verified public')));
});

test('Forever host OAuth+GraphQL are paired if shared API has no Forever guild',async()=>{
 const baseDir=tempRoot();
 const cfgPath=path.join(baseDir,'data','warcraftlogs-config.json');
 const cfg=JSON.parse(readFileSync(cfgPath,'utf8'));
 cfg.guildUrl='https://forever.warcraftlogs.com/guild/us/normal/abyss';
 writeFileSync(cfgPath,JSON.stringify(cfg));
 const visited=[];
 const fetchImpl=async(url,init)=>{
  visited.push(url);
  if(url.endsWith('/oauth/token')){
   return {ok:true,status:200,json:async()=>({access_token:url.includes('forever.')?'forever-token':'main-token'})};
  }
  const {query,variables}=JSON.parse(init.body);
  const matched=String(url).startsWith('https://forever.warcraftlogs.com');
  if(matched)assert.equal(init.headers.Authorization,'Bearer forever-token');
  else assert.equal(init.headers.Authorization,'Bearer main-token');
  if(query.includes('AbyssGuildIdentity')){
   const guild=matched?{id:999,name:'Abyss',server:{slug:'normal',region:{slug:'US'}}}:null;
   return {ok:true,status:200,json:async()=>({data:{guildData:{guild}}})};
  }
  if(query.includes('AbyssReportsByName'))return {ok:true,status:200,json:async()=>({data:{reportData:{reports:{data:[],has_more_pages:false}}}})};
  if(query.includes('AbyssGuildReports')){
   assert.equal(variables.guildID,999);
   return {ok:true,status:200,json:async()=>({data:{reportData:{reports:{data:[],has_more_pages:false}}}})};
  }
  throw Error('Unexpected operation '+query);
 };
 const view=await syncWarcraftLogs({baseDir,env:{WCL_CLIENT_ID:'x',WCL_CLIENT_SECRET:'y'},fetchImpl,logger:()=>{}});
 assert.equal(view.status,'no_verified_reports');
 assert.equal(view.guild.id,999);
 assert.ok(visited.includes('https://forever.warcraftlogs.com/oauth/token'));
 assert.ok(visited.includes('https://forever.warcraftlogs.com/api/v2/client'));
});

test('Combat Insights displays useful official guild link when public reports are missing',()=>{
 const js=readFileSync(new URL('../assets/warcraftlogs-view.js',import.meta.url),'utf8');
 assert.match(js,/No public combat reports linked yet/);
 assert.match(js,/Open Abyss on Warcraft Logs/);
 assert.match(js,/associated with Abyss on US Normal/);
});


test('owner-provided public report is read by code BEFORE the broken Forever guild-name lookup',async()=>{
 const baseDir=tempRoot();
 const configPath=path.join(baseDir,'data','warcraftlogs-config.json');
 const cfg=JSON.parse(readFileSync(configPath,'utf8'));
 cfg.guildUrl='https://forever.warcraftlogs.com/guild/us/normal/abyss';
 cfg.reportCodes=['72a9PKdFLrQVpWzx'];
 writeFileSync(configPath,JSON.stringify(cfg));
 let directCalls=0,attemptedGuildName=false;
 const fetchImpl=async(url,init)=>{
  if(url.includes('oauth/token'))return {ok:true,status:200,json:async()=>({access_token:'MOCK_TOKEN'})};
  assert.equal(url,'https://www.warcraftlogs.com/api/v2/client');
  const {query,variables}=JSON.parse(init.body);
  if(query.includes('AbyssGuildIdentity')||query.includes('AbyssReportsByName')){
   attemptedGuildName=true;throw Error('Known broken name lookup called before direct report');
  }
  if(query.includes('AbyssReport')){
   directCalls++;
   assert.equal(variables.code,'72a9PKdFLrQVpWzx');
   return {ok:true,status:200,json:async()=>({data:{reportData:{report:{
    code:'72a9PKdFLrQVpWzx',revision:1,visibility:'public',
    title:'SYNTHETIC VERIFIED REPORT FIXTURE',
    startTime:start,endTime:start+3600000,zone:{name:'Hyjal Summit'},
    guild:null,
    fights:[{id:7,name:'Boss Test',encounterID:4001,difficulty:3,
     size:10,kill:true,startTime:0,endTime:100000}],
    masterData:{actors:[
     {id:1,name:'Healos Animosity',server:'Normal',subType:'Paladin',type:'Player'},
     {id:2,name:'Bun Bun',server:'Normal',subType:'Warrior',type:'Player'},
     {id:3,name:'Arcanet',server:'Normal',subType:'Mage',type:'Player'}]
    }
   }}}})};
  }
  if(query.includes('AbyssFight')){
   return {ok:true,status:200,json:async()=>({data:{reportData:{report:{
    damage:{data:{entries:[{id:1,total:1200},{id:2,total:15000},{id:3,total:100000}]}},
    healing:{data:{entries:[{id:1,total:70000}]}},
    details:{data:{playerDetails:{healers:[{id:1}],tanks:[{id:2}],dps:[{id:3}]}}}
   }}}})};
  }
  throw Error('Unexpected query: '+query.slice(0,110));
 };
 const view=await syncWarcraftLogs({
  baseDir,env:{WCL_CLIENT_ID:'test-id',WCL_CLIENT_SECRET:'test-secret'},
  fetchImpl,logger:()=>{}
 });
 assert.equal(attemptedGuildName,false,'The broken name index must not block owner-supplied public report');
 assert.equal(directCalls,1);
 assert.equal(view.status,'ready');
 assert.equal(view.overview.reports,1);
 assert.equal(view.overview.linkedCharacters,3);
 assert.equal(view.characters.find(c=>c.id==='arc').avgDps,1000);
 assert.equal(view.reports[0].code,'72a9PKdFLrQVpWzx');
});

test('a private or unavailable owner-supplied code is never published as combat performance',async()=>{
 const baseDir=tempRoot(),file=path.join(baseDir,'data','warcraftlogs-config.json');
 const cfg=JSON.parse(readFileSync(file,'utf8'));
 cfg.guildUrl='https://forever.warcraftlogs.com/guild/us/normal/abyss';
 cfg.reportCodes=['72a9PKdFLrQVpWzx'];
 writeFileSync(file,JSON.stringify(cfg));
 const logs=[];
 const fetchImpl=async(url,init)=>{
  if(url.includes('oauth/token')){
   if(url.includes('forever.warcraftlogs.com'))return {ok:false,status:401};
   return {ok:true,status:200,json:async()=>({access_token:'TEST'})};
  }
  const {query}=JSON.parse(init.body);
  if(query.includes('AbyssReport'))return {ok:true,status:200,json:async()=>({data:{reportData:{report:null}}})};
  if(query.includes('AbyssGuildIdentity'))return {ok:true,status:200,json:async()=>({data:{guildData:{guild:null}}})};
  if(query.includes('AbyssReportsByName'))return {ok:true,status:200,json:async()=>({data:{reportData:{reports:{data:[],has_more_pages:false}}}})};
  throw Error('Unexpected query: '+query.slice(0,90));
 };
 const view=await syncWarcraftLogs({
  baseDir,env:{WCL_CLIENT_ID:'test-id',WCL_CLIENT_SECRET:'test-secret'},
  fetchImpl,logger:message=>logs.push(message)
 });
 assert.equal(view.status,'no_verified_reports');
 assert.equal(view.overview.reports,0);
 assert.equal(view.characters.length,0);
 assert.ok(logs.some(line=>line.includes('72a9PKdFLrQVpWzx: not returned as a public report')));
});
