/**
 * Synthetic standalone War Room showcase, not used by production deploy.
 */
import {readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const css=await readFile(path.join(root,'assets','combat-lab.css'),'utf8');
const analytics=await readFile(path.join(root,'assets','combat-analytics.js'),'utf8');
const lab=await readFile(path.join(root,'assets','combat-lab.js'),'utf8');
const data=JSON.parse(await readFile(path.join(root,'dist','data','warcraftlogs.json'),'utf8'));
if(data.demo!==true||!data.lab?.pulls?.length)throw Error('Standalone showcase requires synthetic demonstration data');
const a=analytics.replace(/^export /gm,'');
const b=lab.replace(/^import .*\n/gm,'').replace(/^export /gm,'');
if(/\bexport\s+/.test(a)||/\bexport\s+/.test(b)||/\bimport\s+/.test(b))throw Error('Unresolved module syntax');
const payload=JSON.stringify(data).replace(/</g,'\\u003c').replace(/>/g,'\\u003e').replace(/&/g,'\\u0026');
const html=[
 '<!doctype html><html lang="en"><head><meta charset="utf-8">',
 '<meta name="viewport" content="width=device-width, initial-scale=1">',
 '<meta name="color-scheme" content="dark">',
 '<title>ABYSS War Room | Standalone Test Preview</title>',
 '<style>',
 ':root{--serif:Georgia,serif;background:#101410;color:#dcd1ba;font-family:Arial,system-ui,sans-serif}',
 '*{box-sizing:border-box}body{margin:0;padding:0;background:radial-gradient(ellipse at top,#25291e,#101410 60%);min-height:100vh}',
 'a{color:#e4c18b}.standalone-header{border-bottom:1px solid #5b4830;background:#171b16;padding:20px 3vw;display:flex;align-items:center;gap:16px;justify-content:space-between;flex-wrap:wrap}',
 '.brand{font-family:Georgia,serif;font-size:29px;letter-spacing:4px;color:#efd39b}',
 '.brand small{font-family:Arial,sans-serif;color:#9c9483;font-size:9px;letter-spacing:1.6px;display:block;margin-top:4px}',
 '.head-right{font-size:10px;letter-spacing:1.2px;color:#e5c79a;font-weight:800}',
 '.standalone-main{max-width:1480px;margin:0 auto;padding:15px 2vw 55px}',
 '.standalone-footer{font-size:11px;color:#8a897d;line-height:1.65;text-align:center;padding:20px;border-top:1px solid #463d2e}',
 css,
 '</style></head><body>',
 '<header class="standalone-header"><div class="brand">ABYSS<small>WAR ROOM | COMBAT ANALYTICS TEST</small></div><div class="head-right">LOCAL SHOWCASE | SYNTHETIC DATA</div></header>',
 '<main class="standalone-main"><div id="war-room"><p>Loading the War Room...</p></div></main>',
 '<footer class="standalone-footer">ABYSS GUILD ARCHIVES | OFFLINE UI SHOWCASE<br>All players, bosses, parses, damage and timelines in this standalone preview are synthetic. They are not real Abyss or Warcraft Logs performance records.</footer>',
 '<script>',
 '"use strict";',
 'const CombatAnalytics=(function(){',a,'return {characterCombatStats,buildCombatLab,compactWclGraph};})();',
 'const CombatLab=(function(){',
 'const {characterCombatStats}=CombatAnalytics;',b,
 'return {renderCombatLab,handleCombatLabEvent};})();',
 'const data='+payload+';',
 'const node=document.getElementById("war-room");',
 'function render(){node.innerHTML=CombatLab.renderCombatLab(data,false);}',
 'document.addEventListener("change",event=>{',
 ' const input=event.target.closest("[data-lab-select]");',
 ' if(input&&CombatLab.handleCombatLabEvent(input))render();',
 '});',
 'document.addEventListener("click",event=>{',
 ' const input=event.target.closest("[data-lab-pick],[data-lab-boss],[data-lab-sort]");',
 ' if(input){event.preventDefault();if(CombatLab.handleCombatLabEvent(input))render();}',
 '});',
 'render();',
 '</script></body></html>'
].join('\n');
const file=path.join(root,'WAR_ROOM_STANDALONE_DEMO.html');
await writeFile(file,html);
console.log('ABYSS WAR ROOM: standalone HTML preview ready ('+Math.round(html.length/1024)+' KiB), '+data.lab.pulls.length+' synthetic pulls.');
