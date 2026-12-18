import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {fixture} from './fixture.mjs';
import {watchGallery} from './watch.mjs';
import {build} from './build.mjs';
import {incremental} from './incremental.mjs';
import {variants,catalog} from './catalog.mjs';
import {install} from './actions.mjs';
import {formDockStates, FORM_DIRECTORY, FORM_SESSION} from '../work/packages/nsh/src/ui/form-dock.states.ts';
import {permissionDockStates} from '../work/packages/nsh/src/ui/permission-dock.states.ts';

const web=path.resolve('web/OpenChamber NSH Test');
const template=fs.readFileSync(`${web}/index.html`,'utf8');
const startFile=template.match(/src="(nsh-start\.[\w]+\.js)"/)[1];
const start=fs.readFileSync(path.join(web,startFile),'utf8');
const tag=/<script type="application\/json" id="nsh-app">([\s\S]*?)<\/script>/;
const app=JSON.parse(template.match(tag)[1]);
const facades=Object.fromEntries(fs.readdirSync(`${web}/facades`).filter(x=>x.endsWith('.js')).map(x=>[x.split('.')[0],x]));
const json=(x)=>JSON.stringify(x).replaceAll('<','\\u003c');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.wasm':'application/wasm','.svg':'image/svg+xml','.woff2':'font/woff2','.woff':'font/woff','.png':'image/png'};
const scenes=[...permissionDockStates.filter(s=>!s.hidden),...formDockStates.filter(s=>!s.hidden&&s.forms.length&&!s.answer&&!s.locale&&!['dock-consent','dock-pointer'].includes(s.id)).map(s=>({...s,directory:FORM_DIRECTORY,sessionId:FORM_SESSION}))];
function descriptor(meta,version){
  const prefix=`bundle/${version}/`;
  return {...app,code:prefix+(meta.patch?'patch.js':'bundle.js'),chunks:Object.fromEntries(meta.chunks.map(c=>[c,prefix+c])),entryChunks:meta.entryChunks,entrySides:[...new Set(['nsh_part_overlays','nsh_part_toast','nsh_part_text_view',...catalog.flatMap(f=>f.sides??[])])]};
}
scenes.push(...variants,...catalog.map(f=>({fixture:f.name,id:f.name+'-canvas',width:360,canvas:variants.filter(s=>s.fixture===f.name&&!s.open)})));
export function scene(id,theme='light'){
  const s=scenes.find(s=>s.id===id);
  if(!s||!['light','dark'].includes(theme))throw Error('Unknown state or theme');
  return {...s,theme};
}
function send(res,body,type='text/html'){
  res.setHeader('Content-Type',type);
  res.end(body);
}
function file(res,dir,rel){
  const target=path.resolve(dir,rel);
  if(!target.startsWith(path.resolve(dir)+'/')||!fs.statSync(target,{throwIfNoEntry:false})?.isFile()){
    res.writeHead(404);return res.end();
  }
  res.setHeader('Content-Type',mime[path.extname(rel)]??'application/octet-stream');
  res.setHeader('Cache-Control',dir===web?'private, max-age=3600':'no-store');
  fs.createReadStream(target).pipe(res);
}
export async function serve(port=0,custom=null,hot=null,bundle=process.env.GALLERY_BUNDLE||'bundle',audit){
  const backend=fixture(custom??scene('permission-dock-single'),audit);
  let full=false;
  const server=http.createServer(async(req,res)=>{
    if(process.env.TRACE)console.log('GET',req.url);
    try{
      if(!/^127\.0\.0\.1:\d+$/.test(req.headers.host)||req.method!=='GET'){res.writeHead(403);return res.end()}
      res.setHeader('Content-Security-Policy',"default-src 'self' blob: data:; connect-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'");
      res.setHeader('Cache-Control','no-store');
      const url=new URL(req.url,'http://localhost');
      const p=decodeURIComponent(url.pathname.slice(1));
      if(hot&&p==='edits')return hot.subscribe(res);
      if(hot&&p==='gallery-start.js')return send(res,start.replace('player.preloadSides(app.sides);',`player.preloadSides(app.sides);
        let active=Number(app.code.split('/').at(-2));
        let loadedBasis=app.galleryBasis;
        const inputScene=JSON.parse(params.scene);
        const drafts=new Map();
        const cell=e=>e?.closest?.('[data-testid^="cell-"]')?.dataset.testid.slice(5);
        document.addEventListener('input',e=>{
          const id=cell(e.target);
          if(inputScene.fixture==='search'&&id&&e.target.matches('input'))drafts.set(id,e.target.value);
        },true);
        const edits=new EventSource('/edits');
        let queued=Promise.resolve();
        edits.onmessage=e=>{
          const version=Number(e.data);
          if(version<=active)return;
          active=version;
          queued=queued.then(async()=>{
            const response=await fetch('/generation/'+version);
            if(active!==version)return;
            if(!response.ok)throw Error(await response.text());
            const {chunks,code,basis}=await response.json();
            for(const key in chunks)chunks[key]=url(chunks[key]);
            status.hidden=true;
            const start=Date.now();
            const realm=Array.from(document.querySelectorAll('iframe[hidden]')).map(f=>f.contentWindow).find(w=>w?.__galleryShow);
            const live=realm&&basis&&basis===loadedBasis&&code.endsWith('/patch.js')&&!location.search.includes('remount=1');
            const field=document.activeElement;
            const focus=inputScene.fixture==='search'&&cell(field)&&field.matches('input')?
              {id:cell(field),start:field.selectionStart,end:field.selectionEnd,direction:field.selectionDirection}:null;
            if(live){
              realm.__galleryRestore(Object.fromEntries(drafts));
              await new Promise((resolve,reject)=>{
                const script=realm.document.createElement('script');
                script.type='module';
                script.onload=()=>{script.remove();resolve()};
                script.onerror=()=>{script.remove();reject(Error('Patch import failed'))};
                script.src=url(code.replace('/patch.js','/live.js'));
                realm.document.head.append(script);
              });
              player.requestPump();
            }else{
              for(const row of inputScene.canvas??[inputScene])if(drafts.has(row.id))row.value=drafts.get(row.id);
              loadedBasis=null;
              await player.runModule(url(code),{capabilities:app.capabilities,appId:app.id,chunks,nativeExports:app.nativeExports,linked:true,params:{...params,scene:JSON.stringify(inputScene),patch:code.endsWith('/patch.js')}});
              loadedBasis=basis;
            }
            if(focus){
              for(let i=0;i<12;i++){
                await new Promise(requestAnimationFrame);
                const next=Array.from(document.querySelectorAll('[data-testid^="cell-"] input')).find(e=>cell(e)===focus.id);
                if(!next||next===field)continue;
                if(document.activeElement===document.body||document.activeElement===next){
                  next.focus({preventScroll:true});
                  next.setSelectionRange(focus.start,focus.end,focus.direction);
                }
                break;
              }
            }
            window.galleryRun={start,end:Date.now(),live:!!live,basis};
            document.dispatchEvent(new Event('gallery-reset'));
          }).catch(e=>fail('Cannot refresh the gallery.',String(e)));
        };`),'text/javascript');
      if(hot&&/^generation\/\d+$/.test(p)){
        const id=Number(p.split('/')[1]);
        const item=hot.at(id);
        if(!item)throw Error('Stale build');
        await item.ready;
        const {chunks,code}=descriptor(JSON.parse(fs.readFileSync(`${item.dir}/bundle.json`)),id);
        return send(res,json({chunks,code,basis:item.basis}),'application/json');
      }
      if(p==='full'){full=true;return send(res,template)}
      if(full&&backend(url,res))return;
      const q=url.searchParams;
      const id=q.get('state')??'permission-dock-single';
      if(['','nsh','react','scene.json'].includes(p)){
        const state=custom??scene(id,q.get('theme')??'light');
        if(p==='scene.json')return send(res,json(state),'application/json');
        if(p==='react')return send(res,fs.readFileSync('react/index.html','utf8').replace('<head>',()=>`<head><script>const u=new URL(location.href);u.searchParams.set('scheme','${state.theme==='dark'?'dark':'light'}');history.replaceState(null,'',u)</script><script type="application/json" id="scene">${json(state)}</script>`));
        if(p==='nsh'){
          const version=hot?.good??0;
          const item=hot?.at(version);
          await item?.ready;
          const meta=JSON.parse(fs.readFileSync(`${item?.dir??bundle}/bundle.json`));
          const html=hot?template.replace(startFile,'gallery-start.js'):template;
          const params=state.imported?{state:state.id,only:state.id,unit:state.unit}:{};
          const desc=descriptor(meta,version);
          if(state.imported){
            desc.nativeExports=meta.nativeExports;
            if(state.unit==='file-position-editor'&&!Object.hasOwn(app.sides,'nsh_part_editor'))throw Error('Missing nsh_part_editor preload');
            desc.entrySides=[...new Set([...desc.entrySides,...(state.unit==='file-position-editor'?['nsh_part_editor']:[]),'nsh_part_menu','nsh_part_command','nsh_part_data_table','nsh_part_color_picker',
              ...Object.keys(app.sides).filter(k=>k.startsWith('nsh_ui_set_')||k==='nsh_part_plot'||k==='nsh_std_crypto')])];
          }
          return send(res,html.replace(tag,()=>`<script type="application/json" id="nsh-params">${json({...params,scene:JSON.stringify(state),patch:!!meta.patch})}</script><script type="application/json" id="nsh-app">${json({...desc,galleryBasis:item?.basis})}</script>`));
        }
        const query=`?state=${encodeURIComponent(state.id)}&theme=${state.theme}`;
        return send(res,`<!doctype html><meta charset="utf-8"><title>NSH gallery</title>
          <style>body{color-scheme:${state.theme};background:Canvas;color:CanvasText;font:14px system-ui;margin:12px}main{display:flex;flex-wrap:wrap;gap:10px}iframe{display:block;border:none;width:100%;height:438px}section{flex:1;min-width:min(100%,${state.width}px)}form{display:flex;align-items:center;gap:12px;flex-wrap:wrap}a{color:inherit}button,select{font:inherit}</style>
          <form>${custom?'':`<select name="state" onchange="this.form.submit()">${scenes.map(s=>`<option ${s.id===state.id?'selected':''}>${s.id}</option>`).join('')}</select><select name="theme" onchange="this.form.submit()">${['light','dark'].map(t=>`<option ${t===state.theme?'selected':''}>${t}</option>`).join('')}</select>`}
          <a href="/scene.json${query}" download="scene.json">Save inputs</a>
          <button type="button" onclick="location.reload()">Reset</button></form>
          <main>${['nsh','react'].map(k=>`<section><p><a href="/${k}${query}">${k==='nsh'?'Native Shell':'React'}</a>
          <button type="button" data-save>Save actions</button></p><iframe title="${k}" src="/${k}${query}"></iframe></section>`).join('')}</main>
          <script>
          for(const panel of document.querySelectorAll('section')){
            const frame=panel.querySelector('iframe'),save=panel.querySelector('[data-save]');
            const actions=[],input=${json(state)};
            let recorder;
            frame.onload=()=>{
              actions.length=0;
              frame.contentDocument.addEventListener('gallery-reset',()=>{actions.length=0});
              if(input.targets){recorder=(${install.toString()})(frame.contentDocument,input.targets);return}
              frame.contentDocument.addEventListener('click',event=>{
                const match='button,[role=tab],[role=button],[role=radio]';
                for(let b=event.target.closest(match);b;b=b.parentElement?.closest(match)){
                  const label=b.getAttribute('aria-label')||b.innerText.trim();
                  if(label&&event.detail>0){
                    const count=[...frame.contentDocument.querySelectorAll(match)].filter(x=>(x.getAttribute('aria-label')||x.innerText.trim())===label).length;
                    if(count===1)actions.push(label);
                    break;
                  }
                }
              },true);
            };
            save.onclick=()=>{
              if(recorder)Object.assign(input,recorder.save());
              else {
                input.actions=actions;
                const d=frame.contentDocument.querySelector('[role=dialog],[role=region][aria-label]');
                if(!d)return;
                input.afterText=d.innerText.replace(/\\s+/g,' ').trim().replace(/Always: .*? Allow once/,'Always: … Allow once');
              }
              const link=document.createElement('a');
              link.href=URL.createObjectURL(new Blob([JSON.stringify(input,null,2)],{type:'application/json'}));
              link.download=input.id+'-'+input.theme+'.json';link.click();
              setTimeout(()=>URL.revokeObjectURL(link.href),1000);
            }
          }
          </script>`);
      }
      const match=/^bundle\/(\d+)\/([\w.-]+\.js)$/.exec(p);
      if(match){
        const item=hot?.at(Number(match[1]));
        if(hot&&!item)throw Error('Stale generation');
        await item?.ready;
        const text=fs.readFileSync(path.join(item?.dir??bundle,match[2]),'utf8').replace(/(from|import)"(nsh(?:[/:][\w/-]+)?|openchamber-native)"/g,(_,op,name)=>`${op}"/facades/${facades[name.replace(/[/:]/g,'-')]}"`);
        return send(res,text,'text/javascript');
      }
      if(p.startsWith('assets/')&&fs.existsSync('react/'+p))return file(res,'react',p);
      return file(res,web,p);
    }catch(e){res.writeHead(400);res.end(e.message)}
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok));
  return {url:`http://127.0.0.1:${server.address().port}`,close:()=>{server.close();server.closeAllConnections()}};
}
if(process.argv[1]===import.meta.filename){
  const fast=process.env.GALLERY_WORK?incremental(process.env.GALLERY_WORK):null;
  if(process.env.GALLERY_WORK)await build();
  const hot=process.env.GALLERY_WORK?watchGallery(fast):null;
  const {url,close}=await serve(Number(process.env.PORT||48769),process.env.INPUT?JSON.parse(fs.readFileSync(process.env.INPUT)):null,hot);
  console.log(url,process.env.GALLERY_WORK);
  for(const sig of ['SIGTERM','SIGINT','SIGHUP'])process.once(sig,async()=>{close();await hot?.close()});
}
