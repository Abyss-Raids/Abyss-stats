/**
 * Test-artifact ONLY: an explicitly synthetic War Room showcase.
 * Never invoked by production deploy.yml. No credentials or private reports.
 * The public archive will use authenticated Warcraft Logs data.
 */
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildCombatLab} from '../assets/combat-analytics.js';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const file=path.join(root,'dist','data','warcraftlogs.json');
const code='DemoLabABC12345';
const date=Date.parse('2026-12-08T19:30:00Z');
const roster=[
 ['Demo Ironward','Warrior','tank'],['Demo Lightkeeper','Paladin','healer'],
 ['Demo Starcaller','Mage','damage'],['Demo Nightblade','Rogue','damage'],
 ['Demo Longshot','Hunter','damage'],['Demo Emberlock','Warlock','damage'],
 ['Demo Spiritmend','Priest','healer'],['Demo Earthwarden','Druid','damage'],
 ['Demo Battlecry','Warrior','damage'],['Demo Thornheart','Paladin','healer']
];
const chars=roster.map((p,i)=>({id:'demo-'+i,name:p[0],class:p[1].toUpperCase()}));
const bosses=[
 {name:'Demo • Obsidian Warden',id:81001,count:5,size:10},
 {name:'Demo • Crucible Colossus',id:81002,count:4,size:10},
 {name:'Demo • Ashwing Sovereign',id:81003,count:5,size:20}
];
function makeSeries(name,duration,base,offset){
 const points=[];for(let t=0;t<=duration;t+=6){
  const wave=.64+.35*Math.abs(Math.sin((t+offset)*.11))+
   .22*Math.abs(Math.sin((t+offset)*.037));
  points.push([t*1000,Math.round(base*wave)]);
 }
 return {name,kind:'player',points:points.slice(0,180)};
}
let t=0,id=1;
const fights=[];
for(let b=0;b<bosses.length;b++){
 const boss=bosses[b];
 for(let pull=0;pull<boss.count;pull++){
  const kill=pull===boss.count-1||pull===boss.count-2&&b===1;
  const secs=kill?210+((b*19+pull*7)%62):70+((pull*31+b*13)%110);
  const players=roster.map((p,i)=>{
   const role=p[2],mul=.83+(b*.12)+(pull*.085);
   const base=role==='damage'?750:role==='tank'?430:130;
   const dps=Math.round(base*mul*(.86+Math.abs(Math.sin(i*2.41+pull))*.3));
   const hps=role==='healer'?Math.round(820*mul*(.9+Math.sin(i+pull)*.2)):0;
   const died=!kill&&i===(pull+b*3)%10;
   return {id:i+1,name:p[0],server:'Normal',subType:p[1],role,spec:'',
    totalDamage:Math.round(dps*secs),totalHealing:Math.round(hps*secs),
    damageTaken:Math.round((role==='tank'?1000:260)*secs*(.8+.16*i)),
    casts:Math.round(secs*(role==='healer'?.3:.45)),
    deaths:died?1:0,activeTime:Math.round(secs*.93),
    rankPercent:kill?Math.round(580+((i*61+pull*73+b*17)%400))/10:null,
    rankPosition:kill?2000-((i*43+pull*77+b*47)%900):null,
    rankOutOf:kill?4200:null};
  });
  const graphs={
   damage:players.filter(x=>x.role==='damage').slice(0,4).map((p,i)=>
    makeSeries(p.name,secs,p.totalDamage/secs,i*5+pull)),
   healing:players.filter(x=>x.role==='healer').map((p,i)=>
    makeSeries(p.name,secs,p.totalHealing/secs,i*9+pull)),
   taken:players.filter(x=>x.role==='tank'||x.role==='damage').slice(0,4).map((p,i)=>
    makeSeries(p.name,secs,p.damageTaken/secs,i*7+pull))
  };
  const deathEvents=players.filter(p=>p.deaths).map(p=>({actorId:p.id,name:p.name,timeMs:(secs-13)*1000}));
  fights.push({id:id++,name:boss.name,encounterID:boss.id,kill,difficulty:3,size:boss.size,
   startTime:t,endTime:t+secs*1000,players,graphs,deathEvents,
   abilities:[
    {name:'Demo • Arcane Volley',total:Math.round(180000*(1+pull*.1))},
    {name:'Demo • Shieldbreaker',total:Math.round(130000*(1+pull*.1))},
    {name:'Demo • Ember Barrage',total:Math.round(110000*(1+pull*.1))},
    {name:'Demo • Sacred Smite',total:Math.round(30000*(1+pull*.1))}
   ]});
  t+=secs*1000+60000;
 }
}
const source={code,title:'SYNTHETIC DEMO · ABYSS WAR ROOM',startTime:date,
 endTime:date+t,zone:{name:'Illustrative Combat Laboratory'},fights};
const lab=buildCombatLab([source],chars,[code]);
for(const pull of lab.pulls)pull.url=''; // no fake Warcraft Logs links
const json={
 schema:'AbyssWarcraftLogs-1',status:'ready',demo:true,
 updatedAt:new Date().toISOString(),guild:{name:'Abyss · SHOWCASE DATA',id:null,url:''},
 realm:{region:'US',slug:'normal'},
 overview:{reports:1,kills:lab.overview.kills,wipes:lab.overview.wipes,linkedCharacters:roster.length},
 reports:[{code,title:'SYNTHETIC DEMO · NOT LIVE WARCRAFT LOGS',url:'',
  date:new Date(date).toISOString(),zone:'Illustrative Combat Laboratory',kills:lab.overview.kills,
  wipes:lab.overview.wipes,playerCount:10,linkedSessionId:null}],
 characters:roster.map((p,i)=>{
  const fights=lab.pulls.filter(f=>f.kill).map(f=>({
   ...f.players.find(x=>x.id==='demo-'+i),key:f.key
  })).filter(p=>p?.name);
  return {id:'demo-'+i,name:p[0],class:p[1].toUpperCase(),primaryRole:p[2],
   kills:fights.length,avgDps:0,avgHps:0,bosses:[],fights:[]};
 }),
 sessions:[],lab,
 warnings:['SHOWCASE DATA: All combat values and character names in this preview are synthetic examples. Never publish this demo JSON as actual Warcraft Logs results.']
};
await writeFile(file,JSON.stringify(json,null,2)+'\n');
console.log('ABYSS WAR ROOM SHOWCASE: generated '+lab.overview.pulls+' clearly synthetic pulls for offline PR preview.');
