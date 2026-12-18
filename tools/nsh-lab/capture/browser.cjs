'use strict';
const fs=require('node:fs'),{spawn}=require('node:child_process'),{once}=require('node:events');
const {chrome:executable}=require('./paths.cjs');
const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
async function browser(origin,fn){
  require('./network.cjs').requireLoopback();
  fs.accessSync(executable,fs.constants.X_OK);
  // Bubblewrap provides private tmpfs. Chrome's Unix socket path is limited.
  const home=fs.mkdtempSync('/dev/shm/nsh-');
  const chrome=spawn(executable,['--headless','--no-sandbox','--remote-debugging-pipe',
    '--disable-features=MacAppCodeSignClone','--disable-background-networking','--no-first-run','--disable-dev-shm-usage',
    '--disable-sync','--disable-lcd-text','--no-default-browser-check','--disable-extensions','--disable-background-timer-throttling',
    '--proxy-server=http://127.0.0.1:1','--proxy-bypass-list=<-loopback>;'+origin,
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',`--user-data-dir=${home}/profile`,'about:blank'],
    {env:{PATH:'/usr/bin:/bin',HOME:home,TMPDIR:home},stdio:['ignore','ignore','ignore','pipe','pipe']});
  const exited=once(chrome,'exit'),pending=new Map();
  let seq=0,buffer='',sessionId,blocked=0,errors=0;
  function send(method,params={}){
    return new Promise((resolve,reject)=>{
      const id=++seq;
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout '+method))},30000);
      pending.set(id,msg=>{clearTimeout(timer);pending.delete(id);msg.error?reject(Error(method+' failed')):resolve(msg.result)});
      chrome.stdio[3].write(JSON.stringify({method,params,id,sessionId})+'\0');
    });
  }
  chrome.stdio[3].on('error',()=>{});
  chrome.stdio[4].setEncoding('utf8').on('data',chunk=>{
    buffer+=chunk;
    while(buffer.includes('\0')){
      const i=buffer.indexOf('\0'),msg=JSON.parse(buffer.slice(0,i));buffer=buffer.slice(i+1);
      if(msg.id)pending.get(msg.id)?.(msg);
      if(msg.method==='Fetch.requestPaused'){
        const {request,requestId}=msg.params;
        const allow=request.url.startsWith(origin+'/');
        if(!allow)blocked++;
        send(allow?'Fetch.continueRequest':'Fetch.failRequest',allow?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(()=>{});
      }
      if(msg.method==='Runtime.exceptionThrown'){
        errors++;
        console.error('Page exception',msg.params.exceptionDetails.stackTrace?.callFrames.slice(0,3).map(f=>[f.functionName,f.lineNumber]));
      }
    }
  });
  async function evaluate(expression){
    const v=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(v.exceptionDetails)throw Error('Page evaluation failed: '+(v.exceptionDetails.exception?.description?.split('\n')[0]??v.exceptionDetails.text));
    return v.result.value;
  }
  async function until(expr){
    for(let i=0;i<150;i++){if(await evaluate(expr))return;await pause(100)}
    throw Error('Expected synthetic screen did not appear');
  }
  async function click(sel){
    const [x,y]=await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    for(const type of ['mouseMoved','mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,x,y,button:'left',clickCount:1});
  }
  try{
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    sessionId=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId;
    await send('Runtime.enable');await send('Page.enable');await send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
    await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    return await fn({send,evaluate,until,click,pause,stats:()=>({blocked,errors})});
  }finally{
    if(chrome.pid&&chrome.exitCode===null){
      sessionId=undefined;const timer=setTimeout(()=>chrome.kill('SIGKILL'),3000);
      await send('Browser.close').catch(()=>{});await exited;clearTimeout(timer);
    }
    fs.rmSync(home,{recursive:true,force:true,maxRetries:4});
  }
}
module.exports={browser};
