import assert from 'node:assert/strict';
import {chrome} from './chrome.mjs';
import {differential,effect} from './graphic.mjs';
const c=await chrome();
try{
  const icon='<svg data-testid="icon" width="32" height="32"><circle cx="16" cy="16" r="13" fill="red"/></svg>';
  for(const [name,html,expected] of [
    ['empty','<svg data-testid="icon" width="32" height="32"></svg>',false],
    ['transparent',icon.replace('red','transparent'),false],
    ['button','<button data-testid="icon" style="width:32px;height:32px;border:none;background:transparent"></button>',false],
    ['covered',icon+'<div style="position:fixed;inset:0;background:white;pointer-events:none"></div>',false],
    ['visible',icon,true],
  ]){
    await c.evaluate(`document.body.innerHTML=${JSON.stringify(html)}; true`);
    const r={target:'icon'};
    await differential(c,r);
    assert.equal(effect(r),expected,name);
    console.log(name,r.changed,r.colors,effect(r));
  }
}finally{await c.close()}
