import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assemble,makeSource,parsePermanentEnchant,parseGearEnchantment} from '../assets/parser.js';
import {createCatalog} from '../assets/catalog.js';

const fixturePath=new URL('./fixtures/plusone-045-enchants.json',import.meta.url);
const fixtureText=readFileSync(fixturePath,'utf8');
const payload=JSON.parse(fixtureText);
const prepare=(raw=payload)=>assemble([makeSource(raw,'plusone-045-synthetic.json')]);
const slot=(gear,num)=>gear.slots.find(x=>x.slot===num);

test('0.4.5 v7 fixture preserves the raw escaped-pipe contract and both capture methods',()=>{
 assert.equal(payload.addonVersion,'0.4.5-alpha');
 assert.equal(payload.protocolVersion,5);
 assert.equal(payload.schema,'PlusOneRaidHistory-7');
 assert.match(fixtureText,/\\u007cHitem/);
 assert.equal(fixtureText.includes('|Hitem:'),false);
 const s=prepare().sessions[0];
 assert.equal(s.gearCount,2);
 const byName=new Map(s.members.map(m=>[m.name,m]));
 const bun=byName.get('Bun Bun'),healos=byName.get('Healos Animosity');
 assert.equal(bun.gear.captureMethod,'RAIDER_ADDON');
 assert.equal(healos.gear.captureMethod,'MASTER_SELF');
 for(const m of [bun,healos]){
  assert.equal(m.gear.slots.length,19);
  assert.equal(m.gear.slots.filter(x=>!x.empty).length,17);
  assert.equal(m.gear.slots.filter(x=>x.empty).length,2);
 }
 assert.match(slot(healos.gear,1).item.link,/^\|cff0070dd\|Hitem:10001:1887:/);
});

test('same base item stores distinct permanent enchant IDs in character instances',()=>{
 const s=prepare().sessions[0],by=new Map(s.members.map(m=>[m.name,m]));
 const bun=slot(by.get('Bun Bun').gear,1).item,healos=slot(by.get('Healos Animosity').gear,1).item;
 assert.equal(bun.id,10001); assert.equal(healos.id,10001);
 assert.equal(bun.enchantID,1900);assert.equal(healos.enchantID,1887);
 assert.equal(bun.enchantConflict,false);assert.equal(healos.enchantConflict,false);
 assert.equal(bun.quality,3);assert.equal(healos.quality,3);
 assert.equal(bun.iconFileID,123456);assert.equal(healos.iconFileID,123456);
 assert.equal(bun.icon,''); // Numeric texture IDs are not Wowhead icon filenames.
 const catalog=createCatalog(prepare());
 const one=catalog.itemIndex.find(x=>x.id===10001);
 assert.equal(one.iconFileID,123456);
 assert.equal(Object.hasOwn(one,'enchantID'),false);
 const profileBun=catalog.characters.find(x=>x.name==='Bun Bun');
 const profileHeal=catalog.characters.find(x=>x.name==='Healos Animosity');
 assert.equal(slot(profileBun.latestGear,1).item.enchantID,1900);
 assert.equal(slot(profileHeal.latestGear,1).item.enchantID,1887);
 assert.equal(slot(profileHeal.latestGear,1).item.iconFileID,123456);
 assert.match(slot(profileHeal.latestGear,1).item.link,/\|Hitem:10001:1887:/);
});

test('explicit unenchanted, blank link-field and unavailable instance remain distinct',()=>{
 const by=new Map(prepare().sessions[0].members.map(x=>[x.name,x]));
 for(const character of by.values())assert.equal(slot(character.gear,2).item.enchantID,0);
 assert.equal(slot(by.get('Bun Bun').gear,3).item.enchantID,null);
 assert.equal(slot(by.get('Healos Animosity').gear,3).item.enchantID,null);
 assert.equal(slot(by.get('Bun Bun').gear,4).item,null);
 assert.equal(slot(by.get('Bun Bun').gear,19).item,null);
 assert.equal(parsePermanentEnchant('|Hitem:10002:0:123:456:0:0:-5:0:60|h[Random]|h'),0);
 assert.equal(parsePermanentEnchant('|Hitem:10003::0:0|h[Unknown]|h'),null);
 assert.equal(parsePermanentEnchant('[Unavailable instance data]'),null);
});

test('fallback extracts a valid enchant from the original link when explicit field is absent',()=>{
 const raw=structuredClone(payload);
 const gear=raw.session.gearSnapshots['healos animosity'];
 delete gear.slots[0].enchantID;
 const first=slot(prepare(raw).sessions[0].members.find(x=>x.name==='Healos Animosity').gear,1).item;
 assert.equal(first.enchantID,1887);
 assert.deepEqual(parseGearEnchantment({itemLink:'|Hitem:10001:1887:0:0|h[Test]|h'}),{enchantID:1887,enchantConflict:false});
});

test('historical snapshots retain an enchant-only change even when item hyperlink is unchanged',()=>{
 const second=structuredClone(payload);
 second.session.sessionId='1796490999-00000001-12345-enchant-test';
 second.session.id=second.session.sessionId;
 second.session.name='SYNTHETIC NEXT RAID';
 second.session.sessionName=second.session.name;
 second.session.gearSnapshots['healos animosity'].capturedAt+=86400;
 second.session.gearSnapshots['bun bun'].capturedAt+=86400;
 second.session.gearSnapshots['healos animosity'].slots[0].enchantID=2222;
 // Intentional conflict demonstrates explicit field precedence and gear-delta tracking.
 const combined=assemble([makeSource(payload,'old.json'),makeSource(second,'new.json')]);
 const p=createCatalog(combined).characters.find(x=>x.name==='Healos Animosity');
 assert.equal(p.gearHistory.length,2);
 assert.equal(slot(p.latestGear,1).item.enchantID,2222);
 assert.equal(slot(p.gearHistory[1].gear,1).item.enchantID,1887);
 assert.equal(slot(p.gearHistory[0].gear,1).item.enchantConflict,true);
 assert.ok(p.gearHistory[0].changes.some(c=>c.slot===1));
});

test('0.4.5 style iconFileID and item quality are optional and do not change older imports',()=>{
 const raw=structuredClone(payload);
 const gear=raw.session.gearSnapshots['healos animosity'];
 delete gear.slots[0].iconFileID;
 delete gear.slots[0].itemQuality;
 const item=slot(prepare(raw).sessions[0].members.find(x=>x.name==='Healos Animosity').gear,1).item;
 assert.equal(item.iconFileID,null);
 assert.equal(item.quality,3); // Classic item-link color is blue.
 assert.equal(item.enchantID,1887);
});
