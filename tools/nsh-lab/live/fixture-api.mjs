import assert from 'node:assert/strict'

export const virtualProject='/NSH-Lab'
const location={directory:virtualProject}
const model={id:'parity-live',providerID:'perf',variant:'default'}
const description={...model,modelID:model.id,name:'Parity Live Fixture',enabled:true,status:'active',
  capabilities:{tools:true,input:['text'],output:['text']},variants:[{id:'default'}],limit:{context:128000,output:4096},cost:[]}
const safeId=value=>{
  assert.match(value,/^[A-Za-z0-9_:-]{1,160}$/)
  return value
}
const text=value=>{
  assert.doesNotMatch(value,/(?:ses_|\/home\/|\/Users\/|https?:|bearer |api[_-]?key)/i)
  assert(value.length<=4096)
  return value
}
const options=items=>items.map(o=>({value:text(o.value),label:text(o.label),description:text(o.description)}))
function projectForm(raw,id,formId){
  assert(raw.id===formId&&raw.sessionID===id&&raw.fields.length===2)
  return {id:safeId(formId),sessionID:id,title:text(raw.title),
    metadata:{kind:text(raw.metadata.kind),tool:{messageID:safeId(raw.metadata.tool.messageID),id:safeId(raw.metadata.tool.id)}},
    fields:raw.fields.map(f=>({key:text(f.key),title:text(f.title),type:text(f.type),description:text(f.description),
      options:options(f.options),custom:f.custom===true}))}
}
// Pull only this synthetic session's records. No URL, body, response field
// or header supplied by the browser is ever forwarded to the backend.
export async function fixtureApi({session:{id,title},formId}){
  assert(/^ses_\w+$/.test(id)&&/^NSH lab [a-f0-9]+-\d+$/.test(title))
  async function own(path){
    const response=await fetch(`http://127.0.0.1:${process.env.STAND}/api/session/${id}${path}`,{
      headers:{'x-opencode-directory':process.env.PROJECT},signal:AbortSignal.timeout(10000)})
    assert(response.ok)
    return (await response.json()).data
  }
  const [session,forms,messages]=await Promise.all(['','/form','/message'].map(own))
  assert(session.id===id&&session.title===title)
  const form=projectForm(forms.find(x=>x.id===formId),id,formId)
  const created=Number(session.time.created)
  assert(Number.isFinite(created))
  const time={created,updated:created,busy:created}
  const record={id,title,location,projectID:'global',model,time,cost:0,tokens:{input:0,output:0,reasoning:0,cache:{read:0,write:0}}}
  const prompt=`fixture:question ${title}`
  const history=messages.filter(m=>m.text===prompt||m.content?.some(c=>c.text===prompt)).map(m=>({
    id:safeId(m.id),type:text(m.type),time:{created:Number(m.time.created)},model,
    ...(m.text===prompt?{text:prompt}:{content:[{type:'text',text:prompt}]})
  }))
  assert(history.length)
  const settings={lastDirectory:virtualProject,projects:[{id:'lab',path:virtualProject,label:'NSH Lab (synthetic)'}],activeProjectId:'lab'}
  const routes=new Map()
  const add=(route,body,method='GET')=>routes.set(method+' /api/'+route,JSON.stringify(body))
  add('session',{data:[record]})
  add('session/active',{data:{[id]:{type:'busy'}}})
  add(`session/${id}`,{data:record})
  add(`session/${id}/message`,{data:history})
  add(`session/${id}/form`,{data:[form]})
  add(`session/${id}/permission`,{data:[]})
  add('form',{location,data:[form]})
  add('sessions/status',{sessions:{[id]:{status:'busy',lastUpdateAt:created,turnStartedAt:created,metadata:{}}},
    pending:{[id]:{permissions:[],forms:[form],pages:[]}},context:{},complete:true,serverTime:created})
  add('project',[{id:'global',canonical:virtualProject,time,sandboxes:[]}])
  add('config/settings',settings)
  add('config',[])
  add('fs/home',{home:virtualProject,chatsRoot:virtualProject,canonicalChatsRoot:virtualProject,canonicalLegacyChatsRoot:virtualProject})
  add('fs/git-dirs',{directories:[]})
  add('fs/directory-stats',{stats:{}},'POST')
  add('git/projects',{projects:[{directory:virtualProject,isGitRepository:false,root:null,
    status:{isGitRepository:false,current:'',tracking:null,ahead:0,behind:0,files:[],isClean:true}}]},'POST')
  add('git/project-worktrees',{worktrees:[]},'POST')
  add('git/status/batch',{statuses:{}},'POST')
  add('git/status',{isGitRepository:false})
  add('git/worktrees',{worktrees:[]})
  add('opencode/health',{healthy:true})
  add('model',{location,data:[description]})
  add('model/default',{location,data:description})
  add('provider',{location,data:[{id:'perf',name:'Synthetic',activation:'enabled'}]})
  add('agent',{location,data:[{id:'build',name:'Build',mode:'primary',hidden:false,permissions:[]}]})
  for(const name of ['command','plugin'])add(name,{location,data:[]})
  // This read-only fixture has no native location registry or plugins.
  // The catalog client distinguishes that from an unready native location.
  add('debug/location',[])
  add('config/skills',{skills:[]})
  add('config/themes',{themes:[]})
  add('openchamber/session-index/children',{children:[]})
  add('openchamber/enterprise-policy',{enabled:false})
  add('terminal/sessions',{sessions:[]})
  add('guests',{guests:[]})
  add('session-drafts',{drafts:{}})
  add('session-folders',{folders:[]})
  routes.set('GET /auth/session',JSON.stringify({authenticated:true}))
  routes.set('GET /auth/passkey/status',JSON.stringify({enabled:false,hasPasskeys:false,passkeyCount:0,rpID:null}))
  routes.set('GET /health',JSON.stringify({status:'ok',isOpenCodeReady:true,serverId:'synthetic',openCodeRunning:true}))
  return (req,res)=>{
    const key=req.method+' '+req.url.split('?')[0]
    if(key==='GET /api/event'||key==='GET /api/openchamber/events'){
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'})
      res.write('data: {"type":"server.connected","properties":{}}\n\n')
      const timer=setInterval(()=>res.write(': connected\n\n'),10000)
      res.once('close',()=>clearInterval(timer))
      return
    }
    const body=routes.get(key)
    req.resume()
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Content-Type','application/json')
    if(body===undefined)return res.writeHead(403).end('{"error":"Unavailable in read-only preview"}')
    return res.writeHead(200).end(body)
  }
}
