import {pathToFileURL} from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
const {build}=await import(pathToFileURL(path.resolve('work/node_modules/vite/dist/node/index.js')).href);
const root=path.resolve('work/packages/web'),ui=path.resolve('work/packages/ui/src'),sdk=path.resolve('work/packages/sdk/src');
const auto=process.env.CAPTURE_AUTO==='1';
const registry=auto?(await import('./auto-registry.mjs')).autoRegistry(ui):null;
const html='<!doctype html><html lang="en"><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="/capture.tsx"></script></body></html>';
fs.writeFileSync(root+'/index.html',html);
fs.copyFileSync(new URL(auto?'./auto-entry.tsx':'./entry.tsx',import.meta.url),root+'/capture.tsx');
await build({root,configFile:false,envFile:false,cacheDir:path.resolve('work/cache'),logLevel:'error',
  resolve:{alias:{'@openchamber/sdk/schemas':sdk+'/schemas.ts','@openchamber/sdk':sdk+'/index.ts','@openchamber/ui':ui,'@web':root+'/src','@':ui}},
  define:{'process.env':'{}',global:'globalThis',__APP_VERSION__:JSON.stringify(JSON.parse(fs.readFileSync(root+'/package.json')).version)},
  worker:{format:'es'},css:{postcss:path.resolve('work')},
  plugins:[{name:'lab',enforce:'pre',
    resolveId(id){if(id==='virtual:pwa-register')return '\0pwa'},
    load(id){if(id==='\0pwa')return 'export const registerSW=()=>{}'},
    transform(src,id){
      if(auto){
        // Rollup may place entrypoint code in a chunk shared with a leaf.
        // A component import in /view must not start either application entrypoint.
        const marker=id===ui+'/main.tsx'?'const runtimeAPIs =':id===root+'/src/main.tsx'?'startApp(start);':null;
        if(!marker)return;
        const offset=src.indexOf(marker);
        if(offset<0||src.indexOf(marker,offset+marker.length)>=0)throw Error('Synthetic startup guard no longer matches '+id);
        return src.slice(0,offset)+"\nif (location.pathname !== '/view') {\n"+src.slice(offset)+'\n}\n';
      }
      if(id===ui+'/components/chat/FormDock.tsx')return src+'\nexport {FormDockPanel};';
      if(id===ui+'/components/ui/dropdown-menu.tsx')return src.replace('defaultOpen={defaultOpen}', 'defaultOpen={defaultOpen ?? globalThis.__restoreOpen}');
    }
  },...(registry?[registry]:[])],
  build:{target:'esnext',outDir:path.resolve('site'),emptyOutDir:true,minify:false,reportCompressedSize:false,cssCodeSplit:false,rollupOptions:{onwarn(){}}}});
