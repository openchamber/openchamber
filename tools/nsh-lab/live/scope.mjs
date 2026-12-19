import {Transform} from 'node:stream'
const routes=new Set(`agent command config config/command-configs config/external-opencode-plugin config/settings config/skills config/themes
form fs/directory-stats fs/home fs/git-dirs git/projects git/project-worktrees git/status git/status/batch git/worktrees guests model model/default
openchamber/enterprise-policy openchamber/models-metadata openchamber/nodes/session-moves/SELF openchamber/received-pages openchamber/session-index/children
openchamber/share-pages/waiting opencode/health opencode/trust plugin project provider quota/extensions quota/providers routing session session/active
session/SELF session/SELF/message session/SELF/permission session/SELF/form session-drafts session-folders session-knowledge/summary session-todos/SELF
sessions/SELF/view sessions/status small-model source-control/binding source-control/instances source-control/providers terminal/sessions
tracker/linear/auth/status tracker/providers version event global/event`.split(/\s+/))
const foreign=(s,id)=>Object(s)!==s&&s===String(s)&&(s.match(/ses_[\w-]+/g)??[]).some(x=>x!==id)
function scoped(item,id){
  if(Array.isArray(item))return item.map(x=>scoped(x,id)).filter(x=>x!==undefined)
  if(Object(item)!==item)return foreign(item,id)?undefined:item
  if(Object.values(item).some(x=>foreign(x,id)))return undefined
  const out=Object.create(null)
  for(const [key,value] of Object.entries(item)){
    if(foreign(key,id))continue
    const clean=scoped(value,id)
    if(clean!==undefined)out[key]=clean
  }
  return out
}
export function privateSession({id}){
  const allow=url=>{
    try{
      const decoded=decodeURIComponent(url)
      if(foreign(decoded,id)||decoded.includes('..')||decoded.includes('\\')||decoded.includes('%'))return false
      const route=url.split('?')[0].replaceAll(id,'SELF')
      return ['/health','/auth/session','/auth/passkey/status'].includes(route)||(route.startsWith('/api/')&&routes.has(route.slice(5)))||
        /^\/api\/(?:projects\/path_[\w-]+\/config|source-control\/\w+\/auth\/status)$/.test(route)
    }catch{return false}
  }
  const respond=(r,res)=>{
    const headers={...r.headers}
    for(const key of Object.keys(headers)){
      if(key.startsWith('access-control-')||key.startsWith('cross-origin-')||['content-security-policy','set-cookie','location'].includes(key))delete headers[key]
    }
    delete headers['content-length']
    delete headers['transfer-encoding']
    if(headers['content-type']?.includes('text/event-stream')){
      res.writeHead(r.statusCode,headers)
      let partial=''
      r.setEncoding('utf8')
      r.pipe(new Transform({decodeStrings:false,transform(chunk,_encoding,cb){
        const events=(partial+chunk).split(/\r?\n\r?\n/)
        partial=events.pop()
        for(const event of events)if(!foreign(event,id))this.push(event+'\n\n')
        cb()
      }})).pipe(res)
      return
    }
    const chunks=[]
    r.on('data',x=>chunks.push(x))
    r.on('end',()=>{
      let data=Buffer.concat(chunks)
      if(foreign(data.toString(),id)){
        try{data=Buffer.from(JSON.stringify(scoped(JSON.parse(data),id)??null))}
        catch{return res.writeHead(403).end()}
      }
      res.writeHead(r.statusCode,headers).end(data)
    })
  }
  return {respond,allow}
}
