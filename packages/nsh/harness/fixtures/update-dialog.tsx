import { host, signal, View } from "nsh";

import { dict } from "../../../ui/src/lib/i18n/messages/en";
import { updateInfo } from "../../src/ui/update-dialog/states";
import { UpdateDialog } from "../../src/ui/update-dialog";
import { probe } from "../probe";

const messages = new Map(Object.entries(dict));

const structured = `## [1.9.0] - 2026-12-08

**The December release**

### New
- One
- Two
- Three
- Four

### Fixes
- Five`;

function translate(key: string, values?: Record<string, string | number>) {
  const message = messages.get(key) ?? key;
  return message.replace(/\{(\w+)\}/g, (token, name: string) => String(values?.[name] ?? token));
}

export function UpdateDialogFixture() {
  const scenario = host.params.scenario;
  const open = signal(true);
  const runtimeType = scenario === "mobile" ? "mobile"
    : scenario === "reconnecting" || scenario === "permissions" || scenario === "blocked" ? "web" : "desktop";
  return (
    <View testID="fixture" class="flex-1 w-full bg-background">
      <UpdateDialog
        t={translate}
        open={open()}
        onOpenChange={(next) => {
          probe(`open:${next}`)();
          open.set(next);
        }}
        runtimeType={runtimeType}
        info={scenario === "notes" ? { ...updateInfo, body: structured }
          : scenario === "canary" ? { ...updateInfo, currentVersion: "1.9.0-canary.20261208.1", version: "1.9.0-canary.20261208.2" }
          : scenario === "blocked" ? { ...updateInfo, installBlocked: "opencode-version", requiredOpenCodeVersion: "2.1.0", openCodeVersion: "2.0.0" }
          : scenario === "mobile" ? { ...updateInfo, downloadUrl: "https://openchamber.dev/download" }
            : updateInfo}
        downloaded={scenario === "queued" || scenario === "rejected" || scenario === "waiting"}
        downloading={scenario === "downloading"}
        progress={scenario === "downloading" ? { downloaded: 30, total: 100 } : null}
        idlePhase={scenario === "waiting" ? "counting" : "idle"}
        idleRemainingMs={1000}
        webState={scenario === "reconnecting" ? "reconnecting" : scenario === "permissions" ? "error" : "idle"}
        unwritableDirectory={scenario === "permissions" ? "/usr/local/lib" : undefined}
        onDownload={probe("download")}
        onRestart={probe("restart")}
        onInstallWhenIdle={async () => {
          probe("queue")();
          return scenario === "queued";
        }}
        onCancelIdleInstall={probe("cancel-idle")}
        onWebUpdate={probe("update-now")}
        onOpenExternal={(url) => probe(`open:${url}`)()}
        onCopyCommand={async (command) => {
          probe(`copy:${command}`)();
          return true;
        }}
      />
    </View>
  );
}
