import {fixture,forms} from './site.mjs'
import {setTimeout as delay} from 'node:timers/promises'
const a=await fixture(721)
for(let i=0;i<80&&!(await forms(a.id)).length;i++)await delay(100)
const outline=(v,n=0)=>{
  if(n>8)return '*'
  if(v===null)return null
  if(Array.isArray(v))return v.length?[outline(v[0],n+1)]:[]
  if(v===true||v===false)return 'boolean'
  if(Number.isFinite(v))return 'number'
  if(Object(v)!==v)return v.startsWith('/')?'path':'string'
  return Object.fromEntries(Object.entries(v).slice(0,45).map(([key,x])=>[/^[a-zA-Z][\w.-]{0,45}$/.test(key)&&!key.startsWith('ses_')?key:'KEY',outline(x,n+1)]))
}
for(const p of ['health','api/config/settings','api/config','api/agent','api/fs/home','api/session','api/session/active','api/session/ID','api/session/ID/message','api/session/ID/form','api/form','api/sessions/status','api/project','api/model','api/model/default','api/opencode/health','api/opencode/trust','api/provider']){
  const r=await fetch(`http://127.0.0.1:${process.env.STAND}/${p.replace('ID',a.id)}`,{headers:{'x-opencode-directory':process.env.PROJECT}})
  const data=await r.json().catch(()=>null)
  console.log(p,r.status,JSON.stringify(outline(data)).slice(0,2400))
  if(p.endsWith('/message'))console.log('types',JSON.stringify((data?.data??[]).map(x=>outline(x))).slice(0,1800))
}
