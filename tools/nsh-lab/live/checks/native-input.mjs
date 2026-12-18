// Run as run.mjs only in a private copy of the BB live adapter.
import {Engine,json} from './engine.mjs'
import {typing} from './typing.mjs'
import fs from 'node:fs'
const engine=new Engine()
try{
  const spec=JSON.parse(fs.readFileSync('sidebar.json'))
  await engine.start([spec.path],false)
  engine.shared=true
  engine.identify=i=>`1234abcd-${i}`
  engine.actions=spec.actions
  const v=await engine.open(1)
  json('ordinary-typing',await typing(v.p,'active','key'))
  await engine.dispose(1)
}finally{await engine.close()}
