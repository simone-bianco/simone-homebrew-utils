import test from 'node:test';import assert from 'node:assert/strict';
import {prepareGrappleIcon} from '../scripts/core/grapple-presentation.js';
test('CPR icon projection restores source values and never changes mechanics',()=>{
 const module={active:true,api:{combatActions2014:{version:1,describeEffect:()=>({hidden:true})}}};
 globalThis.game={modules:new Map([['chris-premades',module]])};
 const e={img:'original',showIcon:2,_source:{img:'original',showIcon:2},statuses:new Set(['grappled']),active:true};
 prepareGrappleIcon(e);assert.equal(e.showIcon,0);assert.equal(e.active,true);assert.deepEqual([...e.statuses],['grappled']);
 module.active=false;prepareGrappleIcon(e);assert.equal(e.showIcon,2);assert.equal(e.img,'original');assert.deepEqual(e._source,{img:'original',showIcon:2});
});
test('existing personal markers gain a token icon only in prepared data, restored when provider stops',()=>{
 const module={active:true,api:{combatActions2014:{version:1,describeEffect:()=>({role:'action',hidden:false,showIcon:2,img:'dash'})}}};
 globalThis.game={modules:new Map([['chris-premades',module]])};
 const e={img:'original',showIcon:0,_source:{img:'original',showIcon:0},statuses:new Set()};
 prepareGrappleIcon(e);assert.equal(e.showIcon,2);assert.equal(e.img,'dash');assert.equal(e._source.showIcon,0);
 module.active=false;prepareGrappleIcon(e);assert.equal(e.showIcon,0);assert.equal(e.img,'original');assert.equal(e.statuses.size,0);
});
