/**
 * Abyss Combat Lab — compact, independently verifiable WCL pull analytics.
 * Input is verified public report metadata plus table/graph summaries.
 * No raw private events or OAuth material is ever placed in the public data.
 */
const n=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
const round=(v,p=1)=>Number.isFinite(v)?Number(v.toFixed(p)):null;
const clean=(x,max=110)=>String(x??'').slice(0,max);
const compact=s=>String(s??'').normalize('NFKC').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
const sum=xs=>xs.reduce((a,b)=>a+(n(b)??0),0);
const median=xs=>{if(!xs.length)return null;const arr=xs.slice().sort((a,b)=>a-b);return round((arr[Math.floor((arr.length-1)/2)]+arr[Math.floor(arr.length/2)])/2,1);};
const average=xs=>xs.length?round(sum(xs)/xs.length):null;
const seconds=f=>Math.max(0,((n(f?.endTime)??0)-(n(f?.startTime)??0))/1000);
const finite=(x)=>n(x)!==null;
const cap=(num,min,max)=>Math.min(max,Math.max(min,num));
const playerLabel=(actor)=>clean(actor?.name,90);
/**
 * WCL v2 graph JSON is not guaranteed to have a series for every actor.
 * Preserve only actual reported points. Never fabricate a flat or interpolated
 * timeline from a total damage number.
 */
/**
 * Official WCL report rankings may be nested by encounter and role.
 * Only a name matching exactly one report actor and an explicit rankPercent
 * scalar from WCL can become a public parse. Never estimate from guild DPS.
 */
export function parseOfficialRankings(payload,actorNames=[]){
 const allowed=new Set(actorNames.map(compact).filter(Boolean));
 const found=new Map(),seen=new WeakSet();
 function visit(node,depth){
  if(depth>12||node===null||typeof node!=='object'||seen.has(node))return;
  seen.add(node);
  if(Array.isArray(node)){for(const child of node.slice(0,350))visit(child,depth+1);return;}
  const name=clean(node.name??node.characterName??node.playerName,90);
  const rank=n(node.rankPercent??node.percentile);
  const key=compact(name);
  if(key&&allowed.has(key)&&rank!==null&&rank>=0&&rank<=100){
   const position=n(node.rank),outOf=n(node.outOf);
   const candidate={name,rankPercent:round(rank),rankPosition:position!==null&&position>0?position:null,
    rankOutOf:outOf!==null&&outOf>0?outOf:null};
   const prev=found.get(key);
   if(!prev||candidate.rankPercent>prev.rankPercent)found.set(key,candidate);
  }
  for(const value of Object.values(node))if(value&&typeof value==='object')visit(value,depth+1);
 }
 visit(payload,0);
 return found;
}
export function compactWclGraph(raw,actorNames=[],maxPoints=180){
 const value=raw?.data??raw??{};
 const series=Array.isArray(value?.series)?value.series:Array.isArray(value?.data?.series)?value.data.series:[];
 if(!series.length)return [];
 const actorSet=new Set(actorNames.map(compact).filter(Boolean));
 const seen=new Set();
 const output=[];
 for(const s of series.slice(0,36)){
  const name=clean(s?.name??s?.label??s?.id,90);
  if(!name||seen.has(name))continue;
  const coordinates=Array.isArray(s?.data)?s.data:Array.isArray(s?.points)?s.points:[];
  const points=coordinates.map(p=>{
   if(Array.isArray(p))return [n(p[0]),n(p[1])];
   if(p&&typeof p==='object')return [n(p.x??p.time??p.timestamp),n(p.y??p.value??p.total)];
   return [null,null];
  }).filter(p=>p[0]!==null&&p[1]!==null&&p[1]>=0);
  if(points.length<2)continue;
  const match=actorSet.has(compact(name));
  // Accept an explicit WCL total line as a guild-level curve, or lines
  // clearly labeled as one of the report's players. Ignore non-player NPCs.
  const total=['total','raid','all friendlies','all players','all sources'].includes(compact(name).replace(/allfriendlies/g,'all friendlies'));
  if(!match&&!total)continue;
  const stride=Math.max(1,Math.ceil(points.length/maxPoints));
  const sample=points.filter((_,i)=>i%stride===0||i===points.length-1).slice(0,maxPoints+1);
  seen.add(name);output.push({name,kind:total?'guild':'player',points:sample.map(p=>[round(p[0],2),round(p[1],2)])});
 }
 return output;
}
export function summarizePull(report,fight,knownCharacters=[]){
 const durationMs=Math.max(0,(n(fight.endTime)??0)-(n(fight.startTime)??0)),durationSeconds=durationMs/1000;
 const players=(fight.players||[]).filter(p=>p&&p.name).map(p=>{
  const match=knownCharacters.filter(c=>compact(c.name)===compact(p.name)&&
   (!p.subType||compact(c.class)==='unknown'||compact(c.class)===compact(p.subType)));
  const character=match.length===1?match[0]:null;
  const damage=n(p.totalDamage),healing=n(p.totalHealing),taken=n(p.damageTaken),casts=n(p.casts);
  const role=['healer','tank','damage'].includes(p.role)?p.role:'unknown';
  return {id:character?.id??null,actorId:n(p.id),name:playerLabel(p),class:clean(p.subType,30),
   role,spec:clean(p.spec,60),
   damage,healing,taken,casts,deaths:n(p.deaths),activeTime:n(p.activeTime),
   dps:damage!==null&&durationSeconds>0?round(damage/durationSeconds):null,
   hps:healing!==null&&durationSeconds>0?round(healing/durationSeconds):null,
   rankPercent:n(p.rankPercent),rankPosition:n(p.rankPosition),rankOutOf:n(p.rankOutOf)};
 });
 const damage=sum(players.map(p=>p.damage)),healing=sum(players.map(p=>p.healing));
 const knownTaken=players.some(p=>p.taken!==null),knownCasts=players.some(p=>p.casts!==null);
 const totalTaken=knownTaken?sum(players.map(p=>p.taken)):null;
 const casts=knownCasts?sum(players.map(p=>p.casts)):null;
 const knownDeaths=players.some(p=>p.deaths!==null);
 const deaths=knownDeaths?sum(players.map(p=>p.deaths)):null;
 const graphs={};
 for(const key of ['damage','healing','taken']){
  const raw=fight.graphs?.[key];
  if(Array.isArray(raw)&&raw.length)graphs[key]=raw.slice(0,16).map(s=>({
   name:clean(s.name,90),kind:s.kind==='guild'?'guild':'player',
   points:Array.isArray(s.points)?s.points.slice(0,180):[]
  }));
 }
 return {key:clean(report.code,32)+'-'+String(n(fight.id)??0),
  code:clean(report.code,32),id:n(fight.id),boss:clean(fight.name),
  encounterID:n(fight.encounterID),
  date:new Date((n(report.startTime)??0)+(n(fight.startTime)??0)).toISOString(),
  difficulty:n(fight.difficulty),size:n(fight.size),kill:fight.kill===true,
  durationMs,playerCount:players.length,
  totals:{damage,healing,taken:totalTaken,casts,deaths,
   raidDps:durationSeconds>0?round(damage/durationSeconds):null,
   raidHps:durationSeconds>0?round(healing/durationSeconds):null},
  players,graphs,
  abilities:(Array.isArray(fight.abilities)?fight.abilities:[]).slice(0,12).map(a=>({id:n(a.id),name:clean(a.name),total:n(a.total)})),
  deathEvents:(Array.isArray(fight.deathEvents)?fight.deathEvents:[]).slice(0,60).map(e=>({
   actorId:n(e.actorId),name:clean(e.name),timeMs:n(e.timeMs)
  })),
  url:'https://forever.warcraftlogs.com/reports/'+report.code+'#fight='+String(fight.id)};
}
export function buildCombatLab(reports=[],characters=[],verifiedCodes=null){
 const accepted=verifiedCodes===null?null:new Set(verifiedCodes);
 const pulls=[];
 let duplicatesSkipped=0;
 for(const report of reports){
  if(accepted&&!accepted.has(report.code))continue;
  for(const fight of report.fights||[]){
   if((n(fight.encounterID)??0)<=0||!n(fight.id)||!fight.name)continue;
   if((n(fight.endTime)??0)<=(n(fight.startTime)??0))continue;
   const pull=summarizePull(report,fight,characters);
   // Multiple guild loggers can upload the same fight under different report
   // codes. One physical pull must count once in guild damage/K:DPS totals.
   // Require matching boss/size/difficulty, close absolute start+duration,
   // AND at least two identical participant names to avoid merging retries.
   const duplicate=pulls.findIndex(existing=>{
    if(existing.encounterID!==pull.encounterID||existing.size!==pull.size||
       existing.difficulty!==pull.difficulty)return false;
    if(Math.abs(Date.parse(existing.date)-Date.parse(pull.date))>8000||
       Math.abs(existing.durationMs-pull.durationMs)>8000)return false;
    const names=new Set(existing.players.map(p=>compact(p.name)));
    return pull.players.filter(p=>names.has(compact(p.name))).length>=2;
   });
   if(duplicate>=0){
    duplicatesSkipped++;
    const existing=pulls[duplicate];
    // Prefer broader actor coverage and richer WCL graphs, never sum
    // duplicate contributions from two independent report uploads.
    const quality=p=>p.playerCount*100+(Object.values(p.graphs||{}).flat().length*5)+
     (p.deathEvents?.length||0)+(p.abilities?.length||0);
    if(quality(pull)>quality(existing))pulls[duplicate]=pull;
   }else pulls.push(pull);
  }
 }
 pulls.sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
 const bossesMap=new Map();
 for(const pull of pulls){
  const key=[pull.encounterID,pull.difficulty??'',pull.size??''].join(':');
  const b=bossesMap.get(key)||{key,name:pull.boss,encounterID:pull.encounterID,
   difficulty:pull.difficulty,size:pull.size,pulls:0,kills:0,wipes:0,
   totalDamage:0,totalHealing:0,raidDps:[],killDps:[],bestRaidDps:null,
   fastestKillMs:null,pullKeys:[]};
  b.pulls++;b[pull.kill?'kills':'wipes']++;
  b.totalDamage+=pull.totals.damage;b.totalHealing+=pull.totals.healing;
  if(pull.totals.raidDps!==null){b.raidDps.push(pull.totals.raidDps);
   if(pull.kill)b.killDps.push(pull.totals.raidDps);
   b.bestRaidDps=Math.max(b.bestRaidDps??0,pull.totals.raidDps);
  }
  if(pull.kill)b.fastestKillMs=Math.min(b.fastestKillMs??Infinity,pull.durationMs);
  b.pullKeys.push(pull.key);
  bossesMap.set(key,b);
 }
 const bosses=[...bossesMap.values()].map(b=>({
  key:b.key,name:b.name,encounterID:b.encounterID,difficulty:b.difficulty,size:b.size,
  pulls:b.pulls,kills:b.kills,wipes:b.wipes,successRate:round(100*b.kills/b.pulls),
  totalDamage:b.totalDamage,totalHealing:b.totalHealing,
  avgRaidDps:average(b.raidDps),medianRaidDps:median(b.raidDps),
  bestRaidDps:b.bestRaidDps,avgKillDps:average(b.killDps),fastestKillMs:b.fastestKillMs,
  pullKeys:b.pullKeys
 })).sort((a,b)=>b.pulls-a.pulls||a.name.localeCompare(b.name));
 const dps=pulls.map(p=>p.totals.raidDps).filter(finite);
 const kills=pulls.filter(p=>p.kill),wipeCount=pulls.length-kills.length;
 const totalMs=sum(pulls.map(p=>p.durationMs));
 const complete=known=>known.length?sum(known):null;
 return {
  schema:'AbyssCombatLab-1',updatedAt:new Date().toISOString(),
  pulls,bosses,
  overview:{pulls:pulls.length,duplicatesSkipped,kills:kills.length,wipes:wipeCount,
   successRate:pulls.length?round(100*kills.length/pulls.length):null,
   totalDamage:sum(pulls.map(p=>p.totals.damage)),totalHealing:sum(pulls.map(p=>p.totals.healing)),
   totalCombatSeconds:round(totalMs/1000),avgRaidDps:average(dps),
   medianRaidDps:median(dps),bestRaidDps:dps.length?Math.max(...dps):null,
   longestPullMs:pulls.length?Math.max(...pulls.map(p=>p.durationMs)):null,
   totalDeaths:complete(pulls.map(p=>p.totals.deaths).filter(finite))
  }
 };
}
export function characterCombatStats(lab,characterId){
 const pulls=(lab?.pulls||[]).map(p=>({
  pull:p,player:p.players.find(c=>c.id===characterId)
 })).filter(row=>row.player);
 const kills=pulls.filter(x=>x.pull.kill),rates=kills.map(x=>x.player.dps).filter(finite);
 const parses=kills.map(x=>x.player.rankPercent).filter(x=>finite(x)&&x>=0&&x<=100);
 const latestRank=kills.find(x=>finite(x.player.rankPosition)&&x.player.rankPosition>0);
 const healing=kills.map(x=>x.player.hps).filter(finite);
 const deaths=pulls.map(x=>x.player.deaths).filter(finite);
 const fights=kills.map(x=>({key:x.pull.key,boss:x.pull.boss,date:x.pull.date,
  dps:x.player.dps,hps:x.player.hps,rankPercent:x.player.rankPercent,
  rankPosition:x.player.rankPosition,taken:x.player.taken,
  damage:x.player.damage,healing:x.player.healing,deaths:x.player.deaths,
  url:x.pull.url}));
 return {pulls:pulls.length,kills:kills.length,wipes:pulls.length-kills.length,
  bestDps:rates.length?Math.max(...rates):null,medianDps:median(rates),
  bestHps:healing.length?Math.max(...healing):null,medianHps:median(healing),
  bestParse:parses.length?Math.max(...parses):null,medianParse:median(parses),
  currentRank:latestRank?.player.rankPosition??null,
  currentRankOutOf:latestRank?.player.rankOutOf??null,
  recordedDeaths:deaths.length?sum(deaths):null,
  survivalRate:deaths.length?round(100*(deaths.length-deaths.filter(x=>x>0).length)/deaths.length):null,
  damageTaken:sum(pulls.map(x=>x.player.taken)),
  fights};
}
