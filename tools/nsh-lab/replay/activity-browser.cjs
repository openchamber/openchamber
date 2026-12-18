'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {setTimeout:delay}=require('node:timers/promises');
const {serve,json}=require('./server.cjs');
const {browser}=require('./browser.cjs');
const baseTime=1730000000000;
const steps=[
  ['stale',true,0],['idle',false,0],['busy-again',true,0],
  ['fresh-busy',true,10],['fresh-idle',false,20],['fresh-again',true,30]
];
function fixture(){
  const seed=structuredClone(require('./seed.json'));
  const row=seed.routes['GET /api/session'].data[0];
  const sessionID=row.id;
  // A lone user message makes the transcript itself an unfinished turn.
  seed.routes[`GET /api/session/${sessionID}/message`].data=[];
  seed.timeline=[];
  for(const [i,[,busy,updated]] of steps.entries()){
    const at=i*1000;
    // Only the native live list relists on session.updated. Keep the directory
    // snapshot untouched until the control refresh below. Times move forward.
    const time={created:baseTime-5000,updated:baseTime+at,idle:baseTime+[-1000,800,800,800,3800,3800][i],
      busy:baseTime+[-500,-500,1800,1800,1800,4800][i]};
    const info={...row,time};
    const routes={'GET /api/session':{data:[info],cursor:{}},['GET /api/session/'+sessionID]:{data:info,location:row.location},
      'GET /api/session/active':{data:i&&busy?{[sessionID]:{type:'running'}}:{}}};
    if(!i){Object.assign(seed.routes,routes);continue}
    for(const [route,body] of Object.entries(routes))seed.timeline.push({at,route,body});
    seed.timeline.push({at,channel:'wire',body:{type:'session.status',id:'evt_status'+i,created:baseTime+at,location:row.location,data:{sessionID,status:{type:busy?'busy':'idle'}}}},
      {at,channel:'wire',body:{type:'session.updated',id:'evt_row'+i,created:baseTime+at,location:row.location,data:{sessionID,time}}});
    if(updated)seed.timeline.push({at,channel:'control',body:{type:'openchamber:session-created',properties:{directory:'/fixture',sessionId:sessionID}}});
  }
  return seed;
}
async function probe(scratch,site){
  const seed=fixture();
  fs.writeFileSync(path.join(scratch,'activity-seed.json'),JSON.stringify(seed,null,2));
  const s=await serve({scratch,site,seed});
  const report={build:s.build,history:s.history,observations:[]};
  try{
    return await browser(scratch,async({send,evaluate,until,errors})=>{
      report.errors=errors;
      const conn=JSON.stringify({server:s.url,project:'/fixture',token:''});
      await send('Page.addScriptToEvaluateOnNewDocument',{source:`if(location.origin===${JSON.stringify(s.url)}&&window===top){
        localStorage.setItem('nsh:dev.openchamber.nsh.testbuild:openchamber.nsh.testbuild.connection',${JSON.stringify(conn)});
      }`});
      await send('Page.navigate',{url:s.url+'/?session=ses_replay0001'});
      await until(`document.body?.innerText.includes('Replay fixture')&&!!document.querySelector('[data-testid="composer-input"]')`);
      for(const [index,[name]] of steps.entries()){
        if(index)await json(s.url+'/__replay/advance',{at:index*1000});
        await delay(index?1400:2000);
        const point=await evaluate(`({
          text:document.body.innerText.slice(0,800),
          labels:[...document.querySelectorAll('[aria-label],[data-testid]')].map(el=>[el.getAttribute('aria-label'),el.dataset.testid]).filter(pair=>/stop|send|abort|queue|running|model/i.test(pair.join(' '))),
          stop:[...document.querySelectorAll('[aria-label],[data-testid]')].some(el=>el.getBoundingClientRect().width>0&&(/stop generating/i.test(el.getAttribute('aria-label')||'')||/-stop(-icon|-disc)?$/.test(el.dataset.testid||'')))
        })`);
        report.observations.push({name,...point});
        fs.writeFileSync(path.join(scratch,name+'.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
      }
      assert.deepEqual(errors,[]);
      const flags=report.observations.map(o=>o.stop);
      const readAll=steps.every((_,i)=>s.history.some(e=>e.event==='sessions'&&e.ms===1000*i&&e.endpoint.includes('limit=100')));
      const active=s.history.some(e=>e.ms===0&&e.endpoint==='/api/session/active'&&!e.observed.length);
      const directory=s.history.filter(e=>e.endpoint?.startsWith('/api/session?limit=500&directory='));
      report.directoryReads=directory.map(e=>e.ms);
      report.controls=active&&readAll&&directory.some(e=>e.ms===0)&&directory.some(e=>e.ms===3000)&&
        !directory.some(e=>[1000,2000].includes(e.ms))&&!flags[0]&&!flags[1]&&flags[3]&&!flags[4]&&flags[5];
      report.outcome=!report.controls?'inconclusive':flags[2]?'not-reproduced':'reproduced';
      return report;
    });
  }finally{
    report.stats=s.stats();
    fs.writeFileSync(path.join(scratch,'activity-browser.json'),JSON.stringify(report,null,2));
    await s.close();
  }
}
module.exports={probe};
