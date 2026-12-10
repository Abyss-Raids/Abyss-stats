import {assemble, unwrapImports} from './parser.js';
import {createCatalog} from './catalog.js';
import {readPlusOneArchive} from './archive-reader.js';
import {selectArchiveSources} from './archive-imports.js';
import {normalizeItemMetadata,normalizeIcon,itemMetadataURL} from './item-metadata.js';
import {enchantDisplayName,normalizeRemoteEnchant} from './enchant-names.js';
import {emptyWarcraftLogs} from './warcraftlogs-data.js';
import {renderCombatInsights,renderCharacterPerformance,renderSessionCombat} from './warcraftlogs-view.js';
import {renderSessionCombatLab,handleCombatLabEvent} from './combat-lab.js';
import {characterCombatStats} from './combat-analytics.js';
import {characterAvatar,portraitForName,classBadge} from './character-portraits.js';

const el=id=>document.getElementById(id);
const safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const n=v=>Number(v||0).toLocaleString('en-US');
const date=v=>{if(!v)return 'Date unknown';const d=new Date(v);return Number.isFinite(d.valueOf())?d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):'Date unknown';};
const pct=v=>v===null||v===undefined?'—':`${Math.round(v*100)}%`;
const numFmt=v=>v===null||v===undefined?'—':Number(v).toFixed(1);
const str=v=>String(v??'');
const keyName=v=>str(v).trim().toLowerCase();
const CLASS_LIST=['ALL CLASSES','WARRIOR','PALADIN','HUNTER','ROGUE','PRIEST','SHAMAN','MAGE','WARLOCK','DRUID'];
const SLOT_LEFT=[1,2,3,15,5,9,10,6,16,17],SLOT_RIGHT=[4,7,8,11,12,13,14,19,18];
const className=v=>v==='Unknown'||!v?'Unknown':str(v).charAt(0).toUpperCase()+str(v).slice(1).toLowerCase();
const classToken=v=>str(v).toUpperCase().replace(/[^A-Z]/g,'');
const state={page:'overview',id:'',tab:'loot',q:'',filter:'all',filter2:'all',sortKey:'',sortDir:-1,pageNum:0,snapshot:'',localPreview:false,loading:false,records:{},manifest:null,overview:null,characters:[],sessions:[],items:[],identity:{},itemMap:new Map(),wcl:null,error:''};
const cache=new Map();
const routes={overview:'GUILD OVERVIEW',characters:'THE ARMORY',sessions:'RAID CHRONICLES',items:'LOOT TREASURY',rolls:'ROLL ANALYZER',logs:'COMBAT INSIGHTS',statistics:'GUILD STATISTICS',character:'CHARACTER ARMORY',session:'SESSION RECORD',item:'ITEM RECORD'};
// Per-device reading preference. Scaling is applied to CSS typography rather
// than to entire panels, which keeps armor icons and other artwork at their sizes.
const FONT_STORAGE_KEY='fate.fontScale.v1';
let fontScale=100;
function changeFontScale(value){
 const v=Math.min(160,Math.max(100,Number(value)||100));
 fontScale=Math.round(v/5)*5;
 document.documentElement.style.setProperty('--fate-font-scale',String(fontScale/100));
 const range=el('font-scale-range');if(range)range.value=String(fontScale);
 for(const id of ['font-scale-display','font-range-output'])if(el(id))el(id).textContent=`${fontScale}%`;
 for(const button of document.querySelectorAll('[data-font-scale]'))button.setAttribute('aria-pressed',String(Number(button.dataset.fontScale)===fontScale));
 try{localStorage.setItem(FONT_STORAGE_KEY,String(fontScale));}catch(_){} // private browsing may disable storage
}
function closeFontSettings(){const panel=el('font-settings-panel'),button=el('font-settings-button');
 if(panel)panel.hidden=true;if(button)button.setAttribute('aria-expanded','false');}
function initFontSettings(){
 let stored=100;try{stored=Number(localStorage.getItem(FONT_STORAGE_KEY))||100;}catch(_){}
 changeFontScale(stored);
 const button=el('font-settings-button'),panel=el('font-settings-panel');
 button.addEventListener('click',()=>{const opening=panel.hidden;panel.hidden=!opening;button.setAttribute('aria-expanded',String(opening));if(opening)el('font-scale-range').focus();});
 el('font-scale-range').addEventListener('input',e=>changeFontScale(e.target.value));
 for(const preset of document.querySelectorAll('[data-font-scale]'))preset.addEventListener('click',()=>changeFontScale(preset.dataset.fontScale));
 el('font-reset').addEventListener('click',()=>changeFontScale(100));
 document.addEventListener('pointerdown',e=>{if(!el('font-controls').contains(e.target))closeFontSettings();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){closeFontSettings();button.focus();}});
}
initFontSettings();
let toastTimer;
function toast(message){const box=el('toast');box.textContent=message;box.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>box.classList.remove('show'),4500);}
async function getJSON(path){if(cache.has(path))return cache.get(path);const p=fetch(path,{cache:'no-store'}).then(r=>{if(!r.ok)throw Error(`HTTP ${r.status}: ${path}`);return r.json();});cache.set(path,p);try{return await p;}catch(e){cache.delete(path);throw e;}}
const url=(v,kind)=>`data/${kind}/${encodeURIComponent(v)}.json`;
function contextItem(item){
 if(!item)return null;
 const meta=state.itemMap.get(String(item.id));
 if(!meta)return item;
 const recordedName=str(item.name).trim();
 const hasRecordedName=recordedName&&recordedName!=='Unknown item'&&!/^Item #\d+$/.test(recordedName);
 // A gear snapshot is an item-instance record. Keep its captured appearance
 // metadata authoritative, then fill only missing fields from the item index.
 return {...item,name:hasRecordedName?recordedName:(meta.name||recordedName),
  quality:item.quality??meta.quality,icon:item.icon||meta.icon,
  iconUrl:item.iconUrl||meta.iconUrl,iconFileID:item.iconFileID??meta.iconFileID};
}
function iconFilename(icon){const base=str(icon).replaceAll('\\','/').split('/').pop().replace(/\.(jpg|png|blp|jpeg|tga)$/i,'').toLowerCase();return /^[a-z0-9_]+$/.test(base)&&/[a-z]/.test(base)?base:'';}
function itemURL(item){return Number.isSafeInteger(Number(item?.id))&&Number(item.id)>0?`https://www.wowhead.com/forever/item=${Number(item.id)}`:'';}
function quality(item){if(item?.quality===null||item?.quality===undefined||item?.quality==='')return '';const q=Number(item.quality);return Number.isInteger(q)&&q>=0&&q<=7?`q${q}`:'';}
function wowAttrs(item,iconize=false){const ench=Number.isSafeInteger(item?.enchantID)&&item.enchantID>0?`&amp;ench=${item.enchantID}`:'';return itemURL(item)?`data-wowhead="item=${Number(item.id)}&amp;domain=forever${ench}" data-wh-iconize-link="${iconize?'true':'false'}" ${iconize?'data-wh-icon-size="large"':''}`:'';}
function art(it,style=''){
 const item=contextItem(it)||{},name=safe(item.name||'Unknown item');
 const slug=iconFilename(item.icon),direct=normalizeIcon(item.iconUrl)|| (slug?`https://wow.zamimg.com/images/wow/icons/large/${slug}.jpg`:'');
 const href=itemURL(item),id=Number(item.id),needsLookup=Number.isSafeInteger(id)&&id>0;
 const content=(direct?`<img loading="lazy" decoding="async" alt="" src="${safe(direct)}" onerror="this.remove()">`:'')+'<span class="placeholder" aria-hidden="true">✧</span>';
 const attrs=href?`href="${href}" target="_blank" rel="noopener noreferrer" ${wowAttrs(item,!direct)} data-wh-rename-link="false"`:'href="#" role="img"';
 return `<a class="item-art ${quality(item)} ${style}" ${attrs} ${needsLookup?`data-item-icon-id="${id}"`:''} aria-label="${name}${href?' — view on Wowhead Forever':''}">${content}</a>`;
}
function itemLabel(it){const item=contextItem(it)||{};const valid=Number.isSafeInteger(Number(item.id))&&Number(item.id)>0;return itemURL(item)?`<a class="item-text ${quality(item)}" ${valid?`data-item-meta-id="${Number(item.id)}"`:''} href="${itemURL(item)}" ${wowAttrs(item,false)} target="_blank" rel="noopener noreferrer">${safe(item.name||'Unknown item')}</a>`:`<span class="item-text ${quality(item)}">${safe(item.name||'Unknown item')}</span>`;}
function itemLine(item,sub='',large=false){return `<div class="item-line">${art(item,large?'large':'')}<div><div class="row-title">${itemLabel(item)}</div>${sub?`<div class="row-sub">${sub}</div>`:''}</div></div>`;}
function avatar(person,size=''){return person&&typeof person==='object'?characterAvatar(person,size):portraitForName(person,state.characters,size);}
function cls(v){return classBadge(v);}
function tag(mode){const m=str(mode||'Unknown');const k=/off/i.test(m)?'off':/transmog/i.test(m)?'transmog':/pass/i.test(m)?'pass':'';return `<span class="tag ${k}">${safe(m)}</span>`;}
function empty(title='Nothing recorded yet',msg='Session data will appear when the guild publishes exports.'){return `<div class="empty"><span class="empty-symbol">✧</span><strong>${safe(title)}</strong>${safe(msg)}</div>`;}
function head(eyebrow,title,sub,extra=''){return `<header class="page-head"><div><div class="eyebrow">${safe(eyebrow)}</div><h1>${safe(title)}</h1><p>${safe(sub)}</p></div>${extra}</header>`;}
function sect(title,linkPage='',linkLabel=''){return `<div class="section-title"><h2>${safe(title)}</h2>${linkPage?`<button data-page="${safe(linkPage)}">${safe(linkLabel||'EXPLORE ALL')} ↗</button>`:''}</div>`;}
function metric(label,value,foot=''){return `<div class="metric"><div class="metric-label">${safe(label)}</div><div class="metric-value">${safe(value)}</div><div class="metric-foot">${safe(foot)}</div></div>`;}
function navbtn(text,page,id='',clsName='row-action'){return `<button class="${clsName}" data-page="${safe(page)}" data-id="${safe(id)}">${safe(text)}</button>`;}
function toolbar(placeholder='Search records…',filters=[],options={}){
 return `<div class="searchbar"><div class="searchwrap"><input class="searchfield" id="search" type="search" autocomplete="off" aria-label="Search" placeholder="${safe(placeholder)}" value="${safe(state.q)}"></div>${filters.map((f,i)=>`<select id="filter-${i}" class="filter" aria-label="${safe(f.label)}">${f.options.map(v=>`<option value="${safe(v.value)}" ${str(state[i?'filter2':'filter'])===str(v.value)?'selected':''}>${safe(v.label)}</option>`).join('')}</select>`).join('')}${options.extra||''}</div>`;
}
function sortData(arr,defaultKey='',defaultDir=-1){const k=state.sortKey||defaultKey;const dir=state.sortKey?state.sortDir:defaultDir;
 if(!k)return [...arr];return [...arr].sort((a,b)=>{const x=a[k]??'',y=b[k]??'';const c=(typeof x==='number'&&typeof y==='number')?x-y:str(x).localeCompare(str(y),undefined,{numeric:true,sensitivity:'base'});return c*dir;});}
function th(title,key){return `<th><button class="sort-head" data-sort="${safe(key)}">${safe(title)} <span class="sort-arrow">${state.sortKey===key?(state.sortDir===1?'↑':'↓'):'↕'}</span></button></th>`;}
function pageSlice(rows){const pageSize=50;const pages=Math.max(1,Math.ceil(rows.length/pageSize));state.pageNum=Math.min(pages-1,state.pageNum);return {rows:rows.slice(state.pageNum*pageSize,(state.pageNum+1)*pageSize),pages};}
function paginate(total,pages){return `<div class="pagination"><span>${n(total)} matching record${total===1?'':'s'}</span><div class="pager"><button data-page-move="-1" ${state.pageNum===0?'disabled':''}>‹ PREV</button><span>${state.pageNum+1} / ${pages}</span><button data-page-move="1" ${state.pageNum===pages-1?'disabled':''}>NEXT ›</button></div></div>`;}
const matches=(...parts)=>!state.q.trim()||parts.some(s=>str(s).toLowerCase().includes(state.q.trim().toLowerCase()));
function uiTotals(){const c=state.overview?.counts||{};return `<div class="metric-grid">${metric('RECORDS OF BATTLE',n(c.sessions),'Dungeon & raid sessions')}${metric('CHRONICLED HEROES',n(c.characters),'All-time raiders')}${metric('ITEMS AWARDED',n(c.awards),'Recorded loot distributions')}${metric('RECORDED ROLLS',n(c.rolls),'Recorded player responses')}</div>`;}
function overview(){const o=state.overview||{counts:{},recentAwards:[],recentSessions:[],rollLeaders:[]};
 return `<section class="hero" aria-label="Abyss guild welcome"><span class="hero-corner a" aria-hidden="true">✧</span><span class="hero-corner b" aria-hidden="true">✧</span><div class="hero-copy"><div class="hero-kicker">WORLD OF WARCRAFT: FOREVER <span class="hero-kicker-dot">✦</span> PVE GUILD</div><div class="hero-motto">THE GUILD · THE RAID · THE RECORD</div><h1><em>ABYSS</em><span class="hero-title-sub">Guild Armory &amp; Raid Chronicles</span></h1><p>Beyond the edge, we stand together. A living record of our adventures across Azeroth: the raiders who showed up, the battles we fought, the gear we earned and the stories worth keeping.</p><div class="hero-tags"><span>PLAYER-VS-ENVIRONMENT</span><span>GUILD PROGRESSION</span><span>OPEN RAID HISTORY</span></div><div class="hero-buttons"><button class="btn-gold" data-page="characters">EXPLORE THE ARMORY ↗</button><button class="btn-outline" data-page="sessions">VIEW RAID CHRONICLES</button></div></div><img class="hero-sigil" src="assets/abyss-crest.svg" alt="" aria-hidden="true"></section>
 ${state.localPreview?'<div class="note" style="margin-top:13px">LOCAL PREVIEW · These records are temporary and have not been uploaded to GitHub.</div>':''}
 ${uiTotals()}<section class="guild-brief" aria-label="About the Abyss guild"><div class="guild-brief-item"><span class="guild-brief-num">01 / OUR WORLD</span><h2>World of Warcraft: Forever</h2><p>A PvE guild carving its own story across Azeroth, one dungeon and one raid night at a time.</p></div><div class="guild-brief-item"><span class="guild-brief-num">02 / OUR PACE</span><h2>Progress Together</h2><p>Reaching level 60 is a journey, not a race. We grow stronger and build our raid team together.</p></div><div class="guild-brief-item"><span class="guild-brief-num">03 / OUR ARCHIVE</span><h2>Every Raid Remembered</h2><p>Explore attendance, equipment, awarded loot and roll history from published PlusOne session exports.</p></div></section><div class="two-column"><section>${sect('Latest Chronicles','sessions','ALL SESSIONS')}<div class="panel card-list">${o.recentSessions?.length?o.recentSessions.map(s=>`<a class="row-link" href="#session=${encodeURIComponent(s.id)}" data-page="session" data-id="${safe(s.id)}"><span class="avatar">✦</span><div class="row-body"><div class="row-title">${safe(s.name)}</div><div class="row-sub">${date(s.start)} · ${n(s.playerCount)} raiders</div></div><span class="row-meta">${n(s.awardCount)} AWARDS<small>${n(s.gearCount)} gear captures</small></span><span class="row-arrow">›</span></a>`).join(''):empty('The chronicles await','Upload a PlusOne JSON export to begin recording your guild history.')}</div></section>
 <section>${sect('Recently Awarded','items','THE TREASURY')}<div class="panel card-list">${o.recentAwards?.length?o.recentAwards.slice(0,7).map(e=>`<div class="row-link">${art(e.item)}<div class="row-body"><div class="row-title">${itemLabel(e.item)}</div><div class="row-sub">${navbtn(e.winner||'Unknown','character',e.characterId)} · ${safe(e.sessionName)}</div></div>${tag(e.mode)}</div>`).join(''):empty('No awarded items','Recorded loot will be listed here after the first session.')}</div></section></div>
 <div class="two-column" style="margin-top:10px"><section>${sect('Guild Roll Activity','rolls','ROLL ANALYZER')}<div class="panel card-list">${o.rollLeaders?.length?o.rollLeaders.slice(0,6).map((p,i)=>`<div class="row-link"><span class="row-meta" style="width:15px;text-align:left">${i+1}</span>${avatar(p)}<div class="row-body"><div class="row-title">${navbtn(p.name,'character',p.id)}</div><div class="row-sub">${cls(p.class)} · ${n(p.rollCount)} responses</div></div><span class="row-meta">${p.averageRoll===null?'—':p.averageRoll.toFixed(1)}<small>avg. roll</small></span></div>`).join(''):empty('No roll activity')}</div></section>
 <section>${sect('The Abyss Archive')}<div class="panel panel-pad" style="line-height:1.9;color:#bbb09a"><div class="eyebrow">THE ABYSS ARCHIVE</div><p>Raid attendance, equipment snapshots, item awards, SoftRes choices and individual rolls all live together in an immutable history of original session exports.</p><p>See what your character wears today, what changed since the last raid, and who has already claimed that elusive weapon.</p><p style="color:#d2b37c">Abyss belongs to everyone who helps write its history.</p></div></section></div>`;
}
function characters(){const all=state.characters||[];const opts=CLASS_LIST.map(v=>({label:v==='ALL CLASSES'?'Every class':className(v),value:v==='ALL CLASSES'?'all':v}));
 const filtered=all.filter(p=>(state.filter==='all'||classToken(p.class)===state.filter)&&matches(p.name,p.class,p.race,p.aliases?.join(' ')));
 const rows=sortData(filtered,'lastSeen',-1);const {rows:pageRows,pages}=pageSlice(rows);
 return `${head('HALL OF HEROES','The Armory','The names behind every raid night. Active and retired heroes alike.',`<span class="count-chip">${n(all.length)} CHRONICLED</span>`)}<div class="panel">${toolbar('Search characters, classes or races…',[{label:'Filter class',options:opts}])}<div class="panel-pad" style="display:flex;justify-content:space-between;gap:15px"><span class="list-count">CLICK A CARD TO INSPECT EQUIPMENT, LOOT AND FULL RAID HISTORY</span><div style="display:flex;gap:11px;flex-wrap:wrap">${['lastSeen','awardCount','rollCount'].map((k,i)=>`<button class="sort-head" data-sort="${k}">${['RECENT','AWARDS','ROLLS'][i]} ${state.sortKey===k?(state.sortDir===-1?'↓':'↑'):'↕'}</button>`).join('')}</div></div><div class="panel-pad character-grid">${pageRows.length?pageRows.map(p=>`<button class="character-card" data-page="character" data-id="${safe(p.id)}"><div class="character-card-top">${avatar(p)}<div style="min-width:0"><strong>${safe(p.name)}</strong><div class="sub">${cls(p.class)} · ${safe(p.race)}</div></div></div><div class="character-stats"><div><b>${n(p.sessionCount)}</b><small>Sessions</small></div><div><b>${n(p.awardCount)}</b><small>Items won</small></div><div><b>${n(p.rollCount)}</b><small>Rolls</small></div></div><div class="tiny-icons">${p.gearPreview?.length?p.gearPreview.map(s=>art(s.item,'compact')).join(''):'<span class="muted">No equipment captured yet</span>'}</div></button>`).join(''):empty('No matching characters')}</div>${paginate(rows.length,pages)}</div>`;
}
function sessions(){const all=state.sessions||[];const rows=sortData(all.filter(s=>matches(s.name,s.start,s.sourceName)),'start',-1),{rows:pg,pages}=pageSlice(rows);
 return `${head('THE RAID LEDGER','Raid Chronicles','A complete session-by-session record of dungeons, raids, rewards and equipment.',`<span class="count-chip">${n(all.length)} SESSIONS</span>`)}<div class="panel">${toolbar('Search by dungeon, raid, session name or date…')}<div class="data-table-wrap"><table class="data-table"><thead><tr>${th('Session','name')}${th('Date','start')}${th('Raiders','playerCount')}${th('Awards','awardCount')}${th('Rolls','rollCount')}${th('Gear captures','gearCount')}</tr></thead><tbody>${pg.map(s=>`<tr><td>${navbtn(s.name,'session',s.id)}</td><td>${date(s.start)}</td><td>${n(s.playerCount)}</td><td>${n(s.awardCount)}</td><td>${n(s.rollCount)}</td><td>${n(s.gearCount)}</td></tr>`).join('')}</tbody></table>${pg.length?'':empty('No matching sessions')}</div>${paginate(rows.length,pages)}</div>`;
}
function items(){const all=state.items||[],withAward=state.filter==='won';const rows=sortData(all.filter(it=>(!withAward||it.awardCount>0)&&matches(it.name,it.id,it.aliases?.join(' '))),'awardCount',-1),{rows:pg,pages}=pageSlice(rows);
 return `${head('THE LOOT TREASURY','Item Ledger','Find that elusive weapon, see every recorded winner, and review attempts from across the guild.',`<span class="count-chip">${n(all.length)} ITEMS CATALOGUED</span>`)}<div class="panel">${toolbar('Find any item by name or Wowhead item ID…',[{label:'Filter items',options:[{value:'all',label:'All recorded items'},{value:'won',label:'Items awarded'}]}])}<div class="data-table-wrap"><table class="data-table"><thead><tr>${th('Item','name')}${th('Times awarded','awardCount')}${th('Unique winners','winnerCount')}${th('Roll attempts','rollCount')}${th('Soft reserves','reserveCount')}</tr></thead><tbody>${pg.map(it=>`<tr><td>${itemLine(it,`Item #${it.id||'?'} · ${it.icon?'Exported artwork':'Wowhead artwork if available'}`)}<div class="row-sub" style="margin-left:57px">${navbtn('VIEW ITEM HISTORY ↗','item',it.key)}</div></td><td>${navbtn(n(it.awardCount),'item',it.key)}</td><td>${n(it.winnerCount)}</td><td>${n(it.rollCount)}</td><td>${n(it.reserveCount)}</td></tr>`).join('')}</tbody></table>${pg.length?'':empty('No matching items')}</div>${paginate(rows.length,pages)}</div>`;
}
function rollMetrics(rows){const numeric=rows.filter(r=>r.value!==null&&Number.isFinite(Number(r.value)));const resolved=numeric.filter(r=>r.won!==null);
 const avg=numeric.length?numeric.reduce((a,r)=>a+Number(r.value),0)/numeric.length:null;
 return `<div class="roll-metrics">${metric('NUMERIC ROLLS',n(numeric.length),'Excludes pass & timeout')}${metric('AVERAGE ROLL',numFmt(avg),'Actual recorded value')}${metric('ROLL WINS',n(resolved.filter(r=>r.won===true).length),'Resolved numeric contests')}${metric('WIN RATE',pct(resolved.length?resolved.filter(r=>r.won===true).length/resolved.length:null),'Resolved numeric rolls')}</div>`;}
function rollDistribution(rows){const values=rows.filter(r=>r.value!==null&&Number(r.max)>0).map(r=>100*Number(r.value)/Number(r.max));if(!values.length)return empty('No numeric rolls for this selection');
 const bins=Array.from({length:10},(_,i)=>({name:`${i*10+1}–${(i+1)*10}`,n:0}));for(const v of values)bins[Math.max(0,Math.min(9,Math.ceil(v/10)-1))].n++;
 const max=Math.max(1,...bins.map(v=>v.n));return `<div class="distribution">${bins.map(b=>`<div class="dist-bar"><b>${b.n||''}</b><div class="dist-track"><div style="height:${b.n/max*100}%"></div></div><small>${b.name}</small></div>`).join('')}</div><div class="row-sub" style="padding:0 18px 18px">Normalized to percent of each die's maximum so mixed roll ranges compare fairly.</div>`;}
function rollTable(rows,limit=60){return `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Character</th><th>Item</th><th>Response</th><th>Roll value</th><th>Outcome</th><th>Session</th></tr></thead><tbody>${rows.slice(0,limit).map(r=>`<tr><td><div class="portrait-name">${avatar(r.player,'sm')}${navbtn(r.player,'character',r.characterId)}</div></td><td>${itemLine(r.item)}</td><td>${tag(r.mode)}</td><td style="white-space:nowrap">${r.value===null?'—':`<b>${safe(r.value)}</b> / ${safe(r.max)}`}</td><td>${r.won===true?'<span class="tag win">WON</span>':r.won===false?'<span class="tag loss">NOT WON</span>':`<span class="muted">${safe(r.status||'—')}</span>`}</td><td>${navbtn(r.sessionName,'session',r.sessionId)}<div class="row-sub">${date(r.sessionDate||r.date)}</div></td></tr>`).join('')}</tbody></table>${rows.length?'':empty('No recorded rolls')}</div>${rows.length>limit?`<div class="pagination">Showing ${limit} of ${n(rows.length)} responses. Narrow the search for more.</div>`:''}`;}
function rollMetricsFromSummary(s){return `<div class="roll-metrics">${metric('NUMERIC ROLLS',n(s?.numericRolls||0),'All recorded raid nights')}${metric('AVERAGE ROLL',numFmt(s?.avg),'Actual recorded value')}${metric('ROLL WINS',n(s?.wins||0),'Resolved numeric contests')}${metric('WIN RATE',pct(s?.winRate),'Resolved numeric rolls')}</div>`;}
function rollDistributionFromHistogram(values){if(!Array.isArray(values)||!values.some(Boolean))return empty('No numeric rolls yet');const max=Math.max(1,...values);return `<div class="distribution">${values.map((count,i)=>`<div class="dist-bar"><b>${count||''}</b><div class="dist-track"><div style="height:${100*count/max}%"></div></div><small>${i*10+1}–${(i+1)*10}</small></div>`).join('')}</div><div class="row-sub" style="padding:0 18px 18px">All-time roll percentile distribution.</div>`;}
function rolls(){const all=state.characters||[];const playerOpt=[{value:'all',label:'All raiders'},...all.filter(p=>p.rollCount).sort((a,b)=>a.name.localeCompare(b.name)).map(p=>({value:p.id,label:p.name}))];
 
 return `${head('THE DICE REMEMBER','Roll Analyzer','Analyze real recorded rolls, trends and distributions — not just the winners.')}${toolbar('Search item or raider…',[{label:'Select character',options:playerOpt}])}<div id="roll-content">${rollAnalyticsBody()}</div>`;}
function rollAnalyticsBody(){// Build concise global roll distribution from profile roll records, hydrated on demand.
 const rows=state.records.allRolls||[];const scoped=rows.filter(r=>(state.filter==='all'||r.characterId===state.filter)&&matches(r.player,r.item?.name,r.sessionName,r.mode));
 const rpt=state.records.rollReport||{};
 const isGlobal=state.filter==='all'&&!state.q.trim();
 const modeLabels=['all','Main Spec','Off Spec','Transmog','Soft Res','Pass'];
 return `${isGlobal?rollMetricsFromSummary(rpt.summary):rollMetrics(scoped)}<div class="two-column"><section>${sect('Roll Distribution')}<div class="panel">${isGlobal?rollDistributionFromHistogram(rpt.histogram):rollDistribution(scoped)}</div></section><section>${sect('Most Active Rollers')}<div class="panel panel-pad">${bars([...state.characters].filter(x=>x.rollCount).sort((a,b)=>b.rollCount-a.rollCount).slice(0,9).map(x=>({label:x.name,count:x.rollCount,id:x.id})), 'character')}</div></section></div>${sect('Recorded Roll Attempts')}<div class="panel">${rollTable(scoped,75)}<div class="pagination">Showing recent exported responses. Select a character to load their complete historical roll record.</div></div>`;}
function bars(values,page){const max=Math.max(1,...values.map(x=>x.count));return `<div class="bars">${values.map(v=>`<div class="bar-row"><span class="portrait-bar-name">${page==='character'?avatar(v.label,'sm'):''}${page?navbtn(v.label,page,v.id):safe(v.label)}</span><span class="track"><div style="width:${Math.round(100*v.count/max)}%"></div></span><b>${n(v.count)}</b></div>`).join('')||'<span class="muted">No data available.</span>'}</div>`;}
function statistics(){const all=state.characters||[],cols=[{label:'Character',key:'name'},{label:'Raid sessions',key:'sessionCount'},{label:'Items awarded',key:'awardCount'},{label:'Roll responses',key:'rollCount'},{label:'Roll wins',key:'rollWins'},{label:'Mean roll',key:'averageRoll'},{label:'Soft reserves',key:'reserveCount'}];
 const rows=sortData(all.filter(p=>matches(p.name,p.class,p.race)),'awardCount',-1),{rows:pg,pages}=pageSlice(rows);
 return `${head('THE GUILD IN NUMBERS','Guild Statistics','Sortable, searchable records of participation, awards, and the fortunes of the dice.')}${uiTotals()}<div class="two-column"><section>${sect('Most Awarded')}<div class="panel panel-pad">${bars([...all].sort((a,b)=>b.awardCount-a.awardCount).slice(0,10).map(p=>({label:p.name,count:p.awardCount,id:p.id})),'character')}</div></section><section>${sect('Raid Attendance')}<div class="panel panel-pad">${bars([...all].sort((a,b)=>b.sessionCount-a.sessionCount).slice(0,10).map(p=>({label:p.name,count:p.sessionCount,id:p.id})),'character')}</div></section></div>${sect('Complete Raider Ledger')}<div class="panel">${toolbar('Search statistical records by character or class…')}<div class="data-table-wrap"><table class="data-table"><thead><tr>${cols.map(c=>th(c.label,c.key)).join('')}</tr></thead><tbody>${pg.map(p=>`<tr><td><div class="portrait-name">${avatar(p,'sm')}<span>${navbtn(p.name,'character',p.id)}<div class="row-sub">${cls(p.class)}</div></span></div></td><td>${p.sessionCount}</td><td>${p.awardCount}</td><td>${p.rollCount}</td><td>${p.rollWins}</td><td>${numFmt(p.averageRoll)}</td><td>${p.reserveCount}</td></tr>`).join('')}</tbody></table>${pg.length?'':empty('No matching raiders')}</div>${paginate(rows.length,pages)}</div>`;}
function enchantLabel(item){
 if(!item)return '';
 const id=item.enchantID;
 if(!Number.isSafeInteger(id)||id<0)return '<span class="enchant-unrecorded">Enchant not recorded</span>';
 if(id===0)return '<span class="enchant-none">No permanent enchant</span>';
 // A permanent-enchant effect ID is NOT a spell ID. Never create a spell URL from it.
 const name=enchantDisplayName(id,item.enchantName),known=!!name;
 const label=name||'Unidentified enchantment';
 const text=`✦ <span class="enchant-title">${safe(label)}</span>`;
 const description=`Permanent enchantment: ${label} (effect ID ${id}). Hover for the equipped item's full tooltip.`;
 const hover=itemURL(item);
 // Use the existing Wowhead item tooltip with ench=ID, not a fabricated spell link.
 return hover
  ?`<a class="enchant-label enchant-link" href="${hover}" ${wowAttrs(item,false)} data-wh-color-link="false" data-wh-iconize-link="false" target="_blank" rel="noopener noreferrer" title="${safe(description)}" ${known?'':`data-unresolved-enchant="${id}"`}>${text}</a>`
  :`<span class="enchant-label" title="${safe(description)}" ${known?'':`data-unresolved-enchant="${id}"`}>${text}</span>`;
}
function gearSlot(slots,slot){
 const s=slots?.find(r=>r.slot===slot),item=s?.item||null;
 return `<div class="gear-card"><div class="gear-card-heading">${safe(s?.label||'Slot '+slot)}</div><div class="gear-card-body">${item?art(item,'large'):`<span class="item-art gear-empty"><span class="placeholder">◇</span></span>`}<div class="gear-item-info"><span class="gear-item-name" title="${safe(item?.name||'Empty slot')}">${item?itemLabel(item):'<span class="muted">Empty slot</span>'}</span>${enchantLabel(item)}</div></div></div>`;
}
function gearPanel(gear,profile){
 if(!gear)return `<div class="panel">${empty('No equipment captured','This character has no valid equipment snapshot. Previous records are never fabricated.')}</div>`;
 return `<section class="armory-box armory-v15">${sect('Equipment — Armory')}<p class="armory-subheading">Equipped at ${date(gear.capturedAt)} · Permanent enchants shown when recorded</p><div class="gear-two-columns"><div class="gear-column">${SLOT_LEFT.map(v=>gearSlot(gear.slots,v)).join('')}</div><div class="gear-column">${SLOT_RIGHT.map(v=>gearSlot(gear.slots,v)).join('')}</div></div><div class="equip-caption">${n(gear.equippedCount)} / 19 SLOTS EQUIPPED · HISTORICAL CAPTURE</div></section>`;
}
function historyPanel(p){return `<div class="panel history-box">${sect('Equipment Progression')}<label class="list-count" for="snapshot-select">VIEW EQUIPMENT FROM A RAID NIGHT</label><select id="snapshot-select" class="filter" style="width:100%;max-width:none;margin:9px 0 13px"><option value="latest" ${!state.snapshot||state.snapshot==='latest'?'selected':''}>Latest valid snapshot</option>${p.gearHistory.map((s,i)=>`<option value="${i}" ${state.snapshot===String(i)?'selected':''}>${date(s.capturedAt)} · ${safe(s.sessionName)}</option>`).join('')}</select>${p.gearHistory.length?p.gearHistory.slice(0,15).map((s,i)=>`<div class="history-entry"><span class="history-pin"></span><div class="history-content"><strong>${safe(s.sessionName)}</strong><div class="row-sub">${date(s.capturedAt)} · ${s.initial?'First recorded equipment':'Historical raid snapshot'}</div><p>${s.initial?'Initial equipment record':s.changes.length?`${s.changes.length} equipment slot${s.changes.length===1?'':'s'} changed`:'No recorded equipment changes'}</p>${s.changes.length?`<div class="change-list">${s.changes.slice(0,5).map(c=>`<div class="change-row"><span class="slot-label">${safe(c.label)}</span>${c.from?art(c.from,'compact'):'<span class="muted">Empty</span>'}<span class="arrow">→</span>${c.to?art(c.to,'compact'):'<span class="muted">Empty</span>'}</div>`).join('')}${s.changes.length>5?`<div class="row-sub">+ ${s.changes.length-5} additional changes</div>`:''}</div>`:''}</div><button class="history-btn ${state.snapshot===String(i)?'selected':''}" data-snapshot="${i}">VIEW</button></div>`).join(''):empty('No historical snapshots')}</div>`;}
function charTabs(p){
 const linked=!state.localPreview&&state.wcl?.characters?.find(c=>c.id===p.id);
 const tabs=[['loot','Loot Earned',p.awards.length],['rolls','Roll History',p.rolls.length],
  ['reserves','Soft Reserves',p.reserves.length],['sessions','Attendance',p.sessions.length],
  ['performance','Performance',linked?.kills||0]];
 return `<div class="detail-tabs">${tabs.map(([id,label,count])=>`<button data-tab="${id}" class="detail-tab ${state.tab===id?'active':''}">${label} (${count})</button>`).join('')}</div><div class="panel ${state.tab==='performance'?'wcl-tab-panel':''}">${state.tab==='loot'?charLoot(p):state.tab==='rolls'?charRolls(p):state.tab==='reserves'?charReserves(p):state.tab==='sessions'?charSessions(p):renderCharacterPerformance(state.wcl,p,state.localPreview)}</div>`;
}
function charRolls(p){const pairs=Object.entries(p.rollModes||{}).sort((a,b)=>b[1]-a[1]);
 const yearRows=Object.entries(p.rollByYear||{}).sort((a,b)=>b[0].localeCompare(a[0]));
 return `<div class="panel-pad"><div class="eyebrow">ROLL TYPE BREAKDOWN · ENTIRE CHARACTER HISTORY</div><div class="pill-list" style="margin:12px 0">${pairs.map(([mode,count])=>`<span class="pill">${safe(mode)}: <b>${n(count)}</b></span>`).join('')||'<span class="muted">No roll events recorded.</span>'}</div><div class="list-count">BY YEAR: ${yearRows.map(([y,c])=>`${safe(y)} — ${n(c)} responses`).join(' · ')||'None'}</div></div>${rollDistribution(p.rolls)}${rollTable(p.rolls,1500)}`;}
function charLoot(p){return p.awards.length?`<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Item won</th><th>Method</th><th>Session</th><th>Date</th><th>Roll / +1</th></tr></thead><tbody>${p.awards.map(a=>`<tr><td>${itemLine(a.item)}</td><td>${tag(a.mode)}</td><td>${navbtn(a.sessionName,'session',a.sessionId)}</td><td>${date(a.date)}</td><td>${a.plusOneAfter!==null?`+1 ${a.plusOneBefore} → ${a.plusOneAfter}`:'—'}</td></tr>`).join('')}</tbody></table></div>`:empty('No awarded items','Award history will appear as this character receives loot.');}
function charReserves(p){return p.reserves.length?`<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Reserved item</th><th>Session</th><th>Result</th></tr></thead><tbody>${p.reserves.map(r=>`<tr><td>${itemLine(r.item)}</td><td>${navbtn(r.sessionName,'session',r.sessionId)}</td><td>${r.consumed?'<span class="tag win">CONSUMED</span>':'<span class="tag">NOT CONSUMED</span>'}</td></tr>`).join('')}</tbody></table></div>`:empty('No SoftRes choices recorded');}
function charSessions(p){return `<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Raid night</th><th>Date</th><th>Role</th><th>Awards</th><th>Rolls</th><th>Gear captured</th></tr></thead><tbody>${p.sessions.map(s=>`<tr><td>${navbtn(s.name,'session',s.id)}</td><td>${date(s.date)}</td><td>${safe(s.role)}</td><td>${s.awards}</td><td>${s.rolls}</td><td>${s.hasGear?'YES':'—'}</td></tr>`).join('')}</tbody></table></div>`;}
function combatProfileHeadline(p){
 if(state.localPreview||!state.wcl?.lab?.pulls?.length)return '';
 const stats=characterCombatStats(state.wcl.lab,p.id);
 if(!stats.pulls)return '';
 const fmt=v=>v===null?'—':Math.round(v).toLocaleString('en-US');
 return '<div class="lab-profile-mini"><span>WARCRAFT LOGS</span>'+
  '<div><strong>'+fmt(stats.bestDps)+'</strong><small>BEST KILL DPS</small></div>'+
  '<div><strong>'+fmt(stats.medianDps)+'</strong><small>MEDIAN DPS</small></div>'+
  '<div><strong>'+fmt(stats.bestHps)+'</strong><small>BEST KILL HPS</small></div>'+
  '<div><strong>'+(stats.bestParse===null?'—':stats.bestParse.toFixed(1)+'%')+'</strong><small>BEST WCL PARSE</small></div>'+
  '<div><strong>'+(stats.currentRank===null?'—':'#'+fmt(stats.currentRank))+'</strong><small>WCL RANK</small></div>'+
  '<div><strong>'+stats.pulls+'</strong><small>BOSS PULLS</small></div></div>';
}
function character(p){if(!p)return empty('Character not found');const active=state.snapshot==='latest'||!state.snapshot?p.latestGear:p.gearHistory[Number(state.snapshot)]?.gear||p.latestGear;
 return `<button class="back-link" data-page="characters">← RETURN TO THE ARMORY</button><div class="profile-header">${avatar(p,'lg')}<div><div class="eyebrow">GUILD ARMORY · CHARACTER RECORD</div><h1>${safe(p.name)}</h1><p>${cls(p.class)} · ${safe(p.race)} · ${safe(p.characterSex)} (in-game character) · Latest role: ${safe(p.latestRole||'Unknown')}</p><div class="profile-hints"><span>LAST SEEN ${date(p.lastSeen).toUpperCase()}</span><span>${p.guid?'CHARACTER GUID MATCHED':'NAME-BASED RECORD'}</span><span>${n(p.gearHistory.length)} GEAR CAPTURES</span></div></div></div>
 ${combatProfileHeadline(p)}
  <div class="profile-metrics">${metric('SESSIONS',n(p.sessionCount),'Recorded attendance')}${metric('LOOT AWARDS',n(p.awardCount),'Items earned')}${metric('NUMERIC ROLLS',n(p.rolls.filter(r=>r.value!==null).length),'Recorded die results')}${metric('ROLL AVERAGE',numFmt(p.averageRoll),'Actual raw rolls')}${metric('SOFT RESERVES',n(p.reserveCount),'Slots across raids')}</div>
 <div class="armory-grid">${gearPanel(active,p)}${historyPanel(p)}</div><div class="profile-bottom">${charTabs(p)}</div>`;}
function session(s){if(!s)return empty('Session not found');const snapshotCount=s.members?.filter(m=>m.gear).length||0;
 return `<button class="back-link" data-page="sessions">← RETURN TO CHRONICLES</button><div class="session-hero"><div class="eyebrow">ORIGINAL SESSION RECORD</div><h1>${safe(s.name)}</h1><div class="session-facts"><span>✦ ${date(s.start)}</span><span>${n(s.players.length)} raiders</span><span>${n(s.awards.length)} awards</span><span>${n(s.rolls.length)} responses</span><span>${n(snapshotCount)} equipment captures</span></div></div>
 ${sect('The Raid Roster')}<div class="panel">${s.members?.length?`<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Raider</th><th>Class</th><th>Race</th><th>Role that night</th><th>Equipment capture</th></tr></thead><tbody>${s.members.map(m=>`<tr><td><div class="portrait-name">${avatar(m,'sm')}${navbtn(m.name,'character',m.id)}</div></td><td>${cls(m.class)}</td><td>${safe(m.race)}</td><td>${safe(m.role)}</td><td>${m.gear?`<span class="tag win">${n(m.gear.equippedCount)} / 19</span>`:'<span class="muted">Not captured</span>'}</td></tr>`).join('')}</tbody></table></div>`:`<div class="panel-pad pill-list">${s.players.map(p=>navbtn(p.name,'character',p.id,'pill')).join('')}</div>`}</div>
 ${renderSessionCombat(state.wcl,s,state.localPreview)}
  ${!state.localPreview?renderSessionCombatLab(state.wcl,s):''}
 ${sect('Loot Distributed')}<div class="panel">${s.awards?.length?`<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Item</th><th>Awarded to</th><th>Category</th><th>Boss</th><th>Date</th></tr></thead><tbody>${s.awards.map(a=>`<tr><td>${itemLine(a.item)}</td><td><div class="portrait-name">${avatar(a.winner,'sm')}${navbtn(a.winner,'character',a.characterId)}</div></td><td>${tag(a.mode)}</td><td>${safe(a.boss||'—')}</td><td>${date(a.date)}</td></tr>`).join('')}</tbody></table></div>`:empty('No recorded loot awards')}</div>
 ${sect('Rolls & Decisions')}<div class="panel">${rollTable(s.rolls,150)}</div>
 ${sect('Soft Reserve Snapshot')}<div class="panel">${s.reserves?.length?`<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Raider</th><th>Reserved item</th><th>Status</th></tr></thead><tbody>${s.reserves.map(r=>`<tr><td><div class="portrait-name">${avatar(r.raider,'sm')}${navbtn(r.raider,'character',r.characterId)}</div></td><td>${itemLine(r.item)}</td><td>${r.consumed?'<span class="tag win">CONSUMED</span>':'<span class="tag">AVAILABLE</span>'}</td></tr>`).join('')}</tbody></table></div>`:empty('No reserves recorded')}</div>`;}
function itemPage(it){if(!it)return empty('Item not found');const winners=[...new Map(it.awards.map(a=>[a.characterId,{id:a.characterId,name:a.name,count:it.awards.filter(b=>b.characterId===a.characterId).length}])).values()].sort((a,b)=>b.count-a.count);
 return `<button class="back-link" data-page="items">← RETURN TO LOOT TREASURY</button><div class="item-head">${art(it,'large')}<div><div class="eyebrow">THE ITEM LEDGER · FOREVER DATABASE</div><h1>${itemLabel(it)}</h1><p>Item #${safe(it.id||'Unknown')} · ${n(it.awards.length)} awards · ${n(winners.length)} unique winners · ${n(it.rolls.length)} recorded attempts</p></div></div><div class="metric-grid">${metric('ITEMS AWARDED',n(it.awardCount))}${metric('UNIQUE WINNERS',n(it.winnerCount))}${metric('ROLL ATTEMPTS',n(it.rollCount))}${metric('SOFT RESERVES',n(it.reserveCount))}</div>
 <div class="detail-grid"><section>${sect('Who Won This Item?')}<div class="panel card-list">${winners.length?winners.map(w=>`<div class="row-link">${avatar(w.name)}<div class="row-body"><div class="row-title">${navbtn(w.name,'character',w.id)}</div><div class="row-sub">${w.count} recorded award${w.count===1?'':'s'}</div></div><span class="row-arrow">›</span></div>`).join(''):empty('No recorded winners')}</div></section><section>${sect('Acquisition Timeline')}<div class="panel card-list">${it.awards.length?[...it.awards].reverse().map(a=>`<div class="row-link">${avatar(a.name)}<div class="row-body"><div class="row-title">${navbtn(a.name,'character',a.characterId)}</div><div class="row-sub">${navbtn(a.sessionName,'session',a.sessionId)} · ${date(a.date)}</div></div>${tag(a.mode)}</div>`).join(''):empty('Not awarded in a recorded session')}</div></section></div>
 ${sect('Every Recorded Attempt')}<div class="panel">${it.rolls.length?`<div class="data-table-wrap"><table class="data-table"><thead><tr><th>Raider</th><th>Value</th><th>Category</th><th>Outcome</th><th>Session</th></tr></thead><tbody>${[...it.rolls].reverse().slice(0,150).map(r=>`<tr><td><div class="portrait-name">${avatar(r.name,'sm')}${navbtn(r.name,'character',r.characterId)}</div></td><td>${r.value===null?'—':`${r.value} / ${r.max}`}</td><td>${tag(r.mode)}</td><td>${r.won===true?'<span class="tag win">WON</span>':r.won===false?'<span class="tag loss">NOT WON</span>':safe(r.status)}</td><td>${navbtn(r.sessionName,'session',r.sessionId)}</td></tr>`).join('')}</tbody></table></div>`:empty('No contest rolls captured')}</div>`;}
function currentPage(){if(state.page==='overview')return overview();if(state.page==='characters')return characters();if(state.page==='sessions')return sessions();if(state.page==='items')return items();if(state.page==='rolls')return rolls();if(state.page==='statistics')return statistics();if(state.page==='logs')return renderCombatInsights(state.wcl,state.localPreview,state.characters);if(state.page==='character')return character(state.records.current);if(state.page==='session')return session(state.records.current);if(state.page==='item')return itemPage(state.records.current);return overview();}

// Forever item metadata fallback. Existing export icon names always take priority.
// Promise cache deduplicates lookups across characters, loot and historical views.
// Only visible items are requested; failed lookups never interrupt page navigation.
const remoteIconCache=new Map();
const ICON_CACHE_MS=7*24*60*60*1000;
function trustedIconSource(value){
 if(typeof value!=='string')return '';
 const slug=iconFilename(value);
 if(/^https:\/\//i.test(value)){
  try{const url=new URL(value);if(/(^|\.)(?:warcraftdb\.com|thewowdb\.com|zamimg\.com|wowhead\.com)$/.test(url.hostname))return url.href;}catch(_){}
  return '';
 }
 return slug?`https://wow.zamimg.com/images/wow/icons/large/${slug}.jpg`:'';
}
function iconFromResponse(data){
 const value=data?.icon??data?.data?.icon??data?.item?.icon??data?.data?.item?.icon;
 if(typeof value==='string')return trustedIconSource(value);
 if(value&&typeof value==='object')return trustedIconSource(value.url||value.large||value.src||value.filename||value.name||'');
 return '';
}
function applyItemMetadata(id,metadata){
 // Exports remain the authority; remote records fill only missing quality/name.
 const source=state.itemMap.get(String(id));
 if(source){
  if((source.quality===null||source.quality===undefined)&&metadata.quality!==null)source.quality=metadata.quality;
  if(/^Item #\d+$/.test(String(source.name||''))&&metadata.name)source.name=metadata.name;
 }
 for(const node of document.querySelectorAll('[data-item-icon-id="'+id+'"],[data-item-meta-id="'+id+'"]')){
  if(metadata.quality!==null&&!node.classList.toString().match(/\bq[0-7]\b/))node.classList.add('q'+metadata.quality);
  if(node.classList.contains('item-text')&&/^Item #\d+$/.test(node.textContent.trim())&&metadata.name)node.textContent=metadata.name;
  if(node.classList.contains('item-art')&&metadata.iconUrl&&!node.querySelector('img')){
   const img=document.createElement('img');img.alt='';img.loading='lazy';img.decoding='async';img.src=metadata.iconUrl;node.prepend(img);
  }
 }
}
async function lookupItemIcon(id){
 if(remoteIconCache.has(id))return remoteIconCache.get(id);
 const pending=(async()=>{
  const storageKey='abyss.itemMeta.v3.'+id;
  try{const cached=JSON.parse(localStorage.getItem(storageKey)||'null');if(cached&&Date.now()-cached.at<ICON_CACHE_MS){applyItemMetadata(id,{iconUrl:cached.src||'',quality:cached.quality??null,name:cached.name||''});return cached.src||'';}}catch(_){}
  try{
   const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),7500);
   let meta={iconUrl:'',quality:null,name:''};
   const endpoints=[
    itemMetadataURL(id),
    'https://thewowdb.com/api/v1/tooltip/forever/item/'+id,
    'https://umbralmarket.com/api/forever/v1/item/'+id+'/tooltip'
   ];
   try{
    for(const endpoint of endpoints){
     let candidate=null;
     try{const response=await fetch(endpoint,{signal:controller.signal});if(response.ok)candidate=normalizeItemMetadata(await response.json());}catch(_){}
     if(candidate){
      meta={iconUrl:meta.iconUrl||candidate.iconUrl,quality:meta.quality??candidate.quality,name:meta.name||candidate.name};
     }
     if(meta.iconUrl&&meta.quality!==null)break;
    }
   }finally{clearTimeout(timeout);}
   const src=meta.iconUrl;
   if(src||meta.quality!==null){try{localStorage.setItem(storageKey,JSON.stringify({src,quality:meta.quality,name:meta.name,at:Date.now()}));}catch(_){}}
   applyItemMetadata(id,meta);
   return src;
  }catch(_){return '';}
 })();
 remoteIconCache.set(id,pending);
 return pending;
}
// If an exported icon URL is stale, fall back to the live item-ID resolver.
document.addEventListener('error',event=>{
 const img=event.target;
 if(!(img instanceof HTMLImageElement))return;
 const node=img.closest('.item-art[data-item-icon-id]');
 if(!node||node.dataset.iconFallback==='1')return;
 node.dataset.iconFallback='1';img.remove();
 const id=Number(node.dataset.itemIconId);
 if(!Number.isSafeInteger(id)||id<=0)return;
 void lookupItemIcon(id).then(src=>{
  if(!src||!node.isConnected||node.querySelector('img'))return;
  const next=document.createElement('img');next.alt='';next.loading='lazy';next.src=src;node.prepend(next);
 });
},true);
let iconObserver=null;
function hydrateItemIcons(){
 if(iconObserver){iconObserver.disconnect();iconObserver=null;}
 const targets=[...document.querySelectorAll('.item-art[data-item-icon-id]')].filter(node=>!node.querySelector('img'));
 if(!targets.length)return;
 const hydrate=async node=>{
  if(node.dataset.iconLoaded)return;
  node.dataset.iconLoaded='1';
  const src=await lookupItemIcon(Number(node.dataset.itemIconId));
  if(!src||!node.isConnected||node.querySelector('img'))return;
  if(node.querySelector('.iconlarge,.iconmedium,.iconsmall,.wh-icon,.warcraftdb-link-icon'))return;
  const image=document.createElement('img');
  image.alt='';image.loading='lazy';image.decoding='async';
  image.onerror=()=>{image.remove();};
  image.src=src;
  node.prepend(image);
 };
 if('IntersectionObserver' in window){
  iconObserver=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){iconObserver.unobserve(entry.target);void hydrate(entry.target);}},{rootMargin:'240px'});
  for(const node of targets)iconObserver.observe(node);
 }else for(const node of targets.slice(0,80))void hydrate(node);
}
// Future Forever enchantments may not yet be in the bundled mapping. The
// Warcraft DB tooltip endpoint is a *best-effort* fallback; never derive an
// enchant's name from its unrelated spell ID or parse untrusted tooltip HTML.
const unknownEnchantCache=new Map();
const ENCHANT_CACHE_AGE=7*24*60*60*1000;
async function lookupEnchantName(id){
 if(unknownEnchantCache.has(id))return unknownEnchantCache.get(id);
 const job=(async()=>{
  const key='abyss.enchantName.v1.'+id;
  try{
   const cached=JSON.parse(localStorage.getItem(key)||'null');
   if(cached&&Date.now()-cached.at<ENCHANT_CACHE_AGE&&typeof cached.name==='string'&&cached.name)return cached.name;
  }catch(_){}
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),6000);
  try{
   const response=await fetch('https://forever.warcraftdb.com/api/v1/tooltip/enchantment/'+id,{signal:controller.signal});
   if(!response.ok)return '';
   const name=normalizeRemoteEnchant(await response.json());
   if(name){try{localStorage.setItem(key,JSON.stringify({name,at:Date.now()}));}catch(_){}}
   return name;
  }catch(_){return '';}finally{clearTimeout(timeout);}
 })();
 unknownEnchantCache.set(id,job);
 return job;
}
function hydrateEnchantNames(){
 for(const element of document.querySelectorAll('[data-unresolved-enchant]')){
  const id=Number(element.dataset.unresolvedEnchant);
  if(!Number.isSafeInteger(id)||id<=0)continue;
  void lookupEnchantName(id).then(name=>{
   if(!name||!element.isConnected)return;
   const text=element.querySelector('.enchant-title');
   if(text)text.textContent=name;
   element.title='Permanent enchantment: '+name+' (effect ID '+id+'). Hover for the equipped item tooltip.';
   element.removeAttribute('data-unresolved-enchant');
  });
 }
}
function refreshWowhead(){requestAnimationFrame(()=>{try{window.WH?.Tooltips?.refreshLinks?.();window.$WowheadPower?.refreshLinks?.();}catch(e){/* external service unavailable; native links remain */}});}
function render(){el('page-crumb').textContent=routes[state.page]||'THE ARCHIVES';document.title=(routes[state.page]||'Archives')+' · ABYSS Guild Armory';
 for(const b of document.querySelectorAll('.nav-item'))b.classList.toggle('active',b.dataset.page===state.page||((state.page==='character'&&b.dataset.page==='characters')||(state.page==='item'&&b.dataset.page==='items')||(state.page==='session'&&b.dataset.page==='sessions')));
 try{el('main').innerHTML=state.error?`<div class="note">${safe(state.error)}</div>`:currentPage();hydrateEnchantNames();refreshWowhead();hydrateItemIcons();}catch(err){console.error(err);el('main').innerHTML=`<div class="note">Unable to render this view: ${safe(err.message)}</div>`;}}
function parseHash(){const h=location.hash.replace(/^#/,'');const m=h.match(/^(overview|characters|sessions|items|rolls|statistics|logs|character|session|item)(?:=(.+))?$/);
 return m?{page:m[1],id:m[2]?decodeURIComponent(m[2]):''}:{page:'overview',id:''};}
async function route(page,id='',viaHash=false){if(page!==state.page||id!==state.id){state.q='';state.filter='all';state.filter2='all';state.sortKey='';state.sortDir=-1;state.pageNum=0;state.snapshot='';state.tab='loot';}
 state.page=page;state.id=id||'';state.error='';
 if(!viaHash){const next='#'+page+(id?'='+encodeURIComponent(id):'');if(location.hash!==next)history.pushState(null,'',next);}
 el('sidebar').classList.remove('open');el('mobile-backdrop').classList.remove('open');
 if(['character','session','item'].includes(page)){
  const itemSlug=state.items.find(i=>i.key===id)?.slug||id;
  const dataPath=page==='character'?url(id,'characters'):page==='session'?url(id,'sessions'):url(itemSlug,'items');
  el('main').innerHTML='<div class="loading"><div class="loading-mark">✦</div><p>Opening the record…</p></div>';
  try{state.records.current=state.localPreview?state.records.localDetail?.[page]?.get(id)||null:await getJSON(dataPath);}catch(e){state.error=e.message;state.records.current=null;}
 }
 if(page==='rolls'){
  el('main').innerHTML='<div class="loading"><div class="loading-mark">✦</div><p>Consulting the dice ledger…</p></div>';
  try{if(!state.records.rollReport){state.records.rollReport=state.localPreview?state.records.localRollReport:await getJSON('data/rolls/overview.json');}if(!state.records.allRolls){state.records.allRolls=state.records.rollReport.recentRolls;}}
  catch(e){state.error=e.message;}
 }
 render();window.scrollTo({top:0,behavior:'instant'});
}
async function init(){
 try{const manifest=await getJSON('data/manifest.json');const [overview,characters,sessions,items]=await Promise.all(['data/overview.json','data/characters/index.json','data/sessions/index.json','data/items/index.json'].map(getJSON));
  state.wcl=await getJSON('data/warcraftlogs.json').catch(()=>emptyWarcraftLogs('temporarily_unavailable'));
  state.manifest=manifest;state.overview=overview;state.characters=characters;state.sessions=sessions;state.items=items;
  state.itemMap=new Map(items.filter(i=>i.id).map(i=>[String(i.id),i]));el('archive-status').textContent=`${n(manifest.counts.sessions)} SESSIONS ARCHIVED`;
  const h=parseHash();await route(h.page,h.id,true);
 }catch(e){state.error=`Could not load the published archive (${e.message}). Build with npm run build and serve the dist folder over HTTP.`;render();}
}
async function loadPreview(files){
 // Treat selected files as one atomic local preview. A malformed archive must
 // not silently publish a partial view of only the other selected files.
 if(!files.length)return;
 const imports=[],archiveRows=[];
 try{
  for(const f of files){
   if(!/\.(json|lua)$/i.test(f.name))throw Error(f.name+': only JSON or PlusOneArchive.lua files are supported');
   if(f.size>32*1024*1024)throw Error(f.name+': file exceeds the 32 MiB limit');
   const text=await f.text();
   if(/\.lua$/i.test(f.name)){
    for(const row of readPlusOneArchive(text))archiveRows.push({...row,sourceName:f.name});
   }else{
    imports.push(...unwrapImports(JSON.parse(text),f.name));
   }
  }
  const authoritativeSources=selectArchiveSources(archiveRows);
  const built=createCatalog(assemble(imports,{authoritativeSources}),{generatedAt:new Date().toISOString()});
  state.records.localChars=built.characters;
  state.records.localRollReport=built.rollReport;
  state.records.localDetail={character:new Map(built.characters.map(v=>[v.id,v])),
   session:new Map(built.sessionRecords.map(v=>[v.id,v])),
   item:new Map(built.itemRecords.map(v=>[v.key,v]))};
  state.localPreview=true;state.records.allRolls=null;
  state.characters=built.characterIndex;state.sessions=built.sessIndex;
  state.items=built.itemIndex;state.overview=built.overview;
  state.itemMap=new Map(built.itemIndex.filter(i=>i.id).map(i=>[String(i.id),i]));
  el('clear-preview').hidden=false;el('archive-status').textContent='LOCAL PREVIEW · NOT PUBLISHED';
  await route('overview');
  toast(files.length+' file(s) previewed locally · '+built.sessIndex.length+' session(s)');
 }catch(e){console.error('Local preview validation failed:',e);toast('Preview rejected: '+e.message);}
}

document.addEventListener('click',e=>{
 const lab=e.target.closest('[data-lab-pick],[data-lab-boss],[data-lab-sort]');
 if(lab){e.preventDefault();if(handleCombatLabEvent(lab))render();return;}
 const b=e.target.closest('[data-page]');if(b){e.preventDefault();route(b.dataset.page,b.dataset.id||'');return;}
 const s=e.target.closest('[data-sort]');if(s){const k=s.dataset.sort;if(state.sortKey===k)state.sortDir=-state.sortDir;else{state.sortKey=k;state.sortDir=k==='name'?1:-1;}state.pageNum=0;render();return;}
 const step=e.target.closest('[data-page-move]');if(step){state.pageNum+=Number(step.dataset.pageMove);render();return;}
 const tab=e.target.closest('[data-tab]');if(tab){state.tab=tab.dataset.tab;render();return;}
 const snap=e.target.closest('[data-snapshot]');if(snap){state.snapshot=snap.dataset.snapshot;render();return;}

});
el('main').addEventListener('input',e=>{if(e.target.id!=='search')return;const cursor=e.target.selectionStart;state.q=e.target.value;state.pageNum=0;render();const field=el('search');if(field){field.focus();field.setSelectionRange(cursor,cursor);}});
el('main').addEventListener('change',e=>{
 if(e.target.closest('[data-lab-select]')){if(handleCombatLabEvent(e.target))render();return;}
 if(e.target.id==='filter-0'){state.filter=e.target.value;state.pageNum=0;if(state.page==='rolls' && state.filter!=='all'){const p=state.characters.find(p=>p.id===state.filter);const load=state.localPreview?Promise.resolve(state.records.localDetail.character.get(p.id)):getJSON(url(p.id,'characters'));load.then(profile=>{state.records.allRolls=profile.rolls;render();}).catch(err=>toast(err.message));}else if(state.page==='rolls'){state.records.allRolls=state.records.rollReport?.recentRolls||[];render();}else render();}
 if(e.target.id==='filter-1'){state.filter2=e.target.value;state.pageNum=0;render();}
 if(e.target.id==='snapshot-select'){state.snapshot=e.target.value;render();}});
el('menu-toggle').addEventListener('click',()=>{el('sidebar').classList.add('open');el('mobile-backdrop').classList.add('open');});
el('mobile-backdrop').addEventListener('click',()=>{el('sidebar').classList.remove('open');el('mobile-backdrop').classList.remove('open');});
el('preview-files').addEventListener('change',e=>{loadPreview([...e.target.files]);e.target.value='';});
el('clear-preview').addEventListener('click',()=>location.reload());
window.addEventListener('hashchange',()=>{const h=parseHash();route(h.page,h.id,true);});
init();
