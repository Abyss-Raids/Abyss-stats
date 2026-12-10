/**
 * Abyss Warcraft Logs public views. No access tokens and no unverified stats.
 * Presentations are independent of the original raid archive layout and data.
 */
import {renderCombatLab,renderCharacterLab} from './combat-lab.js';
import {portraitForName} from './character-portraits.js';
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>Number.isFinite(Number(v))?Math.round(Number(v)).toLocaleString('en-US'):'—';
const decimal=v=>v===null||v===undefined||!Number.isFinite(Number(v))?'—':Math.round(Number(v)).toLocaleString('en-US');
const fmtDate=v=>{const d=new Date(v||'');return Number.isNaN(d.valueOf())?'Date unavailable':d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});};
const metric=(v,unit='')=>v===null||v===undefined?'—':decimal(v)+(unit?' '+unit:'');
const roleName=v=>({damage:'Damage',healer:'Healer',tank:'Tank'}[v]||'Role unverified');
const roleClass=v=>({damage:'dps',healer:'healer',tank:'tank'}[v]||'unknown');
const safeUrl=v=>/^https:\/\/forever\.warcraftlogs\.com\/reports\/[A-Za-z0-9]{8,32}(?:#fight=\d+)?$/.test(v||'')?v:'';
const link=(url,title,extra='')=>safeUrl(url)?'<a class="wcl-link" href="'+safeUrl(url)+'" rel="noopener noreferrer" target="_blank">'+safe(title)+' <span aria-hidden="true">↗</span></a>':'<span>'+safe(title)+'</span>';
const paper=(tag,main,foot='')=>'<div class="wcl-metric"><span>'+safe(tag)+'</span><strong>'+safe(main)+'</strong>'+(foot?'<small>'+safe(foot)+'</small>':'')+'</div>';
function label(title,right=''){return '<div class="wcl-title-row"><h2>'+safe(title)+'</h2>'+(right?'<span>'+safe(right)+'</span>':'')+'</div>';}
function status(data,localPreview=false){
 if(localPreview)return {title:'Local export preview',message:'Combat report links are hidden in local preview, so synthetic or unpublished raid sessions cannot inherit live guild statistics.'};
 const s=data?.status;
 if(s==='ready'||s==='stale')return null;
 if(s==='needs_guild')return {title:'Warcraft Logs integration prepared',message:'Public combat reports will appear here when the guild Warcraft Logs identity is connected. Existing raid history and Armory records are unaffected.'};
 if(s==='needs_credentials')return {title:'Awaiting Warcraft Logs synchronization',message:'The guild combat dashboard is configured, but its first secure public-data synchronization has not completed.'};
 if(s==='temporarily_unavailable')return {title:'Combat data temporarily unavailable',message:'The raid archive is working, but the Warcraft Logs API could not complete a sync. The guild link below still works.'};
 if(s==='no_verified_reports')return {title:'No public combat reports linked yet',message:'GitHub can now reach the Warcraft Logs API, but no published reports could be confidently associated with Abyss on US Normal. Combat performance remains blank until public reports are available and linked.'};
 return {title:'No verified public reports yet',message:'Warcraft Logs summaries appear after a public report is matched to Abyss on US Normal.'};
}
const blank=(heading,message)=>'<div class="wcl-empty"><div class="wcl-orb" aria-hidden="true">✦</div><strong>'+safe(heading)+'</strong><p>'+safe(message)+'</p></div>';
export function renderCombatInsights(data,localPreview=false,profiles=[]){
 const pending=status(data,localPreview),reports=localPreview?[]:(data?.reports||[]),members=localPreview?[]:(data?.characters||[]);
 const ready=!pending;
 const hero='<div class="wcl-hero"><div class="wcl-eyebrow">ABYSS / COMBAT INTELLIGENCE</div><h1>Combat Insights</h1><p>Our raids beyond the loot. Verified Warcraft Logs encounters, character performance, and progression across US Normal.</p><div class="wcl-hero-rule"><span>REALM · US NORMAL</span><span>PUBLIC LOGS ONLY</span><span>PLUSONE × WARCRAFT LOGS</span></div></div>';
 if(!ready){
  const guildUrl=data?.guild?.url;
  const verified=typeof guildUrl==='string'&&guildUrl==='https://forever.warcraftlogs.com/guild/us/normal/abyss';
  return hero+'<section class="wcl-section">'+blank(pending.title,pending.message)+
   (verified?'<div class="wcl-recovery"><a class="wcl-link" href="'+guildUrl+'" target="_blank" rel="noopener noreferrer">Open Abyss on Warcraft Logs ↗</a><p>For statistics to appear, a Warcraft Logs report must be uploaded as Public and associated with Abyss on US Normal. Reports uploaded only to a personal account may not appear in the guild listing.</p></div>':'')+'</section>';
 }
 const stats=data.overview||{};
 const metrics='<div class="wcl-metric-grid">'+paper('PUBLIC REPORTS',n(stats.reports),'Verified source reports')+paper('BOSS KILLS',n(stats.kills),'Recorded encounters')+paper('PULLS / WIPES',n(stats.wipes),'Unsuccessful encounters')+paper('LINKED RAIDERS',n(stats.linkedCharacters),'Unique character profiles')+'</div>';
 const recent=reports.slice(0,10).map(r=>'<div class="wcl-report"><div class="wcl-report-mark">▤</div><div class="wcl-report-body"><div class="wcl-report-name">'+safe(r.title)+'</div><div class="wcl-sub">'+safe(r.zone)+' · '+fmtDate(r.date)+' · '+n(r.playerCount)+' matched raiders'+(r.linkedSessionId?' · PlusOne session linked':'')+'</div></div><div class="wcl-report-count">'+n(r.kills)+' <span>kills</span></div>'+link(r.url,'View report')+'</div>').join('');
 const leaders=members.slice().sort((a,b)=>b.kills-a.kills).slice(0,10).map((m,i)=>
  '<div class="wcl-roster-row"><span class="wcl-index">'+String(i+1).padStart(2,'0')+'</span><div class="wcl-roster-info wcl-roster-person">'+portraitForName(m.name,profiles,'sm')+'<span class="wcl-roster-copy"><strong>'+safe(m.name)+'</strong><span class="wcl-role '+roleClass(m.primaryRole)+'">'+safe(roleName(m.primaryRole))+'</span></span></div><div class="wcl-roster-stat"><b>'+n(m.kills)+'</b><small>boss kills</small></div><div class="wcl-roster-stat"><b>'+metric(m.primaryRole==='healer'?m.avgHps:m.avgDps)+'</b><small>'+safe(m.primaryRole==='healer'?'avg HPS':'avg DPS')+'</small></div></div>').join('');
 const warnings=data.status==='stale'?'<p class="wcl-notice">Showing the last successfully synchronized public reports.</p>':'';
 return hero+metrics+warnings+renderCombatLab(data,localPreview,profiles)+'<div class="wcl-columns"><section class="wcl-section">'+label('Recent Combat Reports',n(reports.length)+' synced')+
  '<div class="wcl-list">'+(recent||blank('No reports recorded','The next eligible public report will appear here.'))+'</div></section>'+
  '<section class="wcl-section">'+label('Raid Roster',n(members.length)+' matched')+'<div class="wcl-list">'+
  (leaders||blank('No linked profiles','Player averages will appear after their first verified boss kill.'))+'</div></section></div>'+
  '<p class="wcl-footnote">Boss DPS and HPS are averages from recorded kills, not simulation estimates. Raid size, duration, support, and mechanics affect comparisons. Click a report for full combat analysis.</p>';
}
function bossRows(rows,role){
 if(!rows.length)return blank('No boss kills recorded','Your boss-specific averages will appear after a verified public kill.');
 const metricKey=role==='healer'?'avgHps':'avgDps',title=role==='healer'?'Avg HPS':'Avg DPS';
 const max=Math.max(...rows.map(r=>r[metricKey]??0),1);
 return '<div class="wcl-boss-list">'+rows.slice(0,22).map(r=>
  '<div class="wcl-boss-row"><div class="wcl-boss-top"><div><strong>'+safe(r.name)+'</strong><span>'+n(r.kills)+' kills · '+(r.size?n(r.size)+' players · ':'')+fmtDate(r.lastDate)+'</span></div><div class="wcl-boss-stat">'+metric(r[metricKey])+' <small>'+title+'</small></div></div>'+
  '<div class="wcl-track"><i style="width:'+Math.max(2,Math.min(100,((r[metricKey]||0)/max)*100)).toFixed(1)+'%"></i></div></div>'
 ).join('')+'</div>';
}
function upgradeTimeline(profile,performance){
 // This section deliberately makes no attribution of causality. The gear
 // capture is a snapshot; it may happen after the actual upgrade.
 const updates=(profile.gearHistory||[]).filter(s=>Array.isArray(s.changes)&&s.changes.length).slice(0,6);
 if(!updates.length)return '';
 return '<section class="wcl-section wcl-upgrades">'+label('Equipment & Performance Timeline','Raid snapshots')+
  '<p class="wcl-helper">Gear changes captured by PlusOne. These mark progression, not proof that any single item caused higher damage or healing.</p>'+
  updates.map(s=>{
   const matched=performance.fights?.filter(f=>f.sessionId===s.sessionId)||[];
   const text=s.changes.slice(0,3).map(change=>(change.to?.name||'Empty slot')).join(' · ');
   const linked=matched.length?'<span class="wcl-correlated">'+n(matched.length)+' logged boss kills linked to this session</span>':'<span class="wcl-muted">No matched combat fights on this snapshot</span>';
   return '<div class="wcl-upgrade-row"><div><strong>'+safe(s.sessionName||'Equipment capture')+'</strong><p>'+safe(text)+(s.changes.length>3?' + '+n(s.changes.length-3)+' more':'')+'</p><small>'+fmtDate(s.capturedAt||s.date)+'</small></div>'+linked+'</div>';
  }).join('')+'</section>';
}
export function renderCharacterPerformance(data,profile,localPreview=false){
 const pending=status(data,localPreview);
 const record=localPreview?null:data?.characters?.find(p=>p.id===profile.id);
 if(!record)return blank(pending?.title||'No linked Warcraft Logs character',pending?.message||'No public boss-kill records have been confidently linked to this character yet. The raid and equipment history is unaffected.');
 const role=record.primaryRole||'unknown';
 const preferred=role==='healer'?'avgHps':'avgDps';
 const cards='<div class="wcl-metric-grid wcl-char-metrics">'+paper('PRIMARY RAID ROLE',roleName(role),'Based on verified encounters')+
  paper('BOSS KILLS',n(record.kills),'Logged successful pulls')+
  paper(role==='healer'?'AVERAGE HPS':'AVERAGE DPS',metric(record[preferred]),'Across logged boss kills')+
  paper('BOSSES RECORDED',n(record.bosses?.length||0),'Separated by size / difficulty')+'</div>';
 const table='<section class="wcl-section">'+label('Boss Performance','Successful kills only')+
  '<p class="wcl-helper">Encounter averages use total damage or healing divided by fight duration. Raid size and difficulty are kept separate.</p>'+
  bossRows(record.bosses||[],role)+'</section>';
 const recent='<section class="wcl-section">'+label('Recent Encounters')+'<div class="wcl-fight-list">'+
  (record.fights||[]).slice(0,8).map(f=>'<div class="wcl-fight-row"><div><strong>'+safe(f.boss)+'</strong><span>'+fmtDate(f.date)+(f.size?' · '+n(f.size)+' raiders':'')+'</span></div><div>'+metric(role==='healer'?f.hps:f.dps)+' <small>'+safe(role==='healer'?'HPS':'DPS')+'</small></div>'+link(f.url,'Full log')+'</div>').join('')+'</div></section>';
 return '<div class="wcl-character">'+renderCharacterLab(data,profile)+cards+table+recent+upgradeTimeline(profile,record)+
  '<p class="wcl-footnote">The listed role is inferred from observed combat roles, never the character class alone. These summaries are descriptive and do not grade player quality.</p></div>';
}
export function renderSessionCombat(data,session,localPreview=false){
 if(localPreview)return '';
 const record=data?.sessions?.find(s=>s.id===session.id);
 if(!record||!record.reports?.length)return '';
 return '<section class="wcl-section wcl-raid-panel">'+label('Warcraft Logs · Combat Summary',n(record.reports.length)+' verified report(s)')+
  '<div class="wcl-mini-metrics">'+paper('BOSS KILLS',n(record.kills))+paper('WIPES',n(record.wipes))+'</div>'+
  record.reports.map(r=>'<div class="wcl-report"><div class="wcl-report-body"><strong>'+safe(r.title)+'</strong><div class="wcl-sub">'+safe(r.zone)+' · '+fmtDate(r.date)+' · '+n(r.playerCount)+' raiders matched</div></div>'+link(r.url,'Open full report')+'</div>').join('')+
  '<p class="wcl-footnote">Matched by raid time and roster or an explicit report link. Detailed mechanics remain on Warcraft Logs.</p></section>';
}
