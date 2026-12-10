/**
 * ABYSS / WAR ROOM
 * Rich public-only analytics derived from Warcraft Logs report data.
 * No browser requests to WCL and no simulated statistics.
 */
import {characterCombatStats} from './combat-analytics.js';
import {portraitForName} from './character-portraits.js';
const safe=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const val=n=>n===null||n===undefined||!Number.isFinite(Number(n))?null:Number(n);
const num=n=>val(n)===null?'—':Math.round(Number(n)).toLocaleString('en-US');
const fix=n=>val(n)===null?'—':Number(n).toLocaleString('en-US',{maximumFractionDigits:1});
const compact=n=>val(n)===null?'—':Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2}).format(Number(n));
const shortTime=ms=>val(ms)===null?'—':Math.floor(ms/60000)+':'+String(Math.round(ms/1000)%60).padStart(2,'0');
const pct=(n,total)=>total>0?Math.round(n*100/total):0;
const graphColor=['#d7b778','#78b9dc','#a1d09e','#c3a0db','#e78f84','#e4cc91','#73c9c0','#be9dd1','#b5c7d6','#e0b6ab'];
const roleText=r=>({healer:'HEALER',tank:'TANK',damage:'DPS'}[r]||'RAIDER');
const field=(k,v,d)=>'<div class="lab-kpi"><div>'+safe(k)+'</div><strong>'+safe(v)+'</strong><span>'+safe(d||'')+'</span></div>';
const sum=xs=>xs.reduce((a,v)=>a+(val(v)??0),0);
const avg=xs=>xs.length?sum(xs)/xs.length:null;
const title=(name,sub='')=>'<div class="lab-head"><div><h3>'+safe(name)+'</h3>'+(sub?'<p>'+safe(sub)+'</p>':'')+'</div></div>';
const label=(what,value)=>'<span class="lab-tag">'+safe(what)+' <b>'+safe(value)+'</b></span>';
const bar=(amount,max)=>'<i class="lab-fill" style="width:'+Math.max(0,Math.min(100,100*(val(amount)??0)/Math.max(1,max))).toFixed(1)+'%"></i>';
const pill=(text,state)=>'<span class="lab-state '+(state?'lab-success':'lab-wipe')+'">'+safe(text)+'</span>';
const link=(href,label='Open full report')=>/^https:\/\/forever\.warcraftlogs\.com\/reports\/[A-Za-z0-9]{8,32}#fight=\d+$/.test(href)?'<a class="lab-outlink" target="_blank" rel="noopener noreferrer" href="'+href+'">'+safe(label)+' ↗</a>':'';
export const labSelection={boss:'all',pull:'',metric:'damage',sort:'damage',rosterMetric:'damage'};
export function handleCombatLabEvent(target){
 if(target?.dataset?.labBoss){labSelection.boss=target.dataset.labBoss;labSelection.pull='';return true;}
 if(target?.dataset?.labSort){labSelection.sort=target.dataset.labSort;return true;}
 if(target?.dataset?.labPick){labSelection.pull=target.dataset.labPick;return true;}
 if(target?.dataset?.labSelect){
  const key=target.dataset.labSelect;
  if(!['boss','pull','metric','sort','rosterMetric'].includes(key))return false;
  labSelection[key]=target.value; if(key==='boss')labSelection.pull='';
  return true;
 }
 return false;
}
const option=(value,text,selected)=>'<option value="'+safe(value)+'"'+(value===selected?' selected':'')+'>'+safe(text)+'</option>';
const roleBadge=role=>'<span class="lab-role lab-role-'+safe(role)+'">'+safe(roleText(role))+'</span>';
function pointsToPath(points,rect,maxX,maxY){
 const [x0,y0,w,h]=rect;
 return points.map((p,i)=>{
  const x=x0+((p[0]-points[0][0])/Math.max(1,maxX))*w;
  const y=y0+h-(p[1]/Math.max(1,maxY))*h;
  return (i?'L':'M')+x.toFixed(1)+' '+y.toFixed(1);
 }).join(' ');
}
function lineChart(lines,labelText){
 const candidates=(lines||[]).filter(s=>Array.isArray(s.points)&&s.points.length>1).slice(0,8);
 if(!candidates.length)return '<div class="lab-chart-empty"><span>⌁</span><strong>Timeline samples unavailable</strong><p>WCL returned encounter totals but no usable time-series graph for this pull. The guild DPS and damage totals below are real, not estimated chart data.</p></div>';
 const parsed=candidates.map(s=>({...s,points:s.points.filter(p=>Array.isArray(p)&&val(p[0])!==null&&val(p[1])!==null)}))
  .filter(s=>s.points.length>=2);
 if(!parsed.length)return '<div class="lab-chart-empty">Time-series points unavailable for this encounter.</div>';
 const maxY=Math.max(1,...parsed.flatMap(s=>s.points.map(p=>p[1])));
 const minX=Math.min(...parsed.flatMap(s=>s.points.map(p=>p[0])));
 const maxX=Math.max(...parsed.flatMap(s=>s.points.map(p=>p[0])))-minX||1;
 const rect=[52,16,825,228];const axisY=[0,.25,.5,.75,1].map(f=>{
  const y=rect[1]+rect[3]*(1-f);return '<line x1="52" y1="'+y+'" x2="878" y2="'+y+'" class="lab-gridline"/>'+
   '<text x="42" y="'+(y+4)+'" text-anchor="end" class="lab-axis">'+safe(compact(maxY*f))+'</text>';
 }).join('');
 const linesSvg=parsed.map((s,i)=>{
  const coords=s.points.map(p=>[p[0]-minX,p[1]]);
  const d=pointsToPath(coords,rect,maxX,maxY);
  const stroke=graphColor[i%graphColor.length];
  return '<path d="'+d+'" fill="none" stroke="'+stroke+'" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" opacity=".95"><title>'+safe(s.name)+' · Warcraft Logs '+safe(labelText)+' graph</title></path>';
 }).join('');
 return '<div class="lab-graph-box"><svg class="lab-graph" role="img" aria-label="'+safe(labelText)+' over the encounter from Warcraft Logs data" viewBox="0 0 910 277" preserveAspectRatio="xMidYMid meet">'+
  axisY+linesSvg+'<text x="52" y="270" class="lab-axis">Start</text><text x="878" y="270" text-anchor="end" class="lab-axis">End · WCL timeline</text></svg>'+
  '<div class="lab-legend">'+parsed.map((s,i)=>'<span><i style="background:'+graphColor[i%graphColor.length]+'"></i>'+safe(s.name)+'</span>').join('')+'</div></div>';
}
function barChart(pulls,selected){
 if(!pulls.length)return '<div class="lab-chart-empty">No encounters recorded.</div>';
 const rows=pulls.slice().sort((a,b)=>a.date.localeCompare(b.date)||a.id-b.id).slice(-48);
 const top=Math.max(1,...rows.map(p=>p.totals.raidDps??0));
 return '<div class="lab-bars" role="group" aria-label="Guild DPS by boss pull">'+rows.map((p,i)=>{
  const v=p.totals.raidDps??0,hit=p.key===selected;
  const h=Math.max(5,Math.round(100*v/top));
  return '<button class="lab-bar '+(hit?'selected ':'')+(p.kill?'kill':'wipe')+'" data-lab-pick="'+safe(p.key)+'" title="'+safe(p.boss)+' · '+(p.kill?'Kill':'Wipe')+' · '+safe(num(v))+' guild DPS" aria-label="'+safe(p.boss)+' pull '+(i+1)+' '+num(v)+' guild DPS">'+
    '<i style="height:'+h+'%"></i><span>'+String(i+1)+'</span></button>';
 }).join('')+'</div>'+
 '<div class="lab-bar-legend"><span><i class="kill"></i>Kill</span><span><i class="wipe"></i>Wipe</span><span>Click a bar to inspect that pull</span></div>';
}
function selection(pulls,bosses){
 let boss=labSelection.boss;
 if(boss!=='all'&&!bosses.some(b=>b.key===boss))boss='all';
 const filtered=boss==='all'?pulls:pulls.filter(p=>[p.encounterID,p.difficulty??'',p.size??''].join(':')===boss);
 const current=filtered.find(p=>p.key===labSelection.pull)||filtered[0]||null;
 return {boss,pulls:filtered,current};
}
function controls(lab,sel){
 return '<div class="lab-controls"><label>ENCOUNTER'+
  '<select data-lab-select="boss">'+option('all','All logged bosses',sel.boss)+lab.bosses.map(b=>option(b.key,b.name+' · '+b.size+' raiders · '+b.pulls+' pulls',sel.boss)).join('')+'</select></label>'+
  '<label>SELECT PULL<select data-lab-select="pull">'+sel.pulls.map((p,i)=>option(p.key,'#'+(sel.pulls.length-i)+' · '+p.boss+' · '+(p.kill?'KILL':'WIPE')+' · '+shortTime(p.durationMs),sel.current?.key)).join('')+'</select></label></div>';
}
function playerRows(pull,profiles=[]){
 const rows=(pull?.players||[]).slice().sort((a,b)=>(b[labSelection.sort]??-1)-(a[labSelection.sort]??-1));
 const max=Math.max(1,...rows.map(p=>val(p[labSelection.sort])??0));
 return '<div class="lab-table-wrap"><table class="lab-table"><thead><tr><th>RAIDER</th>'+
  [['damage','DAMAGE'],['dps','DPS'],['healing','HEALING'],['hps','HPS'],['taken','TAKEN'],['casts','CASTS'],['deaths','DEATHS'],['rankPercent','WCL PARSE']]
  .map(([key,t])=>'<th><button class="lab-sort'+(labSelection.sort===key?' active':'')+'" data-lab-sort="'+key+'">'+t+(labSelection.sort===key?' ▾':'')+'</button></th>').join('')+
 '</tr></thead><tbody>'+rows.map(p=>'<tr>'+
  '<td><div class="lab-player">'+portraitForName(p.name,profiles,'sm')+'<span class="lab-player-copy"><strong>'+safe(p.name)+'</strong>'+roleBadge(p.role)+'</span></div></td>'+
  '<td class="lab-bar-cell"><div><strong>'+num(p.damage)+'</strong>'+bar(p[labSelection.sort],max)+'</div></td>'+
  '<td>'+fix(p.dps)+'</td><td>'+num(p.healing)+'</td><td>'+fix(p.hps)+'</td>'+
  '<td>'+num(p.taken)+'</td><td>'+num(p.casts)+'</td><td>'+num(p.deaths)+'</td>'+
 '<td class="lab-parse '+(p.rankPercent>=95?'lab-orange':p.rankPercent>=75?'lab-purple':'')+'">'+(p.rankPercent===null?'—':fix(p.rankPercent)+'%')+'</td></tr>').join('')+
  '</tbody></table></div>';
}
function abilityTable(abilities){
 const rows=(abilities||[]).filter(x=>val(x.total)>0).slice(0,10);
 if(!rows.length)return '<p class="lab-muted">Ability-level damage breakdown is not available from this report.</p>';
 const max=Math.max(...rows.map(r=>r.total),1);
 return '<div class="lab-abilities">'+rows.map((a,i)=>'<div class="lab-ability"><span>'+String(i+1).padStart(2,'0')+'</span><strong>'+safe(a.name)+'</strong><div class="lab-mini-track">'+bar(a.total,max)+'</div><b>'+compact(a.total)+'</b></div>').join('')+'</div>';
}
function deathList(events){
 if(!events?.length)return '<p class="lab-muted">No death events available for this pull. Absence of an event is not proof nobody died.</p>';
 return '<div class="lab-death-list">'+events.slice(0,18).map(e=>'<div><span>✝</span><strong>'+safe(e.name)+'</strong><small>'+shortTime(e.timeMs)+'</small></div>').join('')+'</div>';
}
function aggregateRoster(pulls){
 const map=new Map();
 for(const pull of pulls){
  for(const p of pull.players){
   const key=p.id||p.name.toLowerCase();
   const rec=map.get(key)||{name:p.name,role:p.role,pulls:0,kills:0,damage:0,healing:0,taken:0,casts:0,deaths:0,
    rankedDps:[],rankedHps:[],parses:[]};
   rec.pulls++;if(pull.kill)rec.kills++;
   rec.damage+=val(p.damage)??0;rec.healing+=val(p.healing)??0;
   rec.taken+=val(p.taken)??0;rec.casts+=val(p.casts)??0;
   rec.deaths+=val(p.deaths)??0;
   if(pull.kill){
    if(val(p.dps)!==null)rec.rankedDps.push(p.dps);
    if(val(p.hps)!==null)rec.rankedHps.push(p.hps);
    if(val(p.rankPercent)!==null)rec.parses.push(p.rankPercent);
   }
   if(rec.role==='unknown'&&p.role!=='unknown')rec.role=p.role;
   map.set(key,rec);
  }
 }
 return [...map.values()].map(r=>({...r,avgDps:avg(r.rankedDps),avgHps:avg(r.rankedHps),
   bestParse:r.parses.length?Math.max(...r.parses):null}));
}
function rosterTable(pulls,profiles=[]){
 const rows=aggregateRoster(pulls);
 const key=labSelection.rosterMetric;
 rows.sort((a,b)=>(b[key]??0)-(a[key]??0));
 return '<div class="lab-roster-head"><p>Aggregated across the selected boss scope. Includes wipe pulls for total damage and healing; average DPS/HPS uses kills only.</p><label>SORT BY <select data-lab-select="rosterMetric">'+
  [['damage','Total damage'],['healing','Total healing'],['avgDps','Average kill DPS'],['avgHps','Average kill HPS'],['pulls','Pulls attended'],['taken','Damage taken'],['deaths','Deaths recorded'],['bestParse','Best WCL parse']]
  .map(([k,t])=>option(k,t,key)).join('')+'</select></label></div>'+
  '<div class="lab-roster-grid">'+rows.slice(0,30).map((r,i)=>
   '<div class="lab-roster-card"><span class="lab-roster-index">'+String(i+1).padStart(2,'0')+'</span><div class="lab-roster-person">'+portraitForName(r.name,profiles,'sm')+'<span class="lab-roster-copy"><strong>'+safe(r.name)+'</strong>'+roleBadge(r.role)+'</span></div>'+
   '<div class="lab-roster-number"><strong>'+compact(r[key])+'</strong><small>'+safe(({damage:'damage',healing:'healing',avgDps:'avg kill DPS',avgHps:'avg kill HPS',pulls:'pulls',taken:'damage taken',deaths:'recorded deaths',bestParse:'best WCL parse'})[key])+'</small></div></div>'
  ).join('')+'</div>';
}
function progression(bosses){
 if(!bosses.length)return '<p class="lab-muted">More encounter history will appear after future reports.</p>';
 return '<div class="lab-boss-grid">'+bosses.map(b=>{
  const rate=b.successRate??0;
  return '<article class="lab-boss-card"><div class="lab-boss-upper"><div><small>ENCOUNTER · '+safe(b.size??'—')+' PLAYERS</small><h4>'+safe(b.name)+'</h4></div><span>'+b.kills+' K / '+b.wipes+' W</span></div>'+
    '<div class="lab-boss-trio"><div><b>'+num(b.bestRaidDps)+'</b><small>BEST RAID DPS</small></div><div><b>'+num(b.totalDamage)+'</b><small>TOTAL DAMAGE</small></div><div><b>'+shortTime(b.fastestKillMs)+'</b><small>FASTEST KILL</small></div></div>'+
    '<div class="lab-progress-label"><span>Kill conversion</span><b>'+fix(rate)+'%</b></div><div class="lab-track"><i style="width:'+rate+'%"></i></div>'+
    '<button data-lab-boss="'+safe(b.key)+'" class="lab-boss-open">Inspect '+num(b.pulls)+' pulls ↗</button></article>';
 }).join('')+'</div>';
}
function fightInspector(pull,profiles=[]){
 if(!pull)return '<div class="lab-empty">No verified boss pulls are available.</div>';
 return '<div class="lab-inspector">'+
  '<div class="lab-inspector-heading"><div><small>SELECTED ENCOUNTER</small><h3>'+safe(pull.boss)+'</h3><div class="lab-tags">'+pill(pull.kill?'BOSS DEFEATED':'WIPE',pull.kill)+label('Duration',shortTime(pull.durationMs))+label('Players',num(pull.playerCount))+'</div></div>'+
   link(pull.url,'Full WCL report')+'</div>'+
  '<div class="lab-inspector-kpis">'+field('TOTAL RAID DAMAGE',compact(pull.totals.damage),'Group damage across this pull')+
   field('GUILD DPS',num(pull.totals.raidDps),'Entire group ÷ fight seconds')+
   field('TOTAL HEALING',compact(pull.totals.healing),'Logged effective healing')+
   field('GUILD HPS',num(pull.totals.raidHps),'Entire group ÷ fight seconds')+
   field('DAMAGE TAKEN',compact(pull.totals.taken),'Where available from WCL')+
   field('DEATHS',num(pull.totals.deaths),'Where available from WCL')+'</div>'+
  '<section class="lab-inner">'+title('Fight Timeline','Actual Warcraft Logs graph samples, never simulated')+
  '<div class="lab-tabs">'+[['damage','Damage done'],['healing','Healing done'],['taken','Damage taken']].map(([key,name])=>
   '<label class="'+(labSelection.metric===key?'active':'')+'"><input type="radio" name="lab-metric" value="'+key+'" data-lab-select="metric"'+(labSelection.metric===key?' checked':'')+'>'+name+'</label>').join('')+'</div>'+
  lineChart(pull.graphs?.[labSelection.metric]||[],labSelection.metric)+'</section>'+
  '<section class="lab-inner">'+title('Player Performance','Every logged player in the selected pull')+playerRows(pull,profiles)+'</section>'+
  '<div class="lab-detail-grid"><section class="lab-inner">'+title('Top Damage Abilities','Report-wide spell contribution')+abilityTable(pull.abilities)+'</section>'+
  '<section class="lab-inner">'+title('Death Events','Timestamped events reported by Warcraft Logs')+deathList(pull.deathEvents)+'</section></div></div>';
}
export function renderCombatLab(data,localPreview=false,profiles=[]){
 const lab=!localPreview?data?.lab:null;
 if(!lab||!Array.isArray(lab.pulls)||!lab.pulls.length){
  return '<section class="lab-shell lab-awaiting"><div class="lab-kicker">ABYSS / WAR ROOM</div>'+
   '<h2>Combat Analytics Lab</h2><p>No verified combat pulls are available in this dataset. This lab populates with authenticated public Warcraft Logs encounter records after the next successful synchronization.</p></section>';
 }
 const all=lab.pulls||[],bosses=lab.bosses||[],o=lab.overview||{};
 const sel=selection(all,bosses),demo=data?.demo===true;
 return '<section class="lab-shell" id="combat-lab">'+
  (demo?'<div class="lab-demo-warning">SHOWCASE MODE · ALL COMBAT FIGURES, GRAPHS, CHARACTERS AND ENCOUNTERS ARE SYNTHETIC DEMONSTRATION DATA</div>':'')+
  '<div class="lab-banner"><div><div class="lab-kicker"><i></i> ABYSS / THE WAR ROOM <span>•</span> '+(demo?'ILLUSTRATIVE PREVIEW':'LIVE ARCHIVE')+'</div>'+
  '<h2>Combat Analytics Lab</h2><p>Pull-by-pull intelligence. Real guild damage, throughput, fight timelines, raid performance and progression from verified public Warcraft Logs.</p></div>'+
  '<div class="lab-banner-count"><b>'+num(o.pulls)+'</b><span>LOGGED BOSS PULLS</span></div></div>'+
  '<div class="lab-stats">'+field('TOTAL RAID DAMAGE',compact(o.totalDamage),'Across kills + wipes')+
  field('MEDIAN GUILD DPS',num(o.medianRaidDps),'Across all recorded pulls')+
  field('BOSS KILLS',num(o.kills),'Verified encounter victories')+
  field('WIPE COUNT',num(o.wipes),'All logged boss attempts')+
  field('KILL RATE',o.successRate===null?'—':fix(o.successRate)+'%','Successful boss pulls')+
  field('TIME IN COMBAT',num(Math.round((o.totalCombatSeconds??0)/60))+'m','Logged boss-fight minutes')+'</div>'+
  (o.duplicatesSkipped?'<p class="lab-dedupe-note">DATA QUALITY · '+num(o.duplicatesSkipped)+' duplicate WCL report uploads excluded from pull totals.</p>':'')+
  '<section class="lab-panel">'+title('Boss Progression','Kill conversion, fastest kills, total group damage and peak guild DPS')+progression(bosses)+'</section>'+
  '<section class="lab-panel">'+title('Raid Throughput — Every Pull','Group DPS = combined logged damage ÷ elapsed fight duration. Includes wipes and kills.')+
    controls(lab,sel)+barChart(sel.pulls,sel.current?.key)+'</section>'+
  '<section class="lab-panel lab-pull">'+fightInspector(sel.current,profiles)+'</section>'+
  '<section class="lab-panel">'+title('Raider Leaderboard','Measured raid contributions across the current encounter filter')+rosterTable(sel.pulls,profiles)+'</section>'+
  '<div class="lab-disclaimer">SOURCE · Warcraft Logs API v2 · Public encounters only. Damage and HPS values are calculated from recorded combat tables; rankings, parses, avoids and cooldown coverage are not inferred without matching API records. Pull time-series graphs appear only when WCL supplies actual samples. Guild totals reflect all returned player actors, not additional unreported sources.</div>'+
  '</section>';
}
export function renderCharacterLab(data,profile){
 const lab=data?.lab;if(!lab?.pulls?.length||!profile?.id)return '';
 const r=characterCombatStats(lab,profile.id);if(!r.pulls)return '';
 const history=r.fights.slice().reverse().slice(-24);
 const max=Math.max(1,...history.map(x=>x.dps??0));
 const chart='<div class="lab-personal-trend">'+history.map((x,i)=>
  '<a href="'+safe(/^https:\/\/forever\.warcraftlogs\.com\/reports\/[A-Za-z0-9]{8,32}#fight=\d+$/.test(x.url)?x.url:'#logs')+'" target="_blank" rel="noopener noreferrer" title="'+safe(x.boss)+' · '+num(x.dps)+' DPS · '+num(x.hps)+' HPS" style="height:'+Math.max(7,Math.round(100*(x.dps||0)/max))+'%"><span>'+String(i+1)+'</span></a>').join('')+'</div>';
 return '<section class="lab-profile"><div class="lab-profile-heading"><div class="lab-kicker">VERIFIED WARCRAFT LOGS · PERSONAL COMBAT RECORD</div><h2>Raider Analytics</h2><p>Combat statistics for '+safe(profile.name)+' across verified public pulls.</p></div>'+
 '<div class="lab-stats">'+field('BEST KILL DPS',num(r.bestDps),'Highest measured kill')+
  field('MEDIAN KILL DPS',num(r.medianDps),'Comparable logged kills')+
  field('BEST KILL HPS',num(r.bestHps),'Highest measured kill')+
  field('RECORDED PULLS',num(r.pulls),num(r.kills)+' kills · '+num(r.wipes)+' wipes')+
  field('SURVIVAL RATE',r.survivalRate===null?'—':fix(r.survivalRate)+'%','Only pulls with death records')+
  field('BEST WCL PARSE',r.bestParse===null?'—':fix(r.bestParse)+'%','Verified official percentile')+
  field('MEDIAN PARSE',r.medianParse===null?'—':fix(r.medianParse)+'%','Across ranked boss kills')+
  field('LATEST WCL RANK',r.currentRank===null?'—':'#'+num(r.currentRank),r.currentRankOutOf?'Of '+num(r.currentRankOutOf)+' on WCL':'As last synchronized')+'</div>'+
  '<div class="lab-panel">'+title('Personal DPS Trajectory','Measured DPS on boss kills, oldest to newest')+
  (history.length?chart:'<p class="lab-muted">No boss-kill samples for this character yet.</p>')+'</div>'+
  '<div class="lab-panel">'+title('Encounter Ledger','Linked player contribution and full fight details')+
  '<div class="lab-table-wrap"><table class="lab-table"><thead><tr><th>ENCOUNTER</th><th>DPS</th><th>HPS</th><th>PARSE</th><th>DAMAGE</th><th>HEALING</th><th>TAKEN</th><th>DEATHS</th><th>LOG</th></tr></thead><tbody>'+
  r.fights.slice(0,30).map(x=>'<tr><td>'+safe(x.boss)+'</td><td>'+num(x.dps)+'</td><td>'+num(x.hps)+'</td><td>'+(x.rankPercent===null?'—':fix(x.rankPercent)+'%')+'</td><td>'+compact(x.damage)+'</td><td>'+compact(x.healing)+'</td><td>'+compact(x.taken)+'</td><td>'+num(x.deaths)+'</td><td>'+link(x.url,'Open')+'</td></tr>').join('')+
  '</tbody></table></div></div>'+
  '<p class="lab-muted">Percentiles and ranks are displayed only when Warcraft Logs publishes official ranking values for that encounter; unranked kills show —. Rankings can change as new public parses are processed. Damage timelines and raidwide comparisons are available in Combat Insights → War Room.</p></section>';
}
export function renderSessionCombatLab(data,session){
 const lab=data?.lab;if(!lab?.pulls?.length)return '';
 const wcl=data?.sessions?.find(s=>s.id===session.id);
 const reports=new Set((wcl?.reports||[]).map(x=>x.code));
 if(!reports.size)return '';
 const pulls=lab.pulls.filter(p=>reports.has(p.code));
 if(!pulls.length)return '';
 return '<section class="lab-session"><div class="lab-kicker">WAR ROOM / SESSION ANALYTICS</div><h2>Raid Pull Summary</h2>'+
 '<div class="lab-stats">'+field('PULLS',num(pulls.length),'Logged boss attempts')+field('GUILD DAMAGE',compact(sum(pulls.map(x=>x.totals.damage))),'Kills + wipes')+
 field('GUILD HEALING',compact(sum(pulls.map(x=>x.totals.healing))),'Logged effective healing')+
 field('BEST GUILD DPS',num(Math.max(0,...pulls.map(x=>x.totals.raidDps||0))),'Single boss pull')+'</div>'+
 '<div class="lab-table-wrap"><table class="lab-table"><thead><tr><th>BOSS</th><th>RESULT</th><th>DURATION</th><th>GUILD DPS</th><th>TOTAL DAMAGE</th><th>HEALING</th><th>FULL LOG</th></tr></thead><tbody>'+
 pulls.map(p=>'<tr><td>'+safe(p.boss)+'</td><td>'+pill(p.kill?'KILL':'WIPE',p.kill)+'</td><td>'+shortTime(p.durationMs)+'</td><td>'+num(p.totals.raidDps)+'</td><td>'+compact(p.totals.damage)+'</td><td>'+compact(p.totals.healing)+'</td><td>'+link(p.url)+'</td></tr>').join('')+
 '</tbody></table></div></section>';
}
