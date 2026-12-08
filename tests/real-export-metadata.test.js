import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assemble,makeSource} from '../assets/parser.js';
import {createCatalog} from '../assets/catalog.js';
import {normalizeItemMetadata,normalizeIcon,normalizeQuality,itemMetadataURL} from '../assets/item-metadata.js';

test('real 0.4.4-style bracket-only item label survives through character projections',()=>{
 const payload=JSON.parse(readFileSync(new URL('../samples/PlusOne_v7_Gear_Rolls_Test.json',import.meta.url),'utf8'));
 const gear=payload.session.gearSnapshots['healos animosity'];
 const slot=gear.slots.find(x=>x.empty===false);
 slot.itemID=18717;slot.itemLink='[Hammer of the Grand Crusader]';
 delete slot.itemQuality;delete slot.itemIcon;delete slot.iconName;delete slot.enchantID;
 const data=assemble([makeSource(payload,'real-format.json')]);
 const member=data.sessions[0].members.find(x=>x.key==='healos animosity');
 const parsed=member.gear.slots.find(x=>x.slot===slot.slot).item;
 assert.equal(parsed.name,'Hammer of the Grand Crusader');
 assert.equal(parsed.id,18717);
 assert.equal(parsed.quality,null);
 assert.equal(parsed.enchantID,null);
 const catalog=createCatalog(data);
 const record=catalog.characters.find(x=>x.name==='Healos Animosity');
 assert.equal(record.latestGear.slots.find(x=>x.slot===slot.slot).item.name,'Hammer of the Grand Crusader');
});

test('quality and icon normalization accept documented Forever metadata shapes',()=>{
 assert.deepEqual(normalizeItemMetadata({icon:'inv_hammer_01',quality:'Rare',name:'Example Hammer'}),{
   iconUrl:'https://wow.zamimg.com/images/wow/icons/large/inv_hammer_01.jpg',quality:3,name:'Example Hammer'
 });
 assert.equal(normalizeQuality({name:'Epic'}),4);
 assert.equal(normalizeQuality(null),null);
 assert.equal(normalizeQuality('Unknown'),null);
 assert.equal(normalizeQuality(0),0);
 assert.equal(normalizeIcon('/static/img/icons/icon-example.png'),'https://forever.warcraftdb.com/static/img/icons/icon-example.png');
 assert.equal(normalizeIcon('http://evil.example/placeholder.png'),'');
 assert.equal(normalizeIcon('https://evil.example/icons/crown.png'),'');
 assert.equal(normalizeItemMetadata({data:{icon:{url:'https://wow.zamimg.com/icons/example.jpg'},quality:{id:2}}}).quality,2);
});

test('item metadata URL rejects invalid IDs and never interpolates raw input',()=>{
 assert.equal(itemMetadataURL(18717),'https://forever.warcraftdb.com/api/v1/tooltip/item/18717');
 assert.throws(()=>itemMetadataURL(0),RangeError);
 assert.throws(()=>itemMetadataURL('18717'),RangeError);
 assert.throws(()=>itemMetadataURL(Number.MAX_SAFE_INTEGER+1),RangeError);
});
