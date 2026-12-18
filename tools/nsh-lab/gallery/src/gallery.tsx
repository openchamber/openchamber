import "./src/host/install";
import {fixtures,components} from "./fixture-registry";
import { host, mount, setColorScheme, setTheme, signal, View } from "nsh";
import { resolveThemeTokens } from "./src/state/theme-tokens";
import { getDefaultTheme } from "@/lib/theme/themes";
import { FormDock } from "./src/ui/form-dock";
import { PermissionDock } from "./src/ui/permission-dock";
import { formatShortcutOnPlatform } from "@/lib/shortcuts/combo";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { describeSavePatterns } from "@/components/chat/permissionSummary";

const state = JSON.parse(String(host.params.scene));
setColorScheme(state.theme);
setTheme({cssVars:{theme:resolveThemeTokens(getDefaultTheme(state.theme==="dark"))}});
function Dock() {
  if(state.fixture){
    const Fixture=fixtures[state.fixture], Component=components[state.fixture];
    return <View class="flex-1 bg-background text-foreground p-4 gap-3 items-start" testID="gallery-root">
      {(state.canvas??[state]).map(row=><View testID={`cell-${row.id}`} style={{width:row.width}}>
        <Fixture Component={Component} state={row}/>
      </View>)}
    </View>;
  }
  const hint=(id:string)=>formatShortcutOnPlatform(getEffectiveShortcutCombo(id), "", "other");
  const permissions = signal(state.permissions);
  const forms = signal(state.forms);
  const info = {sessionId:state.sessionId, directory:state.directory, hidden:false, offline:!!state.offline};
  return (
    <View class="flex-1 items-center justify-end bg-background text-foreground">
      <View class="relative mb-6" style={{width:state.width, direction:state.direction}}>
        {state.permissions ?
          <PermissionDock {...info} permissions={permissions()} testID={state.id}
            shortcutHints={p=>({
              permission_allow_once:hint("permission_allow_once"),
              permission_allow_always:describeSavePatterns(p.action,p.save).length?"":hint("permission_allow_always"),
              permission_deny:hint("permission_deny"),
            })}
            respond={async (p, reply) => {
              console.log("gallery-response",JSON.stringify({id:p.id,reply}));
              permissions.update(items=>items.filter(item=>item.id!==p.id));
            }} />
          : <FormDock {...info} forms={forms()} testID={state.id} mode={state.mode}
            replyToForm={async (_,id,answer) => {
              console.log("gallery-response",JSON.stringify({id,answer}));
              forms.update(items=>items.filter(item=>item.id!==id));
            }}
            cancelForm={async (_,id)=>forms.update(items=>items.filter(item=>item.id!==id))}/>}
      </View>
    </View>
  );
}
mount(Dock);
