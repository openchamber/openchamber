import {chrome} from './chrome.mjs';
import {serve} from './server.mjs';
import {setTimeout as wait} from 'node:timers/promises';
const c=await chrome();
const s=await serve();
try{
  await c.call('Page.addScriptToEvaluateOnNewDocument',{source:'Error.stackTraceLimit=60'});
  await c.call('Emulation.setDeviceMetricsOverride',{width:1440,height:750,mobile:false,deviceScaleFactor:1});
  for(const state of ['permission-dock-single','dock-open']){
    await c.call('Page.navigate',{url:`${s.url}/?state=${state}&theme=dark`});
    await wait(1500);
    console.log(await c.evaluate(`[...document.querySelectorAll('iframe')].map(f=>[f.contentDocument.body.innerText.slice(0,500),f.contentDocument.querySelector('[role=dialog]')?.outerHTML.slice(0,320)])`),c.events.splice(0).filter(s=>s?.includes('[nsh]')||s?.startsWith('Error:')).map(s=>s.split('\n').filter(l=>l.includes('/bundle/')||!l.includes(' at ')).slice(0,10)));
    await c.screenshot(`evidence/${state}.png`);
  }
}finally{await c.close();s.close()}
