import test from 'node:test';
import assert from 'node:assert/strict';
import {registerForgeCampaignMenu, FORGE_CAMPAIGN_MENU_KEY} from '../scripts/app/forge-campaign-menu.mjs';

function harness({gm=true, active=true, available=true}={}) {
  const registrations=[];
  const errors=[];
  const window={id:'canonical-bridge-campaign-window'};
  let opens=0;
  class FakeApplicationV2 {
    render() {throw new Error('A second Homebrew window must never render');}
  }
  const game={
    user:{isGM:gm},
    modules:new Map([['forge-sync-bridge',{
      active, api:available?{openSettings:()=>{opens++; return window;}}:{}
    }]]),
    settings:{registerMenu:(moduleId,key,definition)=>registrations.push({moduleId,key,definition})},
  };
  const foundry={applications:{api:{ApplicationV2:FakeApplicationV2}}};
  const notify={error:(message)=>errors.push(message)};
  return {game,foundry,notify,registrations,errors,window,opened:()=>opens};
}

test('Homebrew alone owns the visible Forge campaign menu',()=>{
  const h=harness();
  assert.equal(registerForgeCampaignMenu(h),true);
  assert.equal(h.registrations.length,1);
  const [{moduleId,key,definition}]=h.registrations;
  assert.equal(moduleId,'simone-homebrew');
  assert.equal(key,FORGE_CAMPAIGN_MENU_KEY);
  assert.equal(definition.restricted,true);
  assert.equal(definition.label,'Configura Collegamento Campagna');
  const menu=new definition.type();
  assert.strictEqual(menu.render(true),h.window);
  assert.equal(h.opened(),1);
  assert.deepEqual(h.errors,[]);
});

test('non-GM cannot open Forge connection via direct menu construction',()=>{
  const h=harness({gm:false});
  registerForgeCampaignMenu(h);
  const menu=new h.registrations[0].definition.type();
  assert.strictEqual(menu.render(true),menu);
  assert.equal(h.opened(),0);
  assert.equal(h.errors.length,1);
});

test('missing or inactive bridge fails closed without a second session or window',()=>{
  for(const opts of [{active:false},{available:false}]){
    const h=harness(opts);
    registerForgeCampaignMenu(h);
    const menu=new h.registrations[0].definition.type();
    assert.strictEqual(menu.render(true),menu);
    assert.equal(h.opened(),0);
    assert.equal(h.errors.length,1);
  }
});

test('no Foundry settings registry means no accidental registration',()=>{
  const h=harness();
  delete h.game.settings.registerMenu;
  assert.equal(registerForgeCampaignMenu(h),false);
  assert.equal(h.registrations.length,0);
});
test('late ui.notifications initialization still reports bridge failure',()=>{
  const h=harness({active:false});
  const oldUi=globalThis.ui;
  const messages=[];
  try {
    registerForgeCampaignMenu({...h, notify:undefined});
    globalThis.ui={notifications:{error:(message)=>messages.push(message)}};
    const menu=new h.registrations[0].definition.type();
    assert.strictEqual(menu.render(true),menu);
    assert.equal(h.opened(),0);
    assert.equal(messages.length,1);
  } finally {
    globalThis.ui=oldUi;
  }
});