import { host, signal, Text, untracked, View } from "nsh";
import type { Signal } from "nsh";

import { Input } from "../../src/ui/input/input";
import { MachineCredentialLock, SettingsMachineTarget } from "../../src/ui/settings-machine-target";
import { SettingsView } from "../../src/ui/settings-view";
import type { SettingsViewProps } from "../../src/ui/settings-view";
import { settingsFrameHeight, settingsPages } from "../../src/ui/settings-view.states";
import { probe } from "../probe";

type Slug = NonNullable<SettingsViewProps["settingsSlug"]>;

function DraftPage(props: { slug: Slug; request: Signal<boolean>; onTyped: () => void }) {
  const draft = signal("");
  const asked = untracked(props.request);
  const lock = MachineCredentialLock();
  props.request.set(false);
  probe(`settings-view:mount:${props.slug}`)();
  return (
    <View>
      <Text testID="opened-as">{asked ? "requested section" : "general list"}</Text>
      <Text testID="locked-by">{lock() ?? "unlocked"}</Text>
      <Input testID="draft" value={draft()} onChange={(next) => { draft.set(next); props.onTyped(); }} />
    </View>
  );
}

const isMobile = host.params.mobile === "true";
const typingRefreshes = host.params.typing === "refreshes";
const onMachine = host.params.machine === "true";
const machineTarget = { machine: "aaaaaaaaaaa1", available: true, pending: false, routeDirectory: "/nodes/aaaaaaaaaaa1@settings" };

export function SettingsViewRefreshFixture() {
  const page = signal<Slug>("about");
  const jump = signal<SettingsViewProps["jumpRequest"]>(null);
  const revision = signal(0);
  const request = signal(false);
  const shell = () => {
    revision();
    page();
    jump();
    return {
      isMobile,
      pages: [...settingsPages],
      target: { area: "opencode" as const, machine: null, directory: "/srv/app", node: undefined },
      renderPage: (slug: Slug) => <DraftPage slug={slug} request={request} onTyped={() => { if (typingRefreshes) revision.update((value) => value + 1); }} />,
      renderMachineTarget: ((area, scope, content) => onMachine ? (
        <SettingsMachineTarget
          area={area}
          scope={scope}
          target={{ ...machineTarget }}
          node={{ name: `Studio ${revision()}`, reach: "online", projectsKnown: true }}
          support={{ machine: machineTarget.machine, runtime: "fixture", status: "supported", enterpriseMode: true }}
        >
          {content}
        </SettingsMachineTarget>
      ) : content) satisfies SettingsViewProps["renderMachineTarget"],
    };
  };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View testID="jump" style={{ width: 8, height: 8 }} onPress={() => { request.set(true); jump.set({ page: "voice", itemId: null }); }} />
      <View testID="refresh" style={{ width: 8, height: 8 }} onPress={() => revision.update((value) => value + 1)} />
      <View style={{ width: 820, height: settingsFrameHeight }}>
        <SettingsView
          testID="settings-view"
          isMobile={shell().isMobile}
          settingsSlug={page()}
          setSettingsPage={page.set}
          pages={shell().pages}
          target={shell().target}
          renderPage={shell().renderPage}
          renderMachineTarget={shell().renderMachineTarget}
          jumpRequest={jump()}
          consumeJumpRequest={() => jump.set(null)}
        />
      </View>
    </View>
  );
}
