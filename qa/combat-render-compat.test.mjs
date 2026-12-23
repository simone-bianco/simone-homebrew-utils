import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {combatRenderOptions,installCombatRenderCompatibility} from '../scripts/core/combat-render-compat.js';
test('other Combat render receives empty diff without changing supplied data or mechanics',()=>{
 const original={renderContext:'updateCombat',parts:['tracker'],renderData:[{_id:'other',turn:3}]};
 const fixed=combatRenderOptions('viewed',original);
 const data=fixed.renderData.find(d=>d._id==='viewed');assert.equal('turn' in data,false);assert.equal(original.renderData.length,1);
 const same={...original,renderData:[{_id:'viewed',turn:2}]};assert.equal(combatRenderOptions('viewed',same),same);
 assert.equal(combatRenderOptions('viewed',{renderContext:'updateActor'}).renderContext,'updateActor');
});
test('installed native source has the exact unsafe updateCombat consumer addressed by the adapter',async()=>{
 const source=await readFile(new URL('../../../../../foundryvtt/client/applications/sidebar/tabs/combat-tracker.mjs',import.meta.url),'utf8');
 assert.match(source,/data = renderData.find/);assert.match(source,/"turn" in data/);
});
test('version-bound compatibility installs once and forwards native results',async()=>{
 let registrations=0,handler;const wrapper={register(_owner,path,fn){assert.equal(path,'CONFIG.ui.combat.prototype._onRender');handler=fn;registrations++;}};
 assert.equal(installCombatRenderCompatibility({game:{version:'14.369'},wrapper}),false);
 assert.equal(installCombatRenderCompatibility({game:{version:'14.368'},wrapper}),true);
 assert.equal(installCombatRenderCompatibility({game:{version:'14.368'},wrapper}),false);assert.equal(registrations,1);
 const result=await handler.call({viewed:{id:'viewed'}},async(_ctx,options)=>{assert.equal(options.renderData.at(-1)._id,'viewed');return 7;},{},{renderContext:'updateCombat',renderData:[]});assert.equal(result,7);
});
