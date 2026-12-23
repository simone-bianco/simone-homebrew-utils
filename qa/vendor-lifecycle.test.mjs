import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;

test('installed Patreon database is published by init before sequencer.ready can merge it',async t=>{
 let source;
 try {source=await readFile(new URL('../../jb2a_patreon/scripts/jb2a.js',import.meta.url),'utf8');}
 catch(error){if(error.code==='ENOENT')return t.skip('Optional jb2a_patreon provider is not installed; lifecycle not verified.');throw error;}
 const block=source.split("Hooks.once('init', async function () {")[1].split('// Change the images')[0];
 assert.ok(block);const body=block.slice(0,block.lastIndexOf('})'));
 const module={api:null},database={verified:'installed'};
 const game={modules:new Map([['jb2a_patreon',module]]),settings:{get:()=> 'modules'}};
 await new AsyncFunction('game','jb2aSettings','jb2aPatreonDatabase','MODULE_NAME','patreonDatabase',`let prefix='modules';${body}`)(game,async()=>{},async()=>{},'jb2a_patreon',database);
 assert.equal(module.api?.patreonDatabase,database);
});

test('TokenBar keeps the original token while its entries change during awaited setFlag',async()=>{
 const source=await readFile(new URL('../../monks-tokenbar/monks-tokenbar.js',import.meta.url),'utf8');
 const block=source.split('static async changeGlobalMovement(movement) {')[1].split('static async changeTokenMovement')[0];
 const body=block.slice(0,block.lastIndexOf('}'));
 let renders=0,notifications=0;const token={async setFlag(){bar.entries=[];}};
 const bar={entries:[{token}],render(){renders++;}},MonksTokenBar={tokenbar:bar,displayNotification(){notifications++;}};
 const run=new AsyncFunction('MonksTokenBar','game','ui','MTB_MOVEMENT_TYPE','i18n','log','movement',body);
 await run(MonksTokenBar,{settings:{set:async()=>{}}},{notifications:{warn(){}}},{COMBAT:'combat'},x=>x,()=>{},'free');
 assert.equal(token._movementNotified,null);assert.equal(renders,1);assert.equal(notifications,1);
});
