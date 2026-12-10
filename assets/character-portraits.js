/**
 * Race/sex character illustration and class icon system for the guild archive.
 * Portraits are not exact player appearance captures. Unknown metadata stays unknown.
 * Image names come only from finite, validated WoW icon lists.
 */
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base='https://wow.zamimg.com/images/wow/icons/large/';
const classes=new Set(['warrior','paladin','hunter','rogue','priest','shaman','mage','warlock','druid']);
const races=new Set(['human','dwarf','nightelf','gnome','orc','undead','tauren','troll','bloodelf','draenei','goblin']);
const key=value=>String(value??'').toLowerCase().replace(/[^a-z]/g,'');
export function classIconUrl(value){
 const type=key(value);
 return classes.has(type)?base+'classicon_'+type+'.jpg':'';
}
export function racePortraitUrl(race,sex){
 let type=key(race);
 if(type.includes('skyborne'))type='bloodelf';
 if(type==='scourge'||type==='forsaken')type='undead';
 if(type==='bloodelves')type='bloodelf';
 if(!races.has(type))return '';
 const gender=key(sex);
 if(gender!=='male'&&gender!=='female')return '';
 return base+'achievement_character_'+type+'_'+gender+'.jpg';
}
export function characterAvatar(person,size=''){
 const p=typeof person==='object'&&person!==null?person:{name:person};
 const name=String(p.name??'Unknown');
 const klass=key(p.class);
 const primary=racePortraitUrl(p.race,p.characterSex||p.sex||p.gender)||classIconUrl(p.class);
 const classIcon=primary.startsWith(base+'achievement_')?classIconUrl(p.class):'';
 const initial=name.trim().slice(0,1).toUpperCase()||'?';
 const sizeClass=size==='lg'?'lg':size==='sm'?'sm':'';
 const className=classes.has(klass)?' portrait-'+klass:'';
 return '<span class="avatar character-portrait '+sizeClass+className+'" aria-hidden="true">'+
  '<span class="portrait-initial">'+esc(initial)+'</span>'+
  (primary?'<img class="portrait-image" loading="lazy" decoding="async" src="'+primary+'" alt="" onerror="this.remove()">':'')+
  (classIcon?'<img class="portrait-class" loading="lazy" decoding="async" src="'+classIcon+'" alt="" onerror="this.remove()">':'')+
  '</span>';
}
export function portraitForName(name,profiles=[],size='sm'){
 const needle=String(name??'').trim().toLowerCase();
 const match=Array.isArray(profiles)?profiles.find(p=>String(p.name??'').trim().toLowerCase()===needle||
  (Array.isArray(p.aliases)&&p.aliases.some(a=>String(a).trim().toLowerCase()===needle))):null;
 return characterAvatar(match||{name},size);
}
export function classBadge(value){
 const type=key(value);
 const label=String(value??'Unknown');
 const icon=classIconUrl(value);
 return '<span class="class-badge class-'+(classes.has(type)?type.toUpperCase():'UNKNOWN')+'">'+
  (icon?'<img class="class-icon" src="'+icon+'" alt="" loading="lazy" decoding="async" onerror="this.remove()">':'')+
  esc(label&&label!=='Unknown'?label.slice(0,1).toUpperCase()+label.slice(1).toLowerCase():'Unknown')+'</span>';
}
