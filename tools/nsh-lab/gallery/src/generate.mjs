import fs from 'node:fs';
import path from 'node:path';
const root='work/packages/nsh';
const config=root+'/reference/react/vite.config.mjs';
fs.writeFileSync(config,fs.readFileSync(config,'utf8').replace('alias: [','alias: [{ find: "@openchamber/account-core", replacement: path.join(packages,"account-core/src/index.ts") },'));
const selection=JSON.parse(fs.readFileSync('selection.json'));
for(const side of ['nsh','react']){
  const native=side==='nsh';
  const imports=[],registry=[];
  for(const [i,g] of selection.entries()){
    const dir=native?'harness':'reference/react';
    const file=`${root}/${dir}/fixtures/${g.unit}.tsx`;
    const source=`${root}/src/ui/${g.unit}.states`;
    const needle=`/${g.unit}.states"`;
    const before=fs.readFileSync(file,'utf8');
    if(!before.includes(needle))throw Error('Missing state import');
    let wrapper=before.replaceAll(needle,`/${g.unit}.states.gallery-${side}"`);
    if(!native)wrapper=wrapper.replace('import { ChatSurfaceProvider } from "@/components/chat/useChatSurfaceMode";','import { ChatSurfaceProvider } from "@/components/chat/ChatSurfaceContext";');
    if(!native)wrapper=wrapper.replace('import ar from "@/lib/i18n/messages/ar";','import {dict as ar} from "@/lib/i18n/messages/ar";');
    if(!native)wrapper=wrapper.replace(/import \{([^}\n]*\bLOCALES\b[^}\n]*)\} from "@\/lib\/i18n";/g,(_,names)=>
      `import {LOCALES} from "@/lib/i18n/runtime";\nimport {${names.split(',').filter(k=>k.trim()!=='LOCALES').join(',')}} from "@/lib/i18n";`);
    if(native)wrapper=wrapper.replace(/import (\w+) from "([^"]+\.(svg|png|ttf))(?:\?url)?";/g,(_,key,rel,ext)=>{
      const mime={svg:'image/svg+xml',png:'image/png',ttf:'font/ttf'}[ext];
      return `const ${key}="data:${mime};base64,${fs.readFileSync(path.resolve(path.dirname(file),rel)).toString('base64')}";`;
    });
    if(g.unit.endsWith('-page'))wrapper=wrapper.replace(/(data-testid|testID)(=[^\n]*?-frame`}[^\n]*?style=\{\{ )width: state\.width(?![^}]*height:)/g,'$1$2height: 940, width: state.width');
    fs.writeFileSync(file,wrapper);
    // Limit the original synthetic array, preserving object identity and helpers.
    const selector=native?'import {host as galleryHost} from "nsh"; const gallerySelectedId=galleryHost.params.state;':
      'const gallerySelectedId=new URLSearchParams(location.search).get("state");';
    const code=fs.readFileSync(source+'.ts','utf8')+`\n${selector}
      const galleryRow=${g.array}.find(row=>row.id===gallerySelectedId);
      if(galleryRow)${g.array}.splice(0,${g.array}.length,galleryRow);\n`;
    fs.writeFileSync(source+`.gallery-${side}.ts`,code);
    const mod=`./${native?'harness/':''}fixtures/${g.unit}`;
    registry.push(`${JSON.stringify(g.unit)}:async()=>{const {${g.component}:Fixture}=await import("${mod}");return ()=> <Fixture/>}`);
  }
  const shared=imports.join('\n')+`\nconst fixtures={${registry.join(',')}};\n`;
  if(native)fs.writeFileSync(root+'/gallery.tsx',`import "./src/host/install";
    import {host,mount,setColorScheme,setTheme,View,signal} from "nsh";
    import {resolveThemeTokens} from "./src/state/theme-tokens";
    import {getDefaultTheme} from "@/lib/theme/themes";
    ${shared}
    const input=JSON.parse(String(host.params.scene));
    setColorScheme(input.theme);
    setTheme({cssVars:{theme:resolveThemeTokens(getDefaultTheme(input.theme==="dark"))}});
    function Entry(){
      const loaded=signal(null);
      void fixtures[input.unit]().then(view=>loaded.set({view}),error=>console.error("Fixture load failed",String(error)));
      return <View class="flex-1 items-start bg-background">{loaded()?.view()}</View>
    }
    mount(Entry);`);
  else fs.writeFileSync(root+'/reference/react/main.tsx',`import {createRoot} from "react-dom/client";
    import {LogoProviders} from "./fixtures/openchamber-logo";
    import {TooltipProvider} from "@/components/ui/tooltip";
    import {ChildStoreManager} from "@/sync/child-store";
    import {SessionMessageLoader} from "@/sync/session-message-loader";
    import {SyncContext,SyncRuntimeContext} from "@/sync/sync-runtime-context";
    import {opencodeClient} from "@/lib/opencode/client";
    import "@/index.css";
    import {CSSVariableGenerator} from "@/lib/theme/cssGenerator";
    import {getDefaultTheme} from "@/lib/theme/themes";
    ${shared}
    const input=JSON.parse(document.getElementById("scene").textContent);
    new CSSVariableGenerator().apply(getDefaultTheme(input.theme==="dark"));
    document.documentElement.style.colorScheme=input.theme;
    const childStores=new ChildStoreManager();
    const runtimeKey="reference:gallery",sdk=opencodeClient.getSdkClient();
    const sync={childStores,runtimeKey,directory:"/gallery",sdk,currentDirectory:{get:()=>"/gallery",subscribe:()=>()=>{}},
      messageLoader:new SessionMessageLoader(childStores,{sdk,runtimeKey})};
    fixtures[input.unit]().then(Fixture=>createRoot(document.getElementById("fixture")).render(<SyncRuntimeContext.Provider value={sync}><SyncContext.Provider value={sync}><LogoProviders><TooltipProvider><Fixture/></TooltipProvider></LogoProviders></SyncContext.Provider></SyncRuntimeContext.Provider>));`);
}
