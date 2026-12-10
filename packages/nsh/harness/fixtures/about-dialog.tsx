import { signal, View } from "nsh";
import { AboutDialog } from "../../src/ui/about-dialog/about-dialog";
import { probe } from "../probe";

export function AboutDialogFailureFixture() {
  return <AboutDialogFixture unavailable />;
}

export function AboutDialogFixture(props: { unavailable?: boolean } = {}) {
  const shown = signal(true);
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: 640, height: 480 }}>
      <AboutDialog open={shown()} onOpenChange={shown.set}
        serverVersion={async () => null} desktopVersion={async () => props.unavailable ? null : "2.0.1"}
        openCodeVersion={async () => null}
        diagnostics={{
          prepare: async () => {
            if (props.unavailable) throw new Error("Offline");
            return "Diagnostic report";
          },
          copy: async value => { probe(value)(); return true; },
          notify: ok => probe(`copied:${ok}`)(),
        }}
        onLink={url => probe(url)()}
        strings={{
          chamberVersion: v => `OpenChamber version ${v}`, codeVersion: v => `OpenCode version ${v}`,
          unknown: "unknown", copy: "Copy diagnostics", copied: "Diagnostics copied",
          preparing: "Preparing diagnostics...", description: "Includes OpenChamber state, OpenCode health, directories, and projects.",
          footer: "Made with love for the community", logo: "OpenChamber logo",
        }}
      />
    </View>
  );
}
