import "../../src/host/install";

import { mount, signal, View } from "nsh";

import { ToolDetail } from "../../src/chat/tool-row-detail";
import { initializeLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";

void initializeLocale();

const COMMAND = Array.from({ length: 30 }, () => "ls").join(";");

function ShellRowApp() {
  const open = signal(false);
  return (
    <View class="flex-1 bg-background">
      <Button testID="open" label="Open" onPress={() => open.set(true)} />
      <If when={open()}>
        <View testID="row" class="w-full flex-row">
          <ToolDetail detail={{ kind: "command", text: COMMAND }} showFileIcons={false} quiet={false} onOpenSkill={() => {}} />
        </View>
      </If>
    </View>
  );
}

mount(ShellRowApp);
