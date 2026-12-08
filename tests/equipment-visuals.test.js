import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fetchForeverMetadata,enrichItemMetadata} from '../scripts/resolve-item-metadata.mjs';
import {normalizeItemMetadata} from '../assets/item-metadata.js';

test('Forever tooltip metadata yields the icon file and epic rarity for a gear item',async()=>{
 let requests=0;
 const mock=async url=>{
  requests++;
  assert.match(url,/\/252561/);
  return {ok:true,json:async()=>({id:252561,name:'Living Crown',q:4,icon:'inv_helmet_45'})};
 };
 const m=await fetchForeverMetadata(252561,{request:mock});
 assert.equal(m.quality,4);
 assert.equal(m.icon,'inv_helmet_45');
 assert.equal(m.iconUrl,'https://wow.zamimg.com/images/wow/icons/large/inv_helmet_45.jpg');
 assert.equal(requests,1);
});
test('metadata normalizer accepts q, quality and nested item payloads',()=>{
 assert.equal(normalizeItemMetadata({q:4,icon:'inv_helmet_45'}).quality,4);
 assert.equal(normalizeItemMetadata({item:{quality:'rare',icon:'inv_axe_01'}}).quality,3);
 assert.equal(normalizeItemMetadata({data:{item:{rarity:'Epic',icon:'inv_helmet_45'}}}).quality,4);
});
test('whole-archive enrichment deduplicates item IDs, excludes already populated records',async()=>{
 let requests=0;
 const mock=async ()=>{requests++;return {ok:true,json:async()=>({name:'Living Crown',quality:4,icon:'inv_helmet_45'})};};
 const result=await enrichItemMetadata([
  {id:252561,quality:null,icon:''},{id:252561,quality:null,icon:''},
  {id:13960,quality:3,icon:'inv_jewelry_necklace_11'},
 ],{request:mock,workers:2});
 assert.equal(requests,1);
 assert.equal(result.resolvedIcon,1);
 assert.equal(result.resolvedQuality,1);
 assert.equal(result.metadata.get(252561).quality,4);
});
test('UI preserves existing tooltip API and shows explicit enchant status in cards',()=>{
 const js=readFileSync(new URL('../assets/site.js',import.meta.url),'utf8');
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.ok(js.includes('data-wh-iconize-link=') && js.includes('data-wh-icon-size="large"'));
 assert.match(js,/data-wh-icon-size="large"/);
 assert.match(html,/whTooltips=\{colorLinks:true/);
 assert.match(js,/Enchant not recorded/);
 assert.match(js,/item\.enchantName/);
});
