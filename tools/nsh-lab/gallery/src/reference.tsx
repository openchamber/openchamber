import {createRoot} from "react-dom/client";
import {fixtures} from "./fixture-registry";
import {useLayoutEffect} from "react";
import "@/index.css";
import {CSSVariableGenerator} from "@/lib/theme/cssGenerator";
import {getDefaultTheme} from "@/lib/theme/themes";
import {PermissionDock} from "@/components/chat/PermissionDock";
import {FormDock} from "@/components/chat/FormDock";
import {FormDockModeContext} from "@/components/chat/formsInChat";
import {useConnectionRecoveryStore} from "@/components/connection/connectionRecovery";
import {TooltipProvider} from "@/components/ui/tooltip";
import {LogoProviders} from "./fixtures/openchamber-logo";
import {useDirectoryStore} from "@/sync/sync-context";
import {ChildStoreManager} from "@/sync/child-store";
import {SessionMessageLoader} from "@/sync/session-message-loader";
import {SyncContext, SyncRuntimeContext} from "@/sync/sync-runtime-context";
import {opencodeClient} from "@/lib/opencode/client";

const state = JSON.parse(document.getElementById("scene").textContent);
new CSSVariableGenerator().apply(getDefaultTheme(state.theme==="dark"));
document.documentElement.style.colorScheme = state.theme;
const childStores=new ChildStoreManager();
const runtimeKey="reference:gallery";
const sync={childStores,runtimeKey,directory:state.directory,sdk:opencodeClient.getSdkClient(),
  currentDirectory:{get:()=>state.directory,subscribe:()=>()=>{}},
  messageLoader:new SessionMessageLoader(childStores,{sdk:opencodeClient,runtimeKey})};
function Dock(){
  if(state.fixture){
    const Fixture=fixtures[state.fixture];
    return <div data-testid="gallery-root" className="flex flex-col items-start gap-3 bg-background text-foreground p-4">
      {(state.canvas??[state]).map(row=><div key={row.id} data-testid={`cell-${row.id}`} style={{width:row.width}}><Fixture state={row}/></div>)}
    </div>;
  }
  const store = useDirectoryStore(state.directory,{bootstrap:false});
  useLayoutEffect(()=>{
    useConnectionRecoveryStore.setState({actionsUnavailable:!!state.offline});
    store.setState({permission:{[state.sessionId]:state.permissions??[]},form:{[state.sessionId]:state.forms??[]}});
  },[store]);
  const Props = state.permissions ? PermissionDock : FormDock;
  return <div dir={state.direction} data-composer-bound="" style={{width:state.width,position:"absolute",bottom:24,left:"50%",marginLeft:-state.width/2}}>
    <FormDockModeContext.Provider value={state.mode??"dock"}>
      <Props sessionId={state.sessionId} directory={state.directory} hidden={false}/>
    </FormDockModeContext.Provider>
  </div>
}
createRoot(document.getElementById("fixture")).render(<SyncRuntimeContext.Provider value={sync}><SyncContext.Provider value={sync}><LogoProviders><TooltipProvider><Dock/></TooltipProvider></LogoProviders></SyncContext.Provider></SyncRuntimeContext.Provider>);
