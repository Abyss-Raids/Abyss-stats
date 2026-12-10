/**
 * GitHub Actions-only Warcraft Logs v2 public GraphQL synchronization.
 * Tokens never go into dist. No private reports or raw combat events published.
 */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildWarcraftLogsView,emptyWarcraftLogs,normalizeWclTable,normalizePlayerRoles} from '../assets/warcraftlogs-data.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
// GraphQL is game-specific. Using www would search a different WoW game.
// Official Forever API docs publish the GraphQL client endpoint on www.
// The forever subdomain is the user-facing report site; its /api/v2/client
// rejected otherwise valid client-credentials Bearer tokens with HTTP 401.
const endpoint='https://www.warcraftlogs.com/api/v2/client';
const tokenUrl='https://www.warcraftlogs.com/oauth/token';
// The Forever-host token and GraphQL paths are probed only if the shared
// official endpoint has no verified guild or report records.
const foreverEndpoint='https://forever.warcraftlogs.com/api/v2/client';
const foreverTokenUrl='https://forever.warcraftlogs.com/oauth/token';
const REPORT_LIMIT=12,FIGHT_LIMIT=48;
const GUILD_QUERY=[
 'query AbyssGuildIdentity($name:String!,$serverSlug:String!,$serverRegion:String!){',
 'guildData{guild(name:$name,serverSlug:$serverSlug,serverRegion:$serverRegion){',
 'id name server{slug region{slug}}',
 '}}}'
].join(' ');
/**
 * The guild owner's public profile URL is an explicit identity target,
 * not proof that an arbitrary matching name owns any report.
 */
export function parseGuildUrl(value){
 if(!value)return null;
 let u;try{u=new URL(value);}catch(_){throw Error('Invalid Warcraft Logs guild URL');}
 if(u.protocol!=='https:'||u.hostname!=='forever.warcraftlogs.com'||u.port||
  u.search||u.hash)throw Error('Guild URL must be a Forever Warcraft Logs public profile');
 const parts=u.pathname.split('/').filter(Boolean).map(x=>decodeURIComponent(x).toLowerCase());
 if(parts.length!==4||parts[0]!=='guild'||parts[1]!=='us'||parts[2]!=='normal'||parts[3]!=='abyss'){
  throw Error('Guild URL must identify Abyss on US Normal');
 }
 return {guildName:'Abyss',region:'US',serverSlug:'normal'};
}
export async function resolveGuildIdentity(graph,{guildName,region,serverSlug,guildId=null}){
 const data=await graph(GUILD_QUERY,{name:guildName,serverSlug,serverRegion:region});
 const guild=data?.guildData?.guild;
 const id=Number(guild?.id);
 if(!Number.isSafeInteger(id)||id<=0)throw Error('Abyss US Normal guild was not found in Forever Warcraft Logs');
 const sameName=String(guild.name||'').trim().toLowerCase()===String(guildName).trim().toLowerCase();
 const sameRealm=String(guild.server?.slug||'').toLowerCase()===String(serverSlug).toLowerCase();
 const sameRegion=String(guild.server?.region?.slug||'').toLowerCase()===String(region).toLowerCase();
 if(!sameName||!sameRealm||!sameRegion)throw Error('Warcraft Logs guild identity did not match Abyss / US Normal');
 if(guildId!==null&&id!==guildId)throw Error('Configured guild ID conflicts with Abyss / US Normal identity');
 return id;
}
const REPORTS_QUERY=[
 'query AbyssGuildReports($guildID:Int!,$limit:Int!,$page:Int!,$startTime:Float){',
 'reportData{reports(guildID:$guildID,limit:$limit,page:$page,startTime:$startTime){',
 'data{code revision title startTime endTime visibility guild{id name server{slug region{slug}}} zone{name}}',
 'has_more_pages}}}'
].join(' ');
// The same public WCL GraphQL API permits listing by guild name + server.
// This does not assume that a numeric ID must already be searchable.
const REPORTS_BY_NAME_QUERY=[
 'query AbyssReportsByName($guildName:String!,$serverSlug:String!,$serverRegion:String!,$limit:Int!,$page:Int!,$startTime:Float){',
 'reportData{reports(guildName:$guildName,guildServerSlug:$serverSlug,guildServerRegion:$serverRegion,limit:$limit,page:$page,startTime:$startTime){',
 'data{code guild{id name server{slug region{slug}}}} has_more_pages',
 '}}}'
].join(' ');
const REPORT_QUERY=[
 'query AbyssReport($code:String!){reportData{report(code:$code){',
 'code revision title startTime endTime visibility zone{name}',
 'guild{id name server{slug region{slug}}}',
 'fights{id name encounterID difficulty kill size startTime endTime}',
 'masterData{actors(type:"Player"){id name server subType type}}',
 '}}}'
].join(' ');
const FIGHT_QUERY=[
 'query AbyssFight($code:String!,$fightId:Int!){reportData{report(code:$code){',
 'damage:table(dataType:DamageDone,viewBy:Source,fightIDs:[$fightId])',
 'healing:table(dataType:Healing,viewBy:Source,fightIDs:[$fightId])',
 'details:playerDetails(fightIDs:[$fightId])',
 '}}}'
].join(' ');
const SIMPLE_FIGHT_QUERY=[
 'query AbyssFightFallback($code:String!,$fightId:Int!){reportData{report(code:$code){',
 'damage:table(dataType:DamageDone,viewBy:Source,fightIDs:[$fightId])',
 'healing:table(dataType:Healing,viewBy:Source,fightIDs:[$fightId])',
 '}}}'
].join(' ');
const safeCode=x=>/^[A-Za-z0-9]{8,32}$/.test(x);
const num=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))?Number(v):null;
const string=v=>String(v??'').slice(0,180);
function reportCodes(config,env){
 return [...new Set([...(Array.isArray(config.reportCodes)?config.reportCodes:[]),
  ...String(env.WCL_REPORT_CODES||'').split(',').map(v=>v.trim()).filter(Boolean)
 ])].filter(safeCode).slice(0,REPORT_LIMIT);
}
async function readJson(file,fallback){
 try{return JSON.parse(await readFile(file,'utf8'));}catch(e){if(e.code==='ENOENT')return fallback;throw e;}
}
async function saveJson(file,value){
 await mkdir(path.dirname(file),{recursive:true});
 await writeFile(file,JSON.stringify(value,null,2)+'\n');
}
async function getToken(id,secret,fetchImpl,oauthUrl=tokenUrl){
 const authorization=Buffer.from(id+':'+secret).toString('base64');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
 try{
  const response=await fetchImpl(oauthUrl,{
   method:'POST',headers:{Authorization:'Basic '+authorization,'Content-Type':'application/x-www-form-urlencoded'},
   body:'grant_type=client_credentials',signal:controller.signal
  });
  if(!response.ok)throw Error('Warcraft Logs token request failed (HTTP '+response.status+')');
  const data=await response.json();
  if(!data.access_token)throw Error('Warcraft Logs returned no access token');
  return data.access_token;
 }finally{clearTimeout(timer);}
}
export function makeGraphClient(token,fetchImpl=fetch,graphqlUrl=endpoint){
 return async(query,variables)=>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
  try{
   const response=await fetchImpl(graphqlUrl,{
    method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({query,variables}),signal:controller.signal
   });
   if(response.status===429)throw Error('Warcraft Logs API rate limit reached');
   if(response.status===401)throw Error('Warcraft Logs GraphQL authorization rejected (HTTP 401). Verify the OAuth client or API host.');
   if(!response.ok)throw Error('Warcraft Logs GraphQL request failed (HTTP '+response.status+')');
   const body=await response.json();
   if(Array.isArray(body.errors)&&body.errors.length)throw Error('Warcraft Logs API: '+body.errors.map(e=>e.message).join('; ').slice(0,300));
   if(!body.data)throw Error('Warcraft Logs API returned no data');
   return body.data;
  }finally{clearTimeout(timer);}
 };
}
export function normalizeFightStats(fight,raw,actors){
 const report=raw?.reportData?.report??{};
 const damaged=normalizeWclTable(report.damage),healed=normalizeWclTable(report.healing);
 const roles=normalizePlayerRoles(report.details);
 const damageById=new Map(damaged.map(r=>[r.id,r])),healById=new Map(healed.map(r=>[r.id,r]));
 const players=[];
 for(const actor of actors){
  const id=num(actor.id);if(id===null)continue;
  const d=damageById.get(id),h=healById.get(id);
  if(!d&&!h)continue;
  const role=roles.get(id)||{role:'unknown',spec:''};
  players.push({id,name:string(actor.name),server:string(actor.server),
   subType:string(actor.subType),role:role.role,spec:role.spec,
   totalDamage:d?.total??null,totalHealing:h?.total??null,deaths:null});
 }
 return {...fight,players};
}
async function loadReport(code,graph,cacheDir,expectedGuild,remainingFights){
 const file=path.join(cacheDir,'report-'+code+'.json');
 const data=await graph(REPORT_QUERY,{code});
 const report=data?.reportData?.report;
 // Public release: never republish private or unlisted report data.
 if(!report||report.visibility!=='public')return null;
 if(expectedGuild!==null&&num(report.guild?.id)!==expectedGuild)return null;
 const cached=await readJson(file,null);
 if(cached?.revision===report.revision&&cached?.complete&&Array.isArray(cached.fights))return cached;
 const actors=(report.masterData?.actors||[]).filter(a=>a&&a.type==='Player');
 const fights=(report.fights||[]).filter(f=>num(f.encounterID)>0).slice(0,remainingFights);
 const out={code,title:string(report.title),revision:report.revision,startTime:num(report.startTime),
  endTime:num(report.endTime),zone:{name:string(report.zone?.name)},
  guild:report.guild?{id:num(report.guild.id),name:string(report.guild.name),
   server:report.guild.server?{slug:string(report.guild.server.slug),
    region:{slug:string(report.guild.server.region?.slug)}}:null}:null,
  fights:[],complete:true};
 for(const fight of fights){
  let parsed;
  try{parsed=await graph(FIGHT_QUERY,{code,fightId:fight.id});}
  catch(_){parsed=await graph(SIMPLE_FIGHT_QUERY,{code,fightId:fight.id});}
  out.fights.push(normalizeFightStats(fight,parsed,actors));
 }
 await saveJson(file,out);
 return out;
}
export async function discoverCodes(graph,guildId,days=90){
 const start=Date.now()-Math.min(180,Math.max(7,days))*86400000;
 const rows=[];let page=1;
 while(page<=3&&rows.length<REPORT_LIMIT){
  const data=await graph(REPORTS_QUERY,{guildID:guildId,limit:12,page,startTime:start});
  const body=data?.reportData?.reports??{};
  rows.push(...(body.data||[]).filter(x=>safeCode(x.code)&&num(x.guild?.id)===guildId).map(x=>x.code));
  if(!body.has_more_pages)break;
  page++;
 }
 return [...new Set(rows)].slice(0,REPORT_LIMIT);
}
/** Name+realm report fallback for WCL guilds without an indexed guild ID.
 * Every returned report must still identify Abyss / US Normal.
 */
export async function discoverCodesByName(graph,{guildName='Abyss',serverSlug='normal',region='US',days=90}={}){
 const start=Date.now()-Math.min(180,Math.max(7,days))*86400000;
 const codes=[];let page=1;
 while(page<=3&&codes.length<REPORT_LIMIT){
  const data=await graph(REPORTS_BY_NAME_QUERY,{
   guildName,serverSlug,serverRegion:region,limit:12,page,startTime:start
  });
  const rows=data?.reportData?.reports??{};
  for(const row of rows.data||[]){
   const guild=row?.guild,server=guild?.server;
   const verified=String(guild?.name||'').trim().toLowerCase()===guildName.toLowerCase()
    &&String(server?.slug||'').toLowerCase()===serverSlug.toLowerCase()
    &&String(server?.region?.slug||'').toLowerCase()===region.toLowerCase();
   if(verified&&safeCode(row.code))codes.push(row.code);
  }
  if(!rows.has_more_pages)break;
  page++;
 }
 return [...new Set(codes)].slice(0,REPORT_LIMIT);
}
/** Dependency-injected for deterministic CI tests. */
export async function syncWarcraftLogs({env=process.env,fetchImpl=fetch,baseDir=root,logger=message=>console.log(message)}={}){
 const distData=path.join(baseDir,'dist','data'),cache=path.join(baseDir,'.cache','warcraftlogs');
 const cfg=await readJson(path.join(baseDir,'data','warcraftlogs-config.json'),{});
 const guildId=num(cfg.guildId??env.WCL_GUILD_ID);
 const ownerGuild=cfg.guildUrl?parseGuildUrl(cfg.guildUrl):null;
 const config={guildId,serverSlug:ownerGuild?.serverSlug||'normal',
  guildName:ownerGuild?.guildName||'Abyss',region:ownerGuild?.region||'US',
  reportCodes:reportCodes(cfg,env),
  sessionLinks:cfg.sessionLinks&&typeof cfg.sessionLinks==='object'?cfg.sessionLinks:{}};
 // Only explicit owner-provided URL/ID or report code permits discovery.
 const configured=!!ownerGuild||guildId!==null||config.reportCodes.length>0;
 let summary;
 if(!configured){
  summary=emptyWarcraftLogs('needs_guild','Guild identity is pending; no Warcraft Logs reports have been linked.');
 }else if(!env.WCL_CLIENT_ID||!env.WCL_CLIENT_SECRET){
  summary=emptyWarcraftLogs('needs_credentials','Public Warcraft Logs synchronization needs GitHub Actions API credentials.');
 }else{
  const previous=await readJson(path.join(cache,'last-success.json'),null);
  try{
   const token=await getToken(env.WCL_CLIENT_ID,env.WCL_CLIENT_SECRET,fetchImpl);
   let graph=makeGraphClient(token,fetchImpl);
   // Resolve the user-supplied Forever guild URL with the authenticated API.
   // Never use a guessed numeric ID or a similarly named Classic/Retail guild.
   let resolvedGuildId=guildId;
   let guildLookupWarning='';
   let byNameCodes=[];
   if(ownerGuild){
    try{resolvedGuildId=await resolveGuildIdentity(graph,{...ownerGuild,guildId});}
    catch(e){
     // Exact URL is owner-supplied. Some WCL games omit guilds from
     // guildData.guild even when public reports can be listed by name.
     // A *conflicting* ID/realm is a hard failure, never a fallback.
     if(!String(e.message).includes('was not found'))throw e;
     guildLookupWarning='The public guild ID was not indexed by the Warcraft Logs API; checked verified guild reports by name and realm instead.';
     logger('WCL guild ID lookup returned no match; checking public reports for Abyss / US Normal.');
    }
   }
   config.guildId=resolvedGuildId;
   if(resolvedGuildId===null&&ownerGuild){
    try{byNameCodes=await discoverCodesByName(graph,{...ownerGuild,days:cfg.historyDays??90});}
    catch(e){guildLookupWarning='Warcraft Logs did not provide a usable guild listing. Add a verified public report code to activate combat summaries.';logger('WCL named report lookup unavailable: '+e.message);}
   }
   // First-party Forever is a separate game site. If the documented
   // shared endpoint cannot find Abyss, try the site-specific *pair*.
   // Never send a token issued by www to the Forever GraphQL host.
   if(ownerGuild&&resolvedGuildId===null&&!byNameCodes.length){
    try{
     const gameToken=await getToken(env.WCL_CLIENT_ID,env.WCL_CLIENT_SECRET,fetchImpl,foreverTokenUrl);
     const gameGraph=makeGraphClient(gameToken,fetchImpl,foreverEndpoint);
     let gameId=null,gameCodes=[];
     try{gameId=await resolveGuildIdentity(gameGraph,{...ownerGuild,guildId});}
     catch(e){if(!String(e.message).includes('was not found'))throw e;}
     if(gameId===null)gameCodes=await discoverCodesByName(gameGraph,{...ownerGuild,days:cfg.historyDays??90});
     if(gameId!==null||gameCodes.length){
      resolvedGuildId=gameId;config.guildId=gameId;
      byNameCodes=gameCodes;graph=gameGraph;
      guildLookupWarning='';
      logger('WCL Forever game-specific API located a matching guild/report.');
     }
    }catch(e){logger('WCL Forever host fallback unavailable: '+e.message);}
   }
   const discovered=resolvedGuildId!==null?await discoverCodes(graph,resolvedGuildId,cfg.historyDays??90):byNameCodes;
   const codes=[...new Set([...config.reportCodes,...discovered])].slice(0,REPORT_LIMIT);
   // The report code from the owner-verified name/realm listing is also
   // an explicit candidate, but each report is re-validated before inclusion.
   config.reportCodes=[...new Set([...config.reportCodes,...byNameCodes])];
   const reports=[];let remaining=FIGHT_LIMIT;
   for(const code of codes){
    if(remaining<=0)break;
    try{
     const report=await loadReport(code,graph,cache,config.guildId,remaining);
     if(!report)continue;
     if(byNameCodes.includes(code)){
      // Protect against a report reassigned to another guild after discovery.
      const guild=report.guild||{},server=guild.server||{};
      const valid=String(guild.name||'').toLowerCase()===config.guildName.toLowerCase()
       &&String(server.slug||'').toLowerCase()===config.serverSlug.toLowerCase()
       &&String(server.region?.slug||'').toLowerCase()===config.region.toLowerCase();
      if(!valid){logger('WCL report '+code+' no longer matches verified Abyss guild/realm; skipped.');continue;}
     }
     reports.push(report);remaining-=report.fights.length;
    }catch(e){logger('WCL report '+code+' skipped: '+e.message);}
   }
   const characters=await readJson(path.join(distData,'characters','index.json'),[]);
   const sessionIndex=await readJson(path.join(distData,'sessions','index.json'),[]);
   const sessions=await Promise.all(sessionIndex.map(async s=>readJson(path.join(distData,'sessions',s.id+'.json'),null)));
   summary=buildWarcraftLogsView({characters,sessionRecords:sessions.filter(Boolean)},reports,config);
   if(guildLookupWarning)summary.warnings.push(guildLookupWarning);
   if(reports.length&&!summary.reports.length)summary.warnings.push('Reports were found but no verified Abyss characters could be linked.');
   // An unverified guild lookup is not an API outage. Explain the missing
   // report linkage instead of displaying a misleading generic error.
   if(!summary.reports.length&&resolvedGuildId===null&&ownerGuild){
    summary.status='no_verified_reports';
    summary.warnings.push('No verified public Abyss combat reports were discoverable. Public logs must be uploaded and associated with Abyss on Warcraft Logs.');
   }
   if(summary.reports.length)await saveJson(path.join(cache,'last-success.json'),summary);
  }catch(e){
   logger('Warcraft Logs sync unavailable: '+e.message);
   if(previous&&previous.schema==='AbyssWarcraftLogs-1'){
    summary={...previous,status:'stale',warnings:[...(previous.warnings||[]),'The most recent sync failed; showing cached verified report data.']};
   }else summary=emptyWarcraftLogs('temporarily_unavailable','Public logs could not be synchronized. Existing raid data remains available.');
  }
 }
 if(cfg.guildUrl&&summary?.guild)summary.guild.url=cfg.guildUrl;
 await saveJson(path.join(distData,'warcraftlogs.json'),summary);
 logger('WARCRAFT LOGS: '+summary.status+'; reports '+(summary.overview?.reports||0)+'; linked characters '+(summary.overview?.linkedCharacters||0));
 // Make the actual synchronization result visible on the Actions run summary.
 // GitHub can show a green Pages deployment even when this optional sync failed.
 if(env.GITHUB_STEP_SUMMARY){
  const labels={
   ready:'Connected and importing verified public reports',
   no_verified_reports:'API reached; no verified reports matched',
   needs_credentials:'Not connected: GitHub Actions credentials missing',
   needs_guild:'Not connected: guild identity missing',
   temporarily_unavailable:'Not connected: Warcraft Logs API request failed',
   stale:'Using cached reports; latest API refresh failed'
  };
  const note=String(labels[summary.status]||summary.status);
  const text=['### Warcraft Logs synchronization',
   '**'+note+'**',
   '',
   '- Reports: **'+(summary.overview?.reports||0)+'**',
   '- Linked characters: **'+(summary.overview?.linkedCharacters||0)+'**',
   '',
   'This result is separate from the website deployment status.',
   ''
  ].join('\n');
  try{await writeFile(env.GITHUB_STEP_SUMMARY,text,{flag:'a'});}catch(_){}
 }
 return summary;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{await syncWarcraftLogs();}catch(e){console.error('Warcraft Logs sync failed safely: '+e.message);process.exitCode=1;}
}
