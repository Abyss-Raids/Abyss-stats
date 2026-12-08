import test from 'node:test';
import assert from 'node:assert/strict';
import {parsePermanentEnchant,parseGearEnchantment} from '../assets/parser.js';

test('permanent enchants are parsed from the second item-link field',()=>{
 assert.equal(parsePermanentEnchant('|cff0070dd|Hitem:19375:1887:0:0:0:0:0:0:60|h[Test]|h|r'),1887);
 assert.equal(parsePermanentEnchant('item:19375:0:0:0:0'),0);
 assert.equal(parsePermanentEnchant('item:19375:1887:0:0:12345'),1887);
 assert.equal(parsePermanentEnchant('item:19375:0:0:0:12345'),0);
});
test('invalid or missing enchant fields remain unknown, not unenchanted',()=>{
 for(const value of ['',null,'item:19375','item:19375:', 'item:19375:-8','item:19375:abc','item:0:123','item:19375:99999999999999999']){
  assert.equal(parsePermanentEnchant(value),null,String(value));
 }
});
test('explicit export value wins and disagreements are flagged',()=>{
 const link='|Hitem:19375:1887:0:0|h[Test]|h';
 assert.deepEqual(parseGearEnchantment({itemLink:link}),{enchantID:1887,enchantConflict:false});
 assert.deepEqual(parseGearEnchantment({itemLink:link,enchantID:0}),{enchantID:0,enchantConflict:true});
 assert.deepEqual(parseGearEnchantment({itemLink:'broken',enchantID:123}),{enchantID:123,enchantConflict:false});
 assert.deepEqual(parseGearEnchantment({empty:true}),{enchantID:null,enchantConflict:false});
});
test('different characters and different raid nights keep separate enchant values',()=>{
 const a=parseGearEnchantment({itemLink:'item:19375:1887:0:0'});
 const b=parseGearEnchantment({itemLink:'item:19375:0:0:0'});
 assert.equal(a.enchantID,1887);assert.equal(b.enchantID,0);
 assert.notEqual(a.enchantID,b.enchantID);
});
