import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCombatLab,compactWclGraph,summarizePull,characterCombatStats,parseOfficialRankings} from '../assets/combat-analytics.js';
import {renderCombatLab,renderCharacterLab,renderSessionCombatLab,handleCombatLabEvent,labSelection} from '../assets/combat-lab.js';

const chars=[
 {id:'a',name:'Demo Vanguard',class:'WARRIOR'},
 {id:'b',name:'Demo Cleric',class:'PALADIN'},
 {id:'c',name:'Demo Caster',class:'MAGE'}
];
const players=[
 {id:1,name:'Demo Vanguard',subType:'Warrior',role:'tank',totalDamage:60000,totalHealing:0,damageTaken:120000,casts:12,deaths:0},
 {id:2,name:'Demo Cleric',subType:'Paladin',role:'healer',totalDamage:12000,totalHealing:85000,damageTaken:14000,casts:26,deaths:0},
 {id:3,name:'Demo Caster',subType:'Mage',role:'damage',totalDamage:180000,totalHealing:0,damageTaken:25000,casts:80,deaths:1}
];
const report={
 code:'AbCd1234EfGh5678',title:'Test Report',startTime:Date.parse('2026-12-09T12:00:00Z'),
 zone:{name:'Test Raid'},guild:{id:99,name:'Abyss'},
 fights:[
  {id:1,name:'Boss Alpha',encounterID:111,difficulty:3,size:10,kill:false,startTime:0,endTime:60000,players,
   graphs:{damage:[{name:'Demo Caster',kind:'player',points:[[0,200],[30000,2000],[60000,1000]]}]},
   abilities:[{name:'Arcane Blast',total:97000}],deathEvents:[{actorId:3,name:'Demo Caster',timeMs:52000}]},
  {id:2,name:'Boss Alpha',encounterID:111,difficulty:3,size:10,kill:true,startTime:62000,endTime:162000,players:[
   {...players[0],deaths:0},{...players[1],deaths:0},{...players[2],deaths:0,totalDamage:240000}]},
  {id:3,name:'Boss Beta',encounterID:222,difficulty:3,size:20,kill:true,startTime:170000,endTime:290000,players:[
   {...players[0],totalDamage:140000},{...players[1],totalHealing:190000},{...players[2],totalDamage:320000,deaths:0}]}
 ]};
test('guild damage and DPS are computed for every pull including wipes; duration is per fight',()=>{
 const lab=buildCombatLab([report],chars,[report.code]);
 assert.equal(lab.overview.pulls,3);
 assert.equal(lab.overview.kills,2);
 assert.equal(lab.overview.wipes,1);
 const wipe=lab.pulls.find(p=>p.id===1);
 assert.equal(wipe.totals.damage,252000);
 assert.equal(wipe.totals.raidDps,4200);
 assert.equal(wipe.totals.healing,85000);
 assert.equal(wipe.totals.raidHps,1416.7);
 assert.equal(wipe.totals.taken,159000);
 assert.equal(wipe.totals.deaths,1);
 assert.equal(wipe.abilities[0].total,97000);
 assert.equal(wipe.deathEvents[0].timeMs,52000);
 assert.equal(lab.bosses.find(b=>b.name==='Boss Alpha').pulls,2);
 assert.equal(lab.bosses.find(b=>b.name==='Boss Alpha').successRate,50);
 assert.equal(lab.bosses.find(b=>b.name==='Boss Alpha').fastestKillMs,100000);
});
test('report whitelist excludes unrelated public report from combat lab',()=>{
 assert.equal(buildCombatLab([report],chars,['AnotherCode123']).pulls.length,0);
});
test('median kill DPS and survival are computed only from known observations',()=>{
 const lab=buildCombatLab([report],chars);
 const stats=characterCombatStats(lab,'c');
 assert.equal(stats.pulls,3);assert.equal(stats.kills,2);
 assert.equal(stats.recordedDeaths,1);assert.equal(stats.survivalRate,66.7);
 assert.equal(stats.medianDps,2533.3); // 2400 and 2666.7
});
test('WCL graph parser preserves real points and rejects unknown NPCs',()=>{
 const result=compactWclGraph({data:{series:[
  {name:'Demo Caster',data:[[0,100],[5000,900],[10000,1200]]},
  {name:'Evil NPC',data:[[0,500],[1000,1000]]}
 ]}},['Demo Caster']);
 assert.equal(result.length,1);assert.equal(result[0].points.length,3);
 assert.equal(compactWclGraph({data:{}},['Demo Caster']).length,0);
});
test('War Room renders selectable graph, pull comparisons, boss progress, roster and ability details',()=>{
 const lab=buildCombatLab([report],chars);
 labSelection.pull='AbCd1234EfGh5678-1';
 const html=renderCombatLab({lab,status:'ready',reports:[{code:report.code}]});
 for(const phrase of ['Combat Analytics Lab','Raid Throughput','TOTAL RAID DAMAGE',
   'GUILD DPS','Fight Timeline','Player Performance','Top Damage Abilities',
   'Death Events','Raider Leaderboard','Boss Progression','Inspect 2 pulls',
   'data-lab-select="boss"','data-lab-pick=', 'Demo Caster','Arcane Blast']){
  assert.ok(html.includes(phrase),phrase+' missing');
 }
 assert.ok(!html.includes('SHOWCASE MODE'),'Ordinary source fixtures are not demo builds');
 const noChart=renderCombatLab({lab:{...lab,pulls:lab.pulls.map(p=>({...p,graphs:{}}))},status:'ready'});
 assert.match(noChart,/Timeline samples unavailable/);
});
test('profile analytics show measured metrics and mark official parse as unavailable',()=>{
 const lab=buildCombatLab([report],chars), html=renderCharacterLab({lab},{id:'c',name:'Demo Caster'});
 assert.match(html,/Raider Analytics/);
 assert.match(html,/BEST KILL DPS/);
 assert.match(html,/BEST WCL PARSE/);
 assert.match(html,/Rankings can change as new public parses/);
});
test('session summary uses the verified session report code only',()=>{
 const lab=buildCombatLab([report],chars);
 const html=renderSessionCombatLab({lab,sessions:[{id:'abc',reports:[{code:report.code}]}]},{id:'abc'});
 assert.match(html,/Raid Pull Summary/);
 assert.match(html,/GUILD DAMAGE/);
 assert.equal(renderSessionCombatLab({lab,sessions:[]},{id:'abc'}),'');
});
test('safe WCL graph labels and player names are encoded into HTML',()=>{
 const raw={...report, fights:[{...report.fights[0],players:[{...players[0],name:'<script>alert(1)</script>'}]}]};
 const lab=buildCombatLab([raw],chars);
 const html=renderCombatLab({lab,status:'ready'});
 assert.ok(!html.includes('<script>'));
});
test('War Room controls retain boss selection, metric and selected pull',()=>{
 assert.ok(handleCombatLabEvent({dataset:{labPick:'AbCd1234EfGh5678-1'}}));
 assert.equal(labSelection.pull,'AbCd1234EfGh5678-1');
 assert.ok(handleCombatLabEvent({dataset:{labSelect:'metric'},value:'healing'}));
 assert.equal(labSelection.metric,'healing');
 assert.ok(handleCombatLabEvent({dataset:{labBoss:'111:3:10'}}));
 assert.equal(labSelection.boss,'111:3:10');
 assert.equal(labSelection.pull,'');
});

test('official WCL percentile parser accepts only explicit valid rankPercent for matching players',()=>{
 const a=parseOfficialRankings({data:[
  {roles:{dps:{characters:[
   {name:'Demo Caster',rankPercent:94.2,rank:112,outOf:2100},
   {name:'Unverified Other',rankPercent:99.9},
   {name:'Demo Cleric',rankPercent:'-'}
  ]}}}
 ]},['Demo Caster','Demo Cleric']);
 assert.equal(a.size,1);
 assert.equal(a.get('democaster').rankPercent,94.2);
 assert.equal(a.get('democaster').rankPosition,112);
 assert.equal(a.get('democaster').rankOutOf,2100);
});
test('character lab displays official parse rank only from known numeric WCL data',()=>{
 const ranked={...report,fights:report.fights.map(f=>({...f,players:f.players.map(p=>({
  ...p,rankPercent:f.kill&&p.name==='Demo Caster'?87.3:null,
  rankPosition:f.kill&&p.name==='Demo Caster'?130:null,
  rankOutOf:f.kill&&p.name==='Demo Caster'?1700:null
 }))}))};
 const lab=buildCombatLab([ranked],chars);
 const s=characterCombatStats(lab,'c');
 assert.equal(s.bestParse,87.3);
 assert.equal(s.currentRank,130);
 assert.match(renderCharacterLab({lab},{id:'c',name:'Demo Caster'}),/87.3%/);
});

test('two uploaders recording the same guild pull do not double count raid damage',()=>{
 const same={...report,code:'OtherReportAb12',
  fights:report.fights.map(f=>({...f,players:f.players.map(p=>({...p}))}))};
 const lab=buildCombatLab([report,same],chars);
 assert.equal(lab.overview.pulls,3);
 assert.equal(lab.overview.duplicatesSkipped,3);
 assert.equal(lab.overview.kills,2);
 assert.equal(lab.overview.totalDamage,buildCombatLab([report],chars).overview.totalDamage);
 const differentTime={...same,startTime:report.startTime+900000};
 assert.equal(buildCombatLab([report,differentTime],chars).overview.pulls,6);
});
