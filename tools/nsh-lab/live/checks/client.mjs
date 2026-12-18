import assert from 'node:assert/strict'
import {createHmac,randomBytes,randomUUID} from 'node:crypto'
import net from 'node:net'
import {createInterface} from 'node:readline'
export async function serveClient(serve,engine,run,body){
  const ready=Promise.withResolvers(),cancel=Promise.withResolvers(),owner=randomUUID()
  const server=serve(engine,90,0,{run,host:randomUUID(),owner,ready:ready.resolve,cancel:cancel.promise})
  try{
    const marker=await Promise.race([ready.promise,server])
    await body(async (request,revision)=>{
      const socket=net.connect(marker.socket)
      socket.setTimeout(15000,()=>socket.destroy(Error('Timed out')))
      try{
        const lines=createInterface({input:socket})[Symbol.asyncIterator]()
        const challenge=randomBytes(32).toString('hex')
        const identity={run,candidate:marker.candidate,challenge}
        let mac=role=>createHmac('sha256',owner).update(role+challenge).digest('hex')
        if(revision!==undefined){
          Object.assign(identity,{leaseId:marker.leaseId,host:marker.host,socket:marker.socket,revision})
          mac=(await import('../lease-wire.mjs')).workLeaseProof(marker,identity)
          assert(mac)
        }
        socket.write(JSON.stringify(identity)+'\n')
        assert.equal(JSON.parse((await lines.next()).value).proof,mac('server'))
        socket.write(JSON.stringify({...request,proof:mac('client')})+'\n')
        return JSON.parse((await lines.next()).value)
      }finally{socket.destroy()}
    })
  }finally{cancel.resolve();await server}
}
