// In-memory responses for a full, unmodified release. No upstream or credentials.
export function fixture(state,audit){
  const directory=state.directory;
  const project={id:'gallery',worktree:directory,name:'Gallery',time:{created:1710000000000,updated:1710000000000},sandboxes:[]};
  const session={id:state.sessionId,slug:'gallery',projectID:project.id,directory,title:'Component lab',version:'2.5.0',time:project.time,agent:'build',model:{providerID:'local',modelID:'example'},cost:0,tokens:{input:0,output:0,reasoning:0,cache:{read:0,write:0}}};
  const location={directory,worktree:directory,home:'/fixture/gallery',state:'/fixture/gallery/state',config:'/fixture/gallery/config',project};
  session.location={directory};
  project.canonical=directory;
  const responses={
    '/health':{ok:true,isOpenCodeReady:true,serverId:'gallery'},
    '/auth/session':{authenticated:true},
    '/api/config/settings':{projects:[{id:'gallery',path:directory,label:'Gallery'}],activeProjectId:'gallery',themeMode:state.theme},
    '/api/session':{data:[session]},
    [`/api/session/${state.sessionId}`]:{...session,data:session},
    [`/api/session/${state.sessionId}/message`]:{data:[]},
    '/api/info':location,'/api/path':location,'/api/location':location,
    '/api/project':[project],'/api/project/current':project,
    '/api/fs/home':{home:location.home,path:location.home},
    '/api/config':{data:[]},'/api/session/status':{},'/api/permission':state.permissions??[],
    '/api/form':{data:state.forms??[]},
    '/api/permission/request':{data:state.permissions??[]},
    [`/api/session/${state.sessionId}/permission`]:state.permissions??[],
    [`/api/session/${state.sessionId}/form`]:state.forms??[],
    '/api/agent':[{name:'build',mode:'primary',permission:[],options:{}}],
  };
  return function handle(url,res){
    const k=url.pathname;
    if(audit){
      if(k===`/api/session/${state.sessionId}`)audit.session++;
      if(state.forms?k==='/api/form'||k===`/api/session/${state.sessionId}/form`:
        k==='/api/permission/request'||k===`/api/session/${state.sessionId}/permission`)audit.requests++;
    }
    if(!k.startsWith('/api/')&&!(k in responses))return false;
    if(/\/events?$/.test(k)){
      res.writeHead(200,{'Content-Type':'text/event-stream'});
      res.write('data: {"type":"server.connected","properties":{}}\n\n');return true;
    }
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify(responses[k]??[]));
    return true;
  }
}
