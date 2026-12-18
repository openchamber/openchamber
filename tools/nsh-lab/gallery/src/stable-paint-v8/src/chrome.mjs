import {spawn} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
export async function chrome(){
  const profile=fs.mkdtempSync(path.resolve('chrome-'));
  const child=spawn(process.env.GALLERY_CHROME,['--headless=new','--no-first-run','--no-default-browser-check','--password-store=basic','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking','--disable-extensions','--disable-sync','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--disable-background-timer-throttling','--disable-features=MacAppCodeSignClone,CalculateNativeWinOcclusion','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:'ignore',env:{...process.env,HOME:profile,XDG_CONFIG_HOME:profile,XDG_CACHE_HOME:profile}});
  const done=once(child,'exit');
  let ws;
  async function close(){
    ws?.close();
    if(child.exitCode===null&&child.signalCode===null)child.kill();
    await done;
    fs.rmSync(profile,{recursive:true,force:true,maxRetries:4});
  }
  try{
    let port;
    for(let i=0;i<250;i++){
      if(child.exitCode!==null||child.signalCode!==null)throw Error(`Chrome failed, exit ${child.exitCode}, signal ${child.signalCode}`);
      const file=profile+'/DevToolsActivePort';
      const candidate=fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n')[0]:'';
      if(/^\d+$/.test(candidate)&&Number(candidate)>0&&Number(candidate)<=65535){port=candidate;break}
      await wait(20);
    }
    if(!port)throw Error('Chrome did not publish a valid DevTools port');
    const page=(await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x=>x.type==='page');
    ws=new WebSocket(page.webSocketDebuggerUrl);
    await once(ws,'open');
    const pending=new Map(),events=[],diagnostics=[];
    let seq=0;
    ws.onmessage=({data})=>{
      const {id,result,error,method,params}=JSON.parse(data);
      if(process.env.TRACE) console.error(id,method,params?.request?.url,params?.errorText);
      if(id){pending.get(id)?.(error,result);pending.delete(id)}
      else if(method==='Runtime.exceptionThrown'||method==='Runtime.consoleAPICalled'){
        const details=params.exceptionDetails;
        const message=details?.exception?.description??params.args?.map(a=>a.value??a.description).join(' ');
        events.push(message);
        diagnostics.push({method,level:details?'exception':params.type,message:message??'',timestamp:params.timestamp,
          exceptionId:details?.exceptionId,url:details?.url,errorObject:details?.exception?.subtype==='error'||params.args?.some(a=>a.subtype==='error'),stack:(details?.stackTrace??params.stackTrace)?.callFrames??[]});
      }
    };
    const call=(method,params={})=>new Promise((resolve,reject)=>{
      const id=++seq;
      const timer=setTimeout(()=>{pending.delete(id);reject(Error(method+' timeout'))},15000);
      pending.set(id,(error,result)=>{clearTimeout(timer);error?reject(Error(error.message)):resolve(result)});
      ws.send(JSON.stringify({id,method,params}));
    });
    await call('Runtime.enable');
    await call('Page.enable');
    if(process.env.TRACE) await call('Network.enable');
    const evaluate=async expression=>{
      const {result,exceptionDetails}=await call('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
      if(exceptionDetails)throw Error(exceptionDetails.exception?.description??exceptionDetails.text);
      return result.value;
    };
    const screenshot=async(file,clip)=>fs.writeFileSync(file,Buffer.from((await call('Page.captureScreenshot',{format:'png',clip})).data,'base64'));
    return {events,diagnostics,call,close,evaluate,screenshot};
  }catch(e){await close();throw e}
}
