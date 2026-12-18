import fs from 'node:fs'
import path from 'node:path'
import http from 'node:http'
import net from 'node:net'
import assert from 'node:assert/strict'
import {privateSession} from './scope.mjs'
import {siteCatalog} from './catalog-readiness.mjs'
import {createHash} from 'node:crypto'
import {virtualProject} from './fixture-api.mjs'

const { NSH_PROOF, STAND, PROJECT } = process.env
const fixed = `${NSH_PROOF}/inputs/seal-final/archive/ad80162f/web/OpenChamber NSH Test`
const template = fs.readFileSync(`${fixed}/index.html`, 'utf8')
const tag = id => new RegExp(`(<script[^>]*id="${id}"[^>]*>)([\\s\\S]*?)(</script>)`)
const manifest = JSON.parse(template.match(tag('nsh-app'))[2])
const pinned = new Set([manifest.code,...Object.values(manifest.chunks)])
const other = JSON.parse(template.match(tag('nsh-fetch'))[2]).filter(x => !pinned.has(x))
const mime = {'.js':'text/javascript','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.html':'text/html','.woff2':'font/woff2','.ttf':'font/ttf','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'}
const api = /^\/(api|health|auth)(\/|\?|$)/
const headers = request => {
  const forwarded = {...request.headers, host:`127.0.0.1:${STAND}`}
  if (request.headers.origin) forwarded.origin = `http://127.0.0.1:${STAND}`
  return forwarded
}

export function publication(dir) {
  if (!dir) return {html:template}
  const build = JSON.parse(fs.readFileSync(`${dir}/bundle.json`))
  const prefix = `js-${path.basename(dir)}/`
  const app = {...manifest,code:`${prefix}bundle.js`,chunks:Object.fromEntries(build.chunks.map(name=>[name,prefix+name])),entryChunks:build.entryChunks,nativeExports:build.nativeExports}
  delete app.linked
  const replace = data => (_,open,body,close) => open+JSON.stringify(data).replaceAll('<','\\u003c')+close
  return {dir,prefix,html:template.replace(tag('nsh-app'),replace(app)).replace(tag('nsh-fetch'),replace(other))}
}

const hash=data=>createHash('sha256').update(data).digest('hex')
const viewWorker=fs.readFileSync(new URL('./view-events.js',import.meta.url))
const viewGate=fs.readFileSync(new URL('./view-gate.js',import.meta.url))
export function viewAssets(pub,boot){
  const app=JSON.parse(pub.html.match(tag('nsh-app'))[2])
  const names=new Set([app.code,...Object.values(app.chunks)])
  const generated=new Map([
    ['bootstrap.js',Buffer.from(`window.__lab=${JSON.stringify(boot).replaceAll('<','\\u003c')};
      if(document.querySelector('meta[name="nsh-group-view"]')){
        const isViewStream=value=>{
          const url=new URL(typeof value==='object'&&'url' in value?value.url:value,location.href);
          return url.origin===location.origin&&(url.pathname==='/api/event'||url.pathname==='/api/openchamber/events');
        };
        const bridged=new WeakSet();
        new MutationObserver(records=>{
          for(const record of records)for(const frame of record.addedNodes){
            if(frame.tagName!=='IFRAME'||!frame.hidden||frame.hasAttribute('src')||frame.hasAttribute('sandbox'))continue;
            const realm=frame.contentWindow;
            if(!realm||bridged.has(realm)||realm.origin!==window.origin)continue;
            bridged.add(realm);
            const localFetch=realm.fetch.bind(realm);
            realm.fetch=(input,init)=>(init?.method??input?.method??'GET').toUpperCase()==='GET'&&isViewStream(input)
              ? window.fetch(input,init) : localFetch(input,init);
            realm.EventSource=new Proxy(realm.EventSource,{construct(target,args){
              return Reflect.construct(isViewStream(args[0])?window.EventSource:target,args);
            }});
          }
        }).observe(document.documentElement,{childList:true,subtree:true});
      }
      for(const id of ['dev.openchamber.nsh.testbuild','openchamber.nsh.testbuild'])
        localStorage.setItem('nsh:'+id+':openchamber.nsh.testbuild.connection',JSON.stringify({server:location.origin,project:${JSON.stringify(virtualProject)},token:''}));`)],
    ['view-events.js',viewWorker],
    ['view-gate.js',viewGate],
    ['view-binding.json',Buffer.from(JSON.stringify({generation:boot.generation,version:boot.version}))],
    ['index.html',Buffer.from(`<!doctype html><html><head><meta charset="utf-8">
      <meta name="nsh-view-generation" content="${boot.generation}">
      <meta name="nsh-view-version" content="${boot.version}">
      <script id="lab-page" type="application/json">${JSON.stringify(pub.html.replace('<head>','<head><script src="/bootstrap.js"></script>')).replaceAll('<','\\u003c')}</script>
      <script defer src="/view-gate.js"></script></head><body>Connecting to the lab view…</body></html>`)]
  ])
  for(const name of generated.keys())names.add(name)
  // ad80162f loads these browser modules by URL outside the app chunk map.
  const browserModules=`address animation bootstrap buffer canvas components dom environment fetch gesture host hot
    i18n keymap list loader modules navigation page path reactive realm resource runtime scope standard testing values web-bridge`
  for(const file of browserModules.split(/\s+/))names.add(`browser.875a915776/${file}.js`)
  for(const asset of [app.runtime,app.glue,app.wasm,app.host,...Object.values(app.assets),...Object.values(app.data),
    ...Object.values(app.sides).map(side=>side.url),...app.fonts,...Object.values(app.chunkFonts).flat(),
    ...[...pub.html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m=>m[1])]){
    if(asset&&!asset.startsWith('data:'))names.add(asset.replace(/^\.\//,''))
  }
  const files={},sources=new Map()
  let trusted=true
  for(const name of [...names].sort()){
    if(generated.has(name)){files[name]=hash(generated.get(name));continue}
    const candidate=name.startsWith(pub.prefix)
    const folder=candidate?pub.dir:fixed
    const src=path.resolve(folder,candidate?name.slice(pub.prefix.length):name)
    assert(src.startsWith(folder+'/')&&fs.realpathSync(src)===src)
    files[name]=hash(fs.readFileSync(src))
    const {ino,size,ctimeNs}=fs.statSync(src,{bigint:true})
    sources.set(name,{src,ino,size,ctimeNs})
  }
  return {manifest:{entry:app.code,files},
    intact(){return trusted},
    verify(){
      if(!trusted)return false
      try{
        for(const [name,record] of sources){
          const st=fs.lstatSync(record.src,{bigint:true})
          if(st.ino!==record.ino||st.size!==record.size||st.ctimeNs!==record.ctimeNs){
            if(!st.isFile()||hash(fs.readFileSync(record.src))!==files[name])return trusted=false
          }
        }
      }catch{return trusted=false}
      return true
    },
    read(name){
      if(trusted&&generated.has(name))return generated.get(name)
      if(!trusted||!sources.has(name))return null
      try{
        const bytes=fs.readFileSync(sources.get(name).src)
        if(hash(bytes)===files[name])return bytes
      }catch{}
      trusted=false
      return null
    }}
}
export async function site(pub,warm=false,session=null,view=null) {
  const catalog=siteCatalog()
  let guard=session&&privateSession(session)
  const denied=new Set()
  const sockets = new Set()
  let sealed=!!warm
  const server = http.createServer((req,res) => {
    const end = (code,text='')=>res.writeHead(code).end(text)
    if(guard||warm==='shared'){
      const local=view?new URL(view.identity.origin).host:`127.0.0.1:${server.address().port}`
      if(req.headers.host!==local||req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin&&req.headers.origin!==`http://${local}`))return end(403)
      res.setHeader('Cross-Origin-Resource-Policy','same-origin')
      res.setHeader('Content-Security-Policy',`connect-src 'self' ws://${local} blob: data:; frame-ancestors ${view?"'none'":"'self'"};form-action 'self'`)
    }
    if(view){
      if(!view.valid())return end(410)
      if(req.url==='/__lab/ready'){
        if(!view.assets.verify())return end(410)
        res.setHeader('Content-Type','application/json')
        res.setHeader('Cache-Control','no-store')
        return end(view.ready?200:503,JSON.stringify({...view.publicIdentity,ready:view.ready}))
      }
      if(req.url==='/'){
        res.setHeader('Location',view.identity.path)
        return end(302)
      }
      if(req.url.startsWith('/?')&&req.url!==view.identity.path)return end(403)
      if(req.url.startsWith('/__lab/'))return end(404)
    }
    if (api.test(req.url)) {
      if(view)return view.api(req,res)
      if(sealed)return end(503)
      const readPost=req.method==='POST'&&/^\/api\/(?:git\/(?:projects|project-worktrees|status\/batch)|fs\/directory-stats)(?:\?|$)/.test(req.url)
      if(guard&&(!guard.allow(req.url)||(!readPost&&!['GET','HEAD'].includes(req.method)))){
        denied.add(req.method+' '+req.url.split('?')[0])
        return end(403)
      }
      catalog.track(req,res)
      const up = http.request({host:'127.0.0.1',port:STAND,path:req.url,method:req.method,headers:{...headers(req),'accept-encoding':'identity'}},r=>{
        if(guard)return guard.respond(r,res)
        res.writeHead(r.statusCode,r.headers)
        r.pipe(res)
      })
      up.on('error',()=>res.headersSent ? res.destroy() : end(502))
      res.on('close',()=>up.destroy())
      req.pipe(up)
      return
    }
    if(!req.url.startsWith('/')||req.url.startsWith('//')||req.url.includes('\\'))return end(400)
    const name = new URL(req.url,'http://local').pathname.slice(1)
    if(view){
      const key=name||'index.html'
      if(!Object.hasOwn(view.assets.manifest.files,key))return end(404)
      const bytes=view.assets.read(key)
      if(!bytes)return end(410)
      res.writeHead(200,{'Content-Type':mime[path.extname(key)]??'application/octet-stream','Cache-Control':'no-store'}).end(bytes)
      return
    }
    if((warm==='app'||warm==='shared')&&(!name||name==='index.html')){
      res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'}).end(pub.html.replace('<head>','<head><script>window.__ocWarm=true</script>'))
      return
    }
    if(warm==='wasm' && /^nsh-start\.[a-f0-9]+\.js$/.test(name)){
      const bootstrap=fs.readFileSync(`${fixed}/${name}`,'utf8')
      assert(bootstrap.includes('await entrySides;'))
      res.writeHead(200,{'Content-Type':'text/javascript'}).end(bootstrap.replace('await entrySides;',`await entrySides;
        await new Promise(ok=>window.__ocRelease=ok); delete window.__ocRelease;`))
      return
    }
    if (!name || name==='index.html') {
      res.writeHead(200,{'Content-Type':'text/html;charset=utf-8','Cache-Control':'no-store'}).end(pub.html)
      return
    }
    const js = pub.dir && name.startsWith(pub.prefix)
    const base = js ? pub.dir : fixed
    const file = path.resolve(base,js?name.slice(pub.prefix.length):name)
    if (!file.startsWith(base+'/') || !fs.statSync(file,{throwIfNoEntry:false})?.isFile() || (js&&!file.endsWith('.js'))) return end(404)
    res.writeHead(200,{'Content-Type':mime[path.extname(file)]??'application/octet-stream','Content-Length':fs.statSync(file).size,'Cache-Control':'private, max-age=86400'})
    fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res)
  })
  server.on('connection',s=>{sockets.add(s);s.once('close',()=>sockets.delete(s))})
  server.on('upgrade',(req,s,head)=>{
    if (sealed || !api.test(req.url)) return s.destroy()
    if(guard)return s.destroy()
    const up = net.connect(Number(STAND),'127.0.0.1',()=>{
      const h = Object.entries(headers(req)).map(([k,v])=>`${k}: ${v}`).join('\r\n')
      up.write(`${req.method} ${req.url} HTTP/1.1\r\n${h}\r\n\r\n`)
      up.write(head)
      up.pipe(s).pipe(up)
    })
    s.on('error',()=>up.destroy()).on('close',()=>up.destroy())
    up.on('error',()=>s.destroy()).on('close',()=>s.destroy())
  })
  await new Promise((resolve,reject)=>{
    server.once('error',reject)
    if(view)server.listen(view.socket,resolve)
    else server.listen(0,'127.0.0.1',resolve)
  })
  return {
    denied,
    beginCatalog:()=>catalog.begin([{directory:PROJECT,workspace:null}]),
    origin:view?null:`http://127.0.0.1:${server.address().port}`,
    activate(owner){
      assert(sealed)
      if(warm==='shared'){
        assert(owner?.id)
        guard=privateSession(owner)
      }
      sealed=false
    },
    async close(){
      for(const s of sockets)s.destroy()
      await new Promise(resolve=>server.close(resolve))
    }
  }
}

async function request(url,body) {
  const options = {
    headers:{'content-type':'application/json','x-opencode-directory':PROJECT},
    signal:AbortSignal.timeout(30000)
  }
  if (body) Object.assign(options, {method:'POST',body:JSON.stringify(body)})
  const r = await fetch(`http://127.0.0.1:${STAND}/api/session${url}`, options)
  const text = await r.text()
  assert(r.ok,`fixture ${url}: ${r.status} ${text.slice(0,240)}`)
  if (text && !body || text && !url) return JSON.parse(text)
}
export const forms = async id => (await request(`/${id}/form`)).data
export async function removeFixture(id){
  assert(/^ses_\w+$/.test(id))
  const url=`http://127.0.0.1:${STAND}/api/session/${id}`
  const headers={'x-opencode-directory':PROJECT}
  const response=await fetch(url,{headers,method:'DELETE',signal:AbortSignal.timeout(15000)})
  assert(response.ok||response.status===404,`Session removal failed: ${response.status}`)
  const check=await fetch(url,{headers,signal:AbortSignal.timeout(10000)})
  assert(check.status===404||check.ok&&(await check.json()).data===null,`Session still present: ${check.status}`)
}
export async function fixture(i) {
  const title = `NSH lab ${i}`
  const r = await request('',{title})
  const id = r.data?.id ?? r.id
  assert(id?.startsWith('ses_'))
  try{
    await request(`/${id}/model`, {model:{id:'parity-live',providerID:'perf'}})
    await request(`/${id}/prompt`, {text:`fixture:question NSH lab ${i}`})
  }catch(e){await removeFixture(id);throw e}
  return {id,title}
}
