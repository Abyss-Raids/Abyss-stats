import test from 'node:test';
import assert from 'node:assert/strict';
import {racePortraitUrl,classIconUrl,characterAvatar,portraitForName,classBadge} from '../assets/character-portraits.js';
test('race portraits require a verified race and sex',()=>{
 assert.match(racePortraitUrl('Human','Female'),/achievement_character_human_female\.jpg$/);
 assert.match(racePortraitUrl('High Order Skyborne','Male'),/achievement_character_bloodelf_male\.jpg$/);
 assert.equal(racePortraitUrl('Human','Unknown'),'');
 assert.equal(racePortraitUrl('Unknown','Male'),'');
 assert.equal(racePortraitUrl('Human',''),'');
});
test('fallback uses class image and escapes untrusted character names',()=>{
 const html=characterAvatar({name:'<script>',race:'Human',characterSex:'Unknown',class:'Paladin'});
 assert.match(html,/classicon_paladin\.jpg/);
 assert.doesNotMatch(html,/achievement_character_human_male/);
 assert.match(html,/&lt;/);
 assert.doesNotMatch(html,/<script>/);
 assert.match(classIconUrl('Mage'),/classicon_mage\.jpg$/);
 assert.equal(classIconUrl('SuspiciousRace'),'');
});
test('known race portrait has class insignia and matches only true names',()=>{
 const profiles=[{name:'Bun Bun',race:'Human',characterSex:'Male',class:'Paladin'}];
 const html=portraitForName('bun bun',profiles,'sm');
 assert.match(html,/achievement_character_human_male\.jpg/);
 assert.match(html,/portrait-class/);
 assert.doesNotMatch(portraitForName('Bun',profiles),/achievement_character_human_male/);
 assert.match(classBadge('Druid'),/classicon_druid\.jpg/);
});
