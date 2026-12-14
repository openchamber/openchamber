import { host, platform, signal, Text, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { BrowserEmptyState } from "../../src/ui/browser-empty-state";
import type { BrowserEmptyStateProps, BrowserServer } from "../../src/ui/browser-empty-state";
import { browserEmptyStateColumns, browserEmptyStateLocale, initialHiddenPorts } from "../../src/ui/browser-empty-state.states";
import type { BrowserEmptyStateState } from "../../src/ui/browser-empty-state.states";
import { probe } from "../probe";

function BrowserFrame(props: {
  state: BrowserEmptyStateState;
  hiddenPorts: readonly number[];
  onHide: (port: number) => void;
  onShowHidden: () => void;
  mobile?: boolean;
}) {
  const { state } = props;
  const opened = signal<string | null>(null);
  const announced = signal(state.servers.some(({ candidate }) => candidate.announced));
  const fetchDevServers: BrowserEmptyStateProps["fetchDevServers"] = async () => {
    probe(`${state.id}:fetch`)();
    return state.discovery === "unavailable"
      ? { kind: "unavailable" }
      : { kind: "ready", servers: state.servers.flatMap(({ discovery }) => discovery ? [discovery] : []) };
  };
  const resolveServers: NonNullable<BrowserEmptyStateProps["resolveServers"]> = ({ discovery, isVisible }) => {
    const groups = new Map<string | null, { folderPath: string | null; folderName: string | null; folderIsWorktree: boolean; servers: BrowserServer[] }>();
    let hiddenCount = 0;
    for (const { candidate, folder } of state.servers) {
      if (candidate.announced ? !announced() : discovery.kind !== "ready") continue;
      if (!isVisible(candidate)) {
        hiddenCount++;
        continue;
      }
      const path = folder?.path ?? null;
      const group = groups.get(path) ?? {
        folderPath: path,
        folderName: folder?.label ?? null,
        folderIsWorktree: folder?.worktree === true,
        servers: [],
      };
      group.servers.push(candidate);
      groups.set(path, group);
    }
    return { groups: [...groups.values()], hiddenCount, hasAnnouncements: announced() };
  };
  return (
    <View testID={`${state.id}-frame`} class="relative shrink-0" style={{ width: state.width, height: state.height, direction: state.direction }}>
      {opened() ? (
        <View testID={state.id} class="absolute inset-0 bg-background">
          <Text testID={`${state.id}-opened`}>{opened()}</Text>
        </View>
      ) : (
        <BrowserEmptyState
          testID={state.id}
          directory={state.directory}
          visible={state.visible}
          remoteOnly={state.remoteOnly}
          insideSpace={state.space !== undefined}
          previewUnreachable={state.space !== undefined}
          spaceMark={state.space && `${state.space.name} · Lab machine`}
          spaceStopped={state.space?.stopped}
          mobileSurface={props.mobile || host.params.surface === "mobile"}
          pointerCoarse={host.params.pointer === "coarse" ? true : undefined}
          fetchDevServers={fetchDevServers}
          resolveServers={resolveServers}
          hiddenPorts={props.hiddenPorts}
          clearAnnouncedDevServers={() => {
            announced.set(false);
            probe(`${state.id}:clear`)();
          }}
          hideDevServerPort={(port) => {
            props.onHide(port);
            probe(`${state.id}:hide:${port}`)();
          }}
          showHiddenDevServerPorts={() => {
            props.onShowHidden();
            probe(`${state.id}:show`)();
          }}
          onOpen={(url) => {
            probe(`${state.id}:onOpen`)();
            opened.set(url);
          }}
        />
      )}
    </View>
  );
}

function fixture(mobile: boolean) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  const hidden = signal<readonly number[]>(initialHiddenPorts);
  void showLocale(browserEmptyStateLocale).then(() => ready.set(true));

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? (mobile ? browserEmptyStateColumns.slice(1, 2) : browserEmptyStateColumns).map((column) => (
        <View class="shrink-0 flex-col items-start gap-3">
          {column.map((state) => (
            <BrowserFrame
              state={state}
              mobile={mobile}
              hiddenPorts={hidden()}
              onHide={(port) => hidden.set([...hidden(), port])}
              onShowHidden={() => hidden.set([])}
            />
          ))}
        </View>
      )) : null}
    </View>
  );
}

export function BrowserEmptyStateFixture() {
  return fixture(false);
}

export function BrowserEmptyStateMobileFixture() {
  return fixture(true);
}
