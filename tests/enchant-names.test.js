import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ENCHANT_NAMES,enchantDisplayName,normalizeRemoteEnchant} from '../assets/enchant-names.js';

test('bundled Forever enchant data resolves names and stat descriptions from effect IDs',()=>{
 assert.ok(Object.keys(ENCHANT_NAMES).length>=200);
 assert.equal(enchantDisplayName(1900),'Crusader');
 assert.equal(enchantDisplayName(1887),'Agility +7');
 assert.equal(enchantDisplayName(1892),'+10 Stamina'); // Forever changed this classic effect.
 assert.equal(enchantDisplayName(7940),'Grand Crusader');
 assert.equal(enchantDisplayName(8206),'Agility +10');
});
test('every positive enchant effect ID currently present in the published test archive has a description',()=>{
 const existing=[927,929,1704,1892,1900,8206,8214];
 for(const id of existing)assert.ok(enchantDisplayName(id),'Missing Forever enchant '+id);
});
test('addon-provided effect names take precedence; no fake name for unknown IDs',()=>{
 assert.equal(enchantDisplayName(1900,' Custom Name '),'Custom Name');
 assert.equal(enchantDisplayName(0),'');
 assert.equal(enchantDisplayName(null),'');
 assert.equal(enchantDisplayName(-7),'');
 assert.equal(enchantDisplayName(999999),'');
 assert.equal(enchantDisplayName(1900,' '),'Crusader');
});
test('remote enchant name fallback requires a simple explicit name field',()=>{
 assert.equal(normalizeRemoteEnchant({name:'Healing Power +55'}),'Healing Power +55');
 assert.equal(normalizeRemoteEnchant({data:{enchantment:{name:'Test Enchant'}}}),'Test Enchant');
 assert.equal(normalizeRemoteEnchant({result:{name:'Grand Crusader'}}),'Grand Crusader');
 assert.equal(normalizeRemoteEnchant({html:'<b>Claiming to be Crusader</b>'}),'');
 assert.equal(normalizeRemoteEnchant({name:' '.repeat(170)}),'');
 assert.equal(normalizeRemoteEnchant(null),'');
});
test('Armory renders a named link with the existing enchanted item hover and visible status fallbacks',()=>{
 const js=readFileSync(new URL('../assets/site.js',import.meta.url),'utf8');
 assert.match(js,/enchantDisplayName\(id,item\.enchantName\)/);
 assert.match(js,/class="enchant-label enchant-link"/);
 assert.match(js,/wowAttrs\(item,false\)/);
 assert.match(js,/Unidentified enchantment/);
 assert.match(js,/Enchant not recorded/);
 assert.match(js,/No permanent enchant/);
 assert.match(js,/hydrateEnchantNames\(\);refreshWowhead\(\)/);
 const build=readFileSync(new URL('../scripts/build-archive.mjs',import.meta.url),'utf8');
 assert.match(build,/'enchant-names\.js'/);
});
