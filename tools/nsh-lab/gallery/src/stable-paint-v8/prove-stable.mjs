import assert from 'node:assert/strict';import {chrome} from './src/chrome.mjs';import {differential,effect} from './src/graphic.mjs';
const c=await chrome();
try{
 await c.call('Emulation.setDeviceMetricsOverride',{width:500,height:500,mobile:false,deviceScaleFactor:1});
 const icon='<svg data-testid="target" width="32" height="32"><circle cx="16" cy="16" r="13" fill="red"/></svg>';
 const set=html=>c.evaluate(`document.body.innerHTML=${JSON.stringify(html)};true`);
 await set('<div id="moving" style="width:50px">'+icon+'</div>');
 await c.evaluate(`document.getElementById('moving').animate([{transform:'scale(.8)',opacity:.2},{transform:'scale(1)',opacity:1}],{duration:450,fill:'forwards'});true`);
 const positive={target:'target'};await differential(c,positive);assert.ok(effect(positive));assert.ok(positive.settleMs>200);console.log('finite moving ancestor settled',positive.settleMs,positive.changed,positive.colors);
 await set('<div id="moving">'+icon+'</div>');await c.evaluate(`document.getElementById('moving').animate([{transform:'scale(.8)'},{transform:'scale(1)'}],{duration:400,iterations:Infinity});true`);
 const forever={target:'target'};await differential(c,forever);assert.equal(forever.reason,'no stable unique visible target');assert.ok(!effect(forever));console.log('perpetual moving ancestor rejected');
 await set('<div id="moving">'+icon+'</div>');const changing={...c,call:async (method,args)=>{const data=await c.call(method,args);if(method==='Page.captureScreenshot')await c.evaluate(`document.getElementById('moving').style.transform='translateX(24px)';true`);return data}};
 const geometry={target:'target'};await assert.rejects(differential(changing,geometry),/geometry changed during shown/);console.log('changed crop rejected');
 await set(icon.replace('fill="red"','fill="transparent"'));const transparent={target:'target'};await differential(c,transparent);assert.ok(!effect(transparent));console.log('transparent target rejected');
}finally{await c.close()}
