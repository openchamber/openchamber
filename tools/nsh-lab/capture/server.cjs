'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{once}=require('node:events');
const optionalRoutes=require('./optional-routes.cjs');
const isolatedOffline=new Set(['GET /favicon.ico','GET /api/fs/home','GET /api/session-folders',
  'GET /api/location','GET /api/session','PUT /api/config/settings']);
const directory='/fixture',id='ses_replay0001',time={created:1730000000000,updated:1730000000000};
const project={id:'project_replay',directory,worktree:directory,canonical:directory,name:'Replay',time,sandboxes:[]};
const location={directory,worktree:directory,project,home:directory,state:directory,config:directory};
const session={id,slug:'replay',directory,location:{directory},projectID:project.id,title:'Replay fixture',time,version:'2.5.0',agent:'build',model:{providerID:'fixture',modelID:'fixture-a'},cost:0,tokens:{input:0,output:0,reasoning:0,cache:{read:0,write:0}}};
const form={id:'form_a',sessionID:id,title:'Choose a color',fields:[{key:'color',type:'string',title:'Color',required:true},{key:'notes',title:'Notes',type:'string'}]};
const data=data=>({location:{directory},data,cursor:{}});
const routes={
 '/health':{ok:true,isOpenCodeReady:true,opencodeReady:true,serverId:'lab'},
 '/auth/session':{authenticated:true},'/api/config/settings':{projects:[{id:project.id,path:directory,label:'Replay'}],activeProjectId:project.id,themeMode:'light',messageSearchEnabled:true},
 '/api/session':data([session]),['/api/session/'+id]:data(session),['/api/session/'+id+'/message']:data([]),
 '/api/info':location,'/api/path':location,'/api/location':location,'/api/project':[project],'/api/project/current':project,
 '/api/fs/home':{home:directory,path:directory,chatsRoot:'/fixture/chats'},'/api/git/status':{isGitRepository:false,files:[]},'/api/git/worktrees':[],
 '/api/config':data([]),'/api/session/active':data({}),'/api/session/status':{},'/api/permission':data([]),'/api/permission/request':data([]),
 ['/api/session/'+id+'/permission']:data([]),'/api/form':data([form]),['/api/session/'+id+'/form']:data([form]),
 '/api/agent':data([{id:'build',name:'build',mode:'primary',permission:[],options:{}}]),'/api/provider':data([]),'/api/model':data([]),
 '/api/plugin':data([{id:'fixture',name:'Fixture'}]),'/api/skill':data([]),'/api/command':data([]),'/api/config/skills':{skills:[]},
 '/api/openchamber/message-search/sessions':{status:'ok',hits:[],next:null,index:null},
 '/api/projects/path_L2ZpeHR1cmU/config':{},'/api/vcs':data(null),'/api/shell':data([]),'/api/mcp':data({}),
 '/api/experimental/job':data([]),'/api/fs/list':{entries:[]},'/api/fs/mkdir':{success:true},'/api/session-folders':{folders:[]},
 '/api/message-queue':{sessions:[],revision:0},'/api/terminal/sessions':{sessions:[]},'/api/opencode/health':{ready:true,healthy:true}
};
const streams={'/api/global/event':{type:'server.connected',id:'evt_lab',data:{},created:time.created},
 '/api/event':{type:'server.connected',id:'evt_api',data:{},created:time.created},
 '/api/openchamber/events':{type:'openchamber:event-stream-ready',properties:{connectedAt:time.created,connectionId:'fixture'}}};
const mime={'.js':'text/javascript','.css':'text/css','.html':'text/html','.woff2':'font/woff2','.woff':'font/woff','.svg':'image/svg+xml','.png':'image/png','.ttf':'font/ttf','.wasm':'application/wasm','.json':'application/json'};
const controlled=entry=>entry.kind==='event'||entry.kind==='request'||
  entry.request.path==='/api/openchamber/message-search/sessions'||entry.request.path.endsWith('/form/form_a/reply');
async function serve(view=false, flow=false, expected, site='site', emptySearch=false){
  require('./network.cjs').requireLoopback();
  const responses=[],events=[],clients=new Set();
  const journal=[],refusals=[],offline=new Set();
  const replyRoute=`/api/session/${id}/form/${form.id}/reply`;
  let origin,denied=0,formOpen=false,pendingReply,cursor=0,mismatch;
  function consume(entry){
    if(!expected||!controlled(entry)){journal.push(entry);return entry}
    const next=expected[cursor++];
    const signature=({body,...identity})=>JSON.stringify(identity);
    if(!next||signature(next)!==signature(entry)){
      mismatch=`Unexpected fixture entry ${cursor}: ${entry.kind} ${entry.channel??entry.request.path}`;
      return null;
    }
    journal.push(next);
    return next;
  }
  const server=http.createServer(async(req,res)=>{
    const deny=()=>{denied++;refusals.push({method:req.method,path:req.url?.split('?')[0]});res.writeHead(403).end()};
    if(req.headers.host!==origin.slice(7)||req.headers.authorization||req.headers.cookie||!req.url.startsWith('/'))return deny();
    const u=new URL(req.url,origin),k=u.pathname;
    if(u.origin!==origin)return deny();
    if((flow&&optionalRoutes.has(`${req.method} ${k}`))||(view&&isolatedOffline.has(`${req.method} ${k}`))){
      offline.add(`${req.method} ${k}`);
      res.writeHead(404,{'Content-Type':'application/json','Cache-Control':'no-store'}).end('{"error":"Offline synthetic fixture"}');
      return;
    }
    if(req.method!=='GET'&&!(req.method==='POST'&&(k==='/api/fs/mkdir'||(flow&&k===replyRoute))))return deny();
    const request={method:req.method,path:k,query:[...u.searchParams]};
    const json=(body,answer)=>{
      const entry=consume({kind:'response',request,status:200,body,...(answer&&{answer})});
      if(!entry)return deny();
      responses.push({route:k,status:entry.status,body:entry.body});
      res.writeHead(entry.status,{'Content-Type':'application/json'}).end(JSON.stringify(entry.body));
    };
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
    res.setHeader('Cache-Control','no-store');
    if(flow&&!view&&k===replyRoute){
      if(req.method!=='POST'||!formOpen||pendingReply)return deny();
      let text='', answer;
      try{
        for await(const chunk of req){
          text+=chunk;
          if(text.length>2048){req.destroy();return;}
        }
        answer=JSON.parse(text).answer;
      }catch{return deny()}
      if(!answer||!['Blue','Red'].includes(answer.color)||Object.keys(answer).some(key=>!['color','notes'].includes(key))||
        (answer.notes!==undefined&&!['','Sky'].includes(answer.notes)))return deny();
      if(!consume({kind:'request',request,answer}))return deny();
      pendingReply=()=>json(data(true),answer);
      return;
    }
    if(!view&&Object.hasOwn(streams,k)){
      res.writeHead(200,{'Content-Type':'text/event-stream'});
      res.write(`data: ${JSON.stringify(streams[k])}\n\n`);events.push({channel:k,body:streams[k]});
      if(k!=='/api/openchamber/events'||flow){clients.add(res);res.on('close',()=>clients.delete(res))}
      return;
    }
    if(!view&&Object.hasOwn(routes,k)){
      if(flow&&emptySearch&&k==='/api/command')return json(data([{name:'fixture-example',description:'Synthetic fixture',template:'Blue',source:'command'}]));
      if(flow&&(k==='/api/form'||k===`/api/session/${id}/form`))return json(data(formOpen?[form]:[]));
      if(flow&&k==='/api/openchamber/message-search/sessions'){
        if(!['Blue','Red'].includes(u.searchParams.get('q')))return deny();
        const hit={sessionId:id,sessionTitle:session.title,directory,messageId:'msg_fixture',
          role:'user',createdAt:time.created,snippet:`Synthetic result: ${u.searchParams.get('q')}`,matchCount:1};
        return json({status:'ok',hits:emptySearch?[]:[hit],next:null,index:null});
      }
      return json(routes[k]);
    }
    if(!view&&flow&&emptySearch&&k==='/api/config/command-configs')return json({commands:[]});
    if(k.startsWith('/api/'))return deny();
    const file=(k===(view?'/view':'/'))?'index.html':k.slice(1);
    if(!/^(?:index\.html|assets\/[a-zA-Z0-9_.-]+|fonts\/[a-zA-Z0-9_.\/-]+)$/.test(file)||file.includes('..')||!fs.statSync(site+'/'+file,{throwIfNoEntry:false})?.isFile())return deny();
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]||'application/octet-stream'});
    fs.createReadStream(site+'/'+file).pipe(res);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');origin='http://127.0.0.1:'+server.address().port;
  function event(body,record){
    const targets=[...clients].filter(c=>!record||['/api/event','/api/global/event'].includes(c.req.url.split('?')[0]));
    if(record&&targets.length!==1)throw Error('Expected one application event stream');
    for(const c of targets){
      const channel=c.req.url.split('?')[0];
      const replay=record?consume({kind:'event',channel,type:body.type,body}):{body};
      if(!replay)throw Error(mismatch);
      c.write(`data: ${JSON.stringify(replay.body)}\n\n`);
      const frame={channel,body:replay.body};
      events.push(frame);
    }
  }
  return {origin,responses,events,journal,refusals,offline,denied:()=>denied,
    mismatch:()=>mismatch, remaining:()=>expected?expected.length-cursor:0,emit(){
    formOpen=true;
    event({id:'evt_fixture1',type:'form.created',created:time.created+500,location:{directory},data:{form}},flow);
  },settle(){
    if(!pendingReply||!formOpen)throw Error('No form reply waiting');
    formOpen=false;
    const answer=journal.findLast(entry=>entry.kind==='request').answer;
    event({id:'evt_fixture2',type:'form.replied',created:time.created+1000,location:{directory},data:{id:form.id,sessionID:id,answer}},true);
  },release(){
    if(!pendingReply||formOpen)throw Error('No settled reply waiting');
    pendingReply();pendingReply=undefined;
  },finishReplay(){
    if(pendingReply||mismatch||(expected&&expected.length!==cursor))throw Error('Recorded effects did not finish');
    expected=undefined;
  },close(){server.closeAllConnections();server.close()}};
}
module.exports={serve,routes,streams,form,controlled};
