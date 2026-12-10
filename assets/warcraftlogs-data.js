/**
 * Warcraft Logs <> PlusOne public-data integration.
 * All joining happens during the GitHub build, never in a visitor's browser.
 * No report is considered an Abyss report unless it is explicitly configured
 * or matches an exact verified guild ID. Unknown actors are not fabricated.
 */
const norm=s=>String(s??'').normalize('NFKC').trim().toLocaleLowerCase('en-US').replace(/\s+/g,' ');
const compact=s=>norm(s).replace(/[^a-z0-9]/g,'');
const value=(v,fallback=null)=>Number.isFinite(Number(v))&&v!==null&&v!==''?Number(v):fallback;
const round=(n,d=0)=>Number.isFinite(n)?Number(n.toFixed(d)):null;
const cls=s=>compact(s).toUpperCase();
export const EMPTY_WCL={schema:'AbyssWarcraftLogs-1',status:'not_configured',updatedAt:null,realm:{region:'US',slug:'normal'},guild:{name:'Abyss',id:null},reports:[],characters:[],sessions:[],overview:{reports:0,kills:0,wipes:0,linkedCharacters:0},warnings:[]};
export function emptyWarcraftLogs(status='not_configured',note=''){
 return {...EMPTY_WCL,status,updatedAt:new Date().toISOString(),warnings:note?[note]:[]};
}
export function reportUrl(code,fightId=null){
 if(!/^[a-zA-Z0-9]{8,32}$/.test(String(code||'')))return '';
 return 'https://forever.warcraftlogs.com/reports/'+code+(Number.isSafeInteger(fightId)&&fightId>0?'#fight='+fightId:'');
}
export function normalizeWclTable(table){
 const body=table?.data??table??{};
 const raw=Array.isArray(body.entries)?body.entries:Array.isArray(body.players)?body.players:[];
 return raw.filter(x=>x&&typeof x==='object').map(x=>({
  id:value(x.id??x.actorID??x.actorId),name:String(x.name??'').slice(0,100),
  total:value(x.total??x.amount,0),activeTime:value(x.activeTime,0),
  type:String(x.type??'').slice(0,80)
 })).filter(x=>x.id!==null);
}
export function normalizePlayerRoles(details){
 const data=details?.data?.playerDetails??details?.playerDetails??details?.data??details??{};
 const roles=new Map();
 for(const [key,role] of [['tanks','tank'],['healers','healer'],['dps','damage']]){
  for(const p of Array.isArray(data[key])?data[key]:[]){
   const id=value(p?.id??p?.actorID);
   if(id!==null)roles.set(id,{role,spec:String(p.specs?.[0]?.spec??p.spec??'').slice(0,70)});
  }
 }
 return roles;
}
function actorMatch(actor,characters,serverSlug){
 const name=norm(actor?.name),realm=compact(actor?.server);
 if(!name)return null;
 if(realm&&compact(serverSlug)&&realm!==compact(serverSlug))return null;
 const matches=characters.filter(c=>norm(c.name)===name &&
  (!actor.subType||cls(c.class)==='UNKNOWN'||cls(c.class)===cls(actor.subType)));
 // Name-only links are allowed only if unique and the report is trusted;
 // no automatic choice between duplicate GUID-based character profiles.
 return matches.length===1?matches[0]:null;
}
function findSession(report,sessions,matchedCharacters,overrides){
 const override=overrides?.[report.code];
 if(override){
  const exact=sessions.find(s=>s.id===override||s.originalId===override);
  if(!exact)throw Error('Unknown manual session ID for report '+report.code);
  return {id:exact.id,confidence:'manual'};
 }
 const ms=value(report.startTime);
 if(ms===null)return null;
 const when=ms<1e11?ms*1000:ms;
 const eligible=sessions.map(s=>{
  const start=Date.parse(s.start||''),end=Date.parse(s.end||'')||start+8*3600000;
  const distance=Number.isFinite(start)?Math.max(0,start-when,when-end):Infinity;
  const roster=new Set((s.members||s.players||[]).map(x=>x.id));
  const overlap=matchedCharacters.filter(c=>roster.has(c.id)).length;
  const expected=compact(s.name);
  const actual=compact(report.zone?.name??'');
  const matchingZone=!!expected&&!!actual&&(expected.includes(actual)||actual.includes(expected));
  return {s,overlap,distance,matchingZone};
 }).filter(x=>x.distance<=10*3600000&&x.overlap>=2)
 .sort((a,b)=>b.overlap-a.overlap||Number(b.matchingZone)-Number(a.matchingZone)||a.distance-b.distance);
 if(!eligible.length)return null;
 // Ambiguous session matches are never linked automatically.
 const best=eligible[0],runner=eligible[1];
 if(runner&&runner.overlap===best.overlap&&runner.matchingZone===best.matchingZone&&Math.abs(runner.distance-best.distance)<3600000)return null;
 return {id:best.s.id,confidence:'roster+time'};
}
function roleFor(roles){
 const counts={tank:0,healer:0,damage:0};
 for(const role of roles)if(Object.hasOwn(counts,role))counts[role]++;
 return Object.entries(counts).sort((a,b)=>b[1]-a[1])[0]?.[1]?Object.entries(counts).sort((a,b)=>b[1]-a[1])[0][0]:'unknown';
}
function safeFight(fight){
 const id=value(fight.id),start=value(fight.startTime),end=value(fight.endTime);
 if(id===null||start===null||end===null||end<=start||!fight.name)return null;
 return {id,name:String(fight.name).slice(0,110),encounterID:value(fight.encounterID,0),
  difficulty:value(fight.difficulty),size:value(fight.size),
  kill:fight.kill===true,startTime:start,endTime:end,durationMs:end-start};
}
/**
 * reports: [{code,title,startTime,endTime,zone,guild,fights:[{
 *   id,name,encounterID,kill,startTime,endTime,players:[{
 *   id,name,server,subType,role,spec,totalDamage,totalHealing,deaths
 * }]}]}]
 */
export function buildWarcraftLogsView(catalog,reports,config={}){
 const characters=catalog.characters||[],sessions=catalog.sessionRecords||[];
 const guildId=value(config.guildId),serverSlug=config.serverSlug||'normal';
 const overrides=config.sessionLinks||{};
 const characterEntries=new Map(),sessionEntries=new Map(),reportEntries=[];
 let kills=0,wipes=0;const warnings=[];
 for(const report of reports){
  const code=String(report.code||'');
  if(!reportUrl(code))continue;
  const explicitCode=(config.reportCodes||[]).includes(code);
  const expectedGuild=guildId!==null&&value(report.guild?.id)===guildId;
  if(guildId!==null&&report.guild&&value(report.guild.id)!==guildId){
   warnings.push('Rejected report '+code+': guild ID does not match the configured Abyss guild.');continue;
  }
  if(!expectedGuild&&!explicitCode){warnings.push('Skipped unverified report '+code);continue;}
  const distinctActors=new Map();
  for(const fight of report.fights||[])for(const p of fight.players||[]){
   const actor=actorMatch(p,characters,serverSlug);
   if(actor)distinctActors.set(actor.id,actor);
  }
  const matched=[...distinctActors.values()];
  // Explicitly linked reports with one known raider are okay for per-player
  // view; auto-discovered reports must have two distinct PlusOne characters.
  if(!matched.length||(!expectedGuild&&matched.length<2)){
   warnings.push('Skipped report '+code+': insufficient verified Abyss roster overlap.');continue;
  }
  const link=findSession(report,sessions,matched,overrides);
  const publicFights=(report.fights||[]).map(f=>{
   const valid=safeFight(f);
   if(!valid||valid.encounterID<=0)return null;
   return {...valid,players:f.players||[]};
  }).filter(Boolean);
  const reportKills=publicFights.filter(f=>f.kill).length,reportWipes=publicFights.filter(f=>!f.kill).length;
  kills+=reportKills;wipes+=reportWipes;
  const date=new Date(value(report.startTime,0)).toISOString();
  const cleanReport={code,title:String(report.title||'Combat report').slice(0,160),
   url:reportUrl(code),date,zone:String(report.zone?.name||'Raid report').slice(0,110),
   kills:reportKills,wipes:reportWipes,linkedSessionId:link?.id||null,
   playerCount:matched.length};
  reportEntries.push(cleanReport);
  if(link){
   const record=sessionEntries.get(link.id)||{id:link.id,reports:[],kills:0,wipes:0,bosses:[]};
   record.reports.push(cleanReport);record.kills+=reportKills;record.wipes+=reportWipes;
   record.bosses.push(...publicFights.map(f=>({name:f.name,kill:f.kill,fightId:f.id,code,durationMs:f.durationMs,url:reportUrl(code,f.id)})));
   sessionEntries.set(link.id,record);
  }
  for(const fight of publicFights){
   if(!fight.kill)continue; // averages describe boss kills, not wipes/partial pulls
   const seconds=fight.durationMs/1000;
   if(seconds<=0)continue;
   const counted=new Set();
   for(const p of fight.players){
    const character=actorMatch(p,characters,serverSlug);
    if(!character||counted.has(character.id))continue;
    counted.add(character.id);
    const damage=value(p.totalDamage),healing=value(p.totalHealing);
    if(damage===null&&healing===null)continue;
    const role=['tank','healer','damage'].includes(p.role)?p.role:'unknown';
    const record=characterEntries.get(character.id)||{id:character.id,name:character.name,class:character.class,roles:[],fights:[]};
    if(role!=='unknown')record.roles.push(role);
    record.fights.push({
     code,fightId:fight.id,sessionId:link?.id||null,date,
     boss:fight.name,encounterID:fight.encounterID,difficulty:fight.difficulty,size:fight.size,
     role,damageTotal:damage,healingTotal:healing,
     dps:damage===null?null:round(damage/seconds,1),
     hps:healing===null?null:round(healing/seconds,1),
     deaths:value(p.deaths),durationMs:fight.durationMs,url:reportUrl(code,fight.id)
    });
    characterEntries.set(character.id,record);
   }
  }
 }
 const outChars=[...characterEntries.values()].map(record=>{
  const primary=roleFor(record.roles);
  const bosses=new Map();
  for(const f of record.fights){
   const key=[f.encounterID,f.difficulty??'',f.size??''].join('/');
   let b=bosses.get(key);
   if(!b){b={name:f.boss,encounterID:f.encounterID,difficulty:f.difficulty,size:f.size,kills:0,
     dps:[],hps:[],deaths:[],lastDate:f.date};bosses.set(key,b);}
   b.kills++;if(f.dps!==null)b.dps.push(f.dps);
   if(f.hps!==null)b.hps.push(f.hps);
   if(f.deaths!==null)b.deaths.push(f.deaths);
   if(f.date>b.lastDate)b.lastDate=f.date;
  }
  const avg=values=>values.length?round(values.reduce((a,b)=>a+b,0)/values.length,1):null;
  const bossRows=[...bosses.values()].map(b=>({
   name:b.name,encounterID:b.encounterID,difficulty:b.difficulty,size:b.size,kills:b.kills,
   avgDps:avg(b.dps),avgHps:avg(b.hps),avgDeaths:avg(b.deaths),lastDate:b.lastDate
  })).sort((a,b)=>b.kills-a.kills||a.name.localeCompare(b.name));
  return {id:record.id,name:record.name,class:record.class,primaryRole:primary,
   kills:record.fights.length,avgDps:avg(record.fights.map(f=>f.dps).filter(x=>x!==null)),
   avgHps:avg(record.fights.map(f=>f.hps).filter(x=>x!==null)),
   bosses:bossRows,fights:record.fights.sort((a,b)=>b.date.localeCompare(a.date)).slice(0,80)};
 }).sort((a,b)=>b.kills-a.kills||a.name.localeCompare(b.name));
 return {
  schema:'AbyssWarcraftLogs-1',status:reportEntries.length?'ready':'no_verified_reports',
  updatedAt:new Date().toISOString(),realm:{region:'US',slug:serverSlug},
  guild:{name:config.guildName||'Abyss',id:guildId},reports:reportEntries.sort((a,b)=>b.date.localeCompare(a.date)),
  characters:outChars,sessions:[...sessionEntries.values()],
  overview:{reports:reportEntries.length,kills,wipes,linkedCharacters:outChars.length},warnings:warnings.slice(0,25)
 };
}
