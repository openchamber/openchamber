'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {setTimeout:delay}=require('node:timers/promises');
const assert=require('node:assert/strict');
const {serve}=require('./server.cjs');
const seed=require('./seed.json');
async function browser(scratch,run){
  // Chromium puts a Unix socket below TMPDIR. Preview receipt paths exceed SUN_LEN.
  const home=fs.mkdtempSync(path.join(__dirname,'ch-'));
  const child=spawn(require('./machine.cjs')('chrome'),[
    '--remote-debugging-pipe','--headless','--no-sandbox','--no-first-run','--disable-dev-shm-usage',
    '--disable-features=MacAppCodeSignClone','--disable-background-networking','--disable-background-timer-throttling',
    '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--no-default-browser-check',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',`--user-data-dir=${home}/profile`,'about:blank'
  ],{env:{HOME:home,PATH:process.env.PATH,TMPDIR:home},stdio:['ignore','ignore','pipe','pipe','pipe']});
  child.stderr.pipe(fs.createWriteStream(path.join(scratch,'chrome.log')));
  const exited=once(child,'exit');
  const pending=new Map(),errors=[];
  const disconnect=()=>{for(const cb of pending.values())cb({error:'CDP disconnected'})};
  child.on('exit',disconnect);
  child.stdio[3].on('error',disconnect);
  child.stdio[4].on('error',disconnect);
  let buffer='',counter=0,sessionId;
  child.stdio[4].setEncoding('utf8');
  child.stdio[4].on('data',chunk=>{
    buffer+=chunk;
    while(buffer.includes('\0')){
      const n=buffer.indexOf('\0');
      const msg=JSON.parse(buffer.slice(0,n));buffer=buffer.slice(n+1);
      if(msg.id)pending.get(msg.id)?.(msg);
      else if(msg.method==='Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description||msg.params.exceptionDetails.text);
      else if(msg.method==='Runtime.consoleAPICalled'&&msg.params.type==='error')
        fs.appendFileSync(path.join(scratch,'page-errors.txt'),msg.params.args.map(a=>a.description??a.value).join(' ').slice(0,400)+'\n');
    }
  });
  const send=(method,params={},session=sessionId)=>new Promise((resolve,reject)=>{
    const id=++counter;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error(`CDP timeout: ${method}`))},30000);
    pending.set(id,msg=>{
      pending.delete(id);clearTimeout(timer);
      if(msg.error)reject(Error(JSON.stringify(msg.error)));else resolve(msg.result);
    });
    child.stdio[3].write(JSON.stringify({id,method,params,sessionId:session})+'\0');
  });
  const evaluate=async expression=>{
    const out=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(out.exceptionDetails)throw Error(out.exceptionDetails.exception?.description);
    return out.result.value;
  };
  const until=async(expr,timeout=20000)=>{
    const deadline=Date.now()+timeout;
    do {
      const value=await evaluate(expr);
      if(value)return value;
      await delay(75);
    }while(Date.now()<deadline);
    throw Error(`Timeout: ${expr}`);
  };
  try{
    const {targetId}=await send('Target.createTarget',{url:'about:blank'});
    sessionId=(await send('Target.attachToTarget',{targetId,flatten:true})).sessionId;
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Emulation.setFocusEmulationEnabled',{enabled:true});
    await send('Emulation.setDeviceMetricsOverride',{width:1320,height:840,deviceScaleFactor:1,mobile:false});
    return await run({send,evaluate,until,errors});
  } finally {
    if(child.exitCode===null&&child.signalCode===null&&child.pid){
      sessionId=undefined;
      const timer=setTimeout(()=>child.kill('SIGKILL'),3000);
      await send('Browser.close').catch(()=>{});
      await exited;clearTimeout(timer);
    }
    fs.rmSync(home,{recursive:true,force:true});
  }
}
async function proof(scratch,site){
  const s=await serve({scratch,site,seed});
  const receipt={site,build:s.build,origin:s.url,history:s.history};
  try{
    return await browser(scratch,async({send,evaluate,until,errors})=>{
      receipt.errors=errors;
      const conn=JSON.stringify({server:s.url,project:'/fixture',token:''});
      await send('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.origin===${JSON.stringify(s.url)} && window===top){
        localStorage.setItem('themeMode','light');
        for(const id of ['dev.openchamber.nsh.testbuild','openchamber.nsh.testbuild'])localStorage.setItem('nsh:'+id+':openchamber.nsh.testbuild.connection',${JSON.stringify(conn)});
      }`});
      try {
        await send('Page.navigate',{url:site?s.url+'/?session=ses_replay0001':s.url});
        if(!site){
          await until('document.querySelector("#events")?.dataset.connected==="2"');
          await evaluate('document.querySelector("#enqueue").click();document.querySelector("#advance").click()');
          receipt.events=await until('events.textContent.includes("message-queue.updated")&&events.textContent.includes("form.created")&&events.textContent');
        }else{
          await until('document.body?.innerText.includes("Replay marker")',8000);
          const input=`document.querySelector('[data-testid="composer-input"] [contenteditable]')`;
          await evaluate('new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok(true))))');
          const point=await until(`(()=>{const r=${input}?.getBoundingClientRect();return r?.width&&{x:r.x+20,y:r.y+10}})()`,5000);
          for(const type of ['mousePressed','mouseReleased'])await send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1});
          await until(`document.activeElement===${input}`,3000);
          const text='review @helper now';
          await send('Input.insertText',{text});
          await delay(1200);
          receipt.editor=await evaluate(`${input}?.outerHTML.slice(0,600)`);
          receipt.storage=await evaluate(`Object.entries(localStorage).filter(([k,v])=>k.includes('chatDrafts')||v.includes("review @helper now")).map(([k,v])=>[k,v.slice(0,350)])`);
          receipt.focus=await evaluate('document.activeElement.outerHTML.slice(0,240)');
          assert.equal(await evaluate(`${input}.innerText`),text,'Wrong draft');
          const time=await evaluate('performance.timeOrigin');
          await send('Page.reload',{ignoreCache:true});
          await until(`performance.timeOrigin!==${time} && document.body?.innerText.includes('Replay marker')`);
          receipt.restored=await until(`${input}?.innerText===${JSON.stringify(text)} && ${input}.innerText`,4000);
          const post=async(path,body)=>{const r=await fetch(s.url+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,200)};
          await post('/__replay/advance',{at:500});
          const form=`document.body.innerText.includes('Choose a color')||!!document.querySelector('[data-testid="composer-live-form-toggle"]')`;
          receipt.appeared=await until(form,4000);
          const shot=await send('Page.captureScreenshot',{format:'png'});
          fs.writeFileSync(path.join(scratch,'form.png'),Buffer.from(shot.data,'base64'));
          const original=seed.timeline[0].body;
          const title='Recovered '+require('node:crypto').randomUUID().slice(0,8);
          const updated={...original,data:[{...original.data[0],title}]};
          const visible=`document.body.innerText.includes(${JSON.stringify(title)})`;
          receipt.title=title;
          receipt.probes=[];
          for(const stale of [true,false]){
            const before=s.stats(),start=s.history.length;
            await post('/__replay/disconnect',{hold:true});
            s.restoreForms(stale?original:updated);
            const probe={stale,before:before.wireConnections};
            receipt.probes.push(probe);
            await until(`fetch('/__replay/status').then(r=>r.json()).then(r=>r.wireConnections>${before.wireConnections} && r.listeners.wire>0)`,12000);
            const end=Date.now()+4500;
            do{
              probe.read=s.history.slice(start).some(e=>e.event==='snapshot'&&e.wireConnections>before.wireConnections&&e.titles.includes(stale?original.data[0].title:title));
              probe.visible=await evaluate(visible);
              if(probe.visible||stale&&probe.read)break;
              await delay(80);
            }while(Date.now()<end);
            await delay(300);
            probe.visible=await evaluate(visible);
            probe.text=await evaluate('document.body.innerText.slice(0,1500)');
            probe.after=s.stats().wireConnections;
            probe.deliveries=s.stats().frames-before.frames;
            const image=await send('Page.captureScreenshot',{format:'png'});
            fs.writeFileSync(path.join(scratch,stale?'stale.png':'recovered.png'),Buffer.from(image.data,'base64'));
            assert.equal(probe.deliveries,0);
          }
          const [negative,positive]=receipt.probes;
          receipt.recovered=negative.read&&!negative.visible&&negative.text.includes('Choose a color')&&positive.read&&positive.visible;
          await post('/__replay/advance',{at:1000});
          receipt.removed=await until(`!(${form})`,4000);
          await until(`${input}?.innerText===${JSON.stringify(text)}`,4000);
        }
        assert.deepEqual(errors,[]);
        return receipt;
      } finally {
        receipt.text=await evaluate('document.body?.innerText.slice(0,1000)');
        receipt.inputs=await evaluate(`Array.from(document.querySelectorAll('textarea,[contenteditable],input,[data-testid*=input]')).slice(0,12).map(el=>el.outerHTML.slice(0,200))`);
        receipt.stats=s.stats();
        const {data}=await send('Page.captureScreenshot',{format:'png'});
        fs.writeFileSync(path.join(scratch,'browser.png'),Buffer.from(data,'base64'));
        fs.writeFileSync(path.join(scratch,'browser.json'),JSON.stringify(receipt,null,2));
      }
    });
  }finally{await s.close()}
}
module.exports={proof,browser};
