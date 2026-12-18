import {chrome} from './chrome.mjs';
import {serve,scene} from './server.mjs';
import {setTimeout as wait} from 'node:timers/promises';
const c=await chrome();
const input=scene(process.argv[2]??'permission-dock-single',process.argv[3]??'light');
const s=await serve(0,input);
try{
  await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:900,mobile:false,deviceScaleFactor:1});
  await c.call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:input.theme}]});
  await c.call('Page.navigate',{url:`${s.url}/full?session=${input.sessionId}`});
  await wait(3500);
  console.log(await c.evaluate(`[document.body.innerText.slice(0,800),document.querySelector('[role=dialog]')?.outerHTML.slice(0,650)]`));
  await c.screenshot(`evidence/full-${input.id}.png`);
}finally{await c.close();s.close()}
