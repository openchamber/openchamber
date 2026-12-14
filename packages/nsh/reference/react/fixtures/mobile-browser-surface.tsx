import { Capacitor } from "@capacitor/core";
import { useLayoutEffect, useState } from "react";
import type { ComponentType } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { forgetSpaceCreationRequest, noteSpaceCreationRequest } from "@/lib/spaces/space-creation-requests";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { defaultBrowserSurfaceState, frameSpaceId, mobileBrowserSurfaceStates } from "../../../src/ui/mobile-browser-surface.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const requestId = "reference-preview";
type Surface = ComponentType<{
  visible: boolean;
  registerBackHandler: (handler: (() => boolean) | null) => void;
}>;

export function MobileBrowserSurfaceFixture() {
  const params = new URLSearchParams(location.search);
  const state = mobileBrowserSurfaceStates.find(({ id }) => id === (params.get("state") ?? defaultBrowserSurfaceState));
  const [Surface, setSurface] = useState<Surface | null>(null);
  const [runtime] = useState(() => {
    const directory = state?.effectiveDirectory ?? "";
    const childStores = new ChildStoreManager();
    const runtimeKey = "reference:mobile-browser-surface";
    return {
      childStores,
      runtimeKey,
      directory,
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => directory, subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => runtime.messageLoader.dispose(), [runtime]);
  useLayoutEffect(() => {
    if (!state) return;
    let active = true;
    const directory = useDirectoryStore.getState().currentDirectory;
    const followed = useContextWindowStore.getState().followedDirectory;
    const session = useSessionUIStore.getState();
    const journey = useSpacesStore.getState().journey;
    useDirectoryStore.setState({ currentDirectory: state.effectiveDirectory ?? "" });
    useContextWindowStore.setState({ followedDirectory: state.effectiveDirectory ?? null });
    useSessionUIStore.setState({
      currentSessionId: null,
      newSessionDraft: {
        ...session.newSessionDraft,
        open: !!state.draftSpace,
        target: "project",
        directoryOverride: state.effectiveDirectory ?? null,
        bootstrapPendingDirectory: null,
        pendingWorktreeRequestId: state.draftSpace ? requestId : null,
      },
    });
    if (state.draftSpace) {
      const ready = state.draftSpace.kind === "ready";
      const entry: SpaceEntry = {
        id: frameSpaceId,
        name: "Example",
        placeId: "local",
        machine: null,
        projectDirectory: state.effectiveDirectory ?? null,
        directory: state.draftSpace.kind === "ready" ? state.draftSpace.directory : null,
        projectFolder: { path: null, found: null },
        state: ready ? "running" : "preparing",
        stoppedIdle: false,
        step: ready ? "ready" : "creating",
        failure: null,
        network: null,
        grants: [],
        access: null,
        needsAccess: [],
        accessFailures: [],
        damage: null,
        setup: null,
      };
      noteSpaceCreationRequest(requestId, frameSpaceId);
      useSpacesStore.setState({ journey: new Map([[entry.id, entry]]) });
    }
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin);
      return url.pathname === "/api/dev-servers"
        ? Promise.resolve(Response.json({ servers: [] }))
        : originalFetch(input, init);
    };
    const native = Capacitor.isNativePlatform;
    const descriptors = Object.getOwnPropertyDescriptors(Capacitor);
    if (state.previewIsolation !== true) {
      Object.assign(Capacitor, {
        isNativePlatform: () => true,
        PluginHeaders: [{ name: "MobileDevTunnel", methods: [{ name: "isolatesFrames", rtype: "promise" }] }],
        nativePromise: () => state.previewIsolation === null ? new Promise(() => undefined) : Promise.resolve({ value: false }),
      });
    }
    void import("@/apps/MobileBrowserSurface").then(async ({ MobileBrowserSurface }) => {
      if (state.previewIsolation !== true) Capacitor.isNativePlatform = () => true;
      if (params.get("locale") === "ar") await useI18nStore.getState().setLocale("ar");
      if (active) setSurface(() => MobileBrowserSurface);
    });
    return () => {
      active = false;
      globalThis.fetch = originalFetch;
      if (state.previewIsolation !== true) {
        Capacitor.isNativePlatform = native;
        for (const key of ["PluginHeaders", "nativePromise"]) {
          const descriptor = descriptors[key];
          if (descriptor) Object.defineProperty(Capacitor, key, descriptor);
          else Reflect.deleteProperty(Capacitor, key);
        }
      }
      useDirectoryStore.setState({ currentDirectory: directory });
      useContextWindowStore.setState({ followedDirectory: followed });
      useSessionUIStore.setState({ currentSessionId: session.currentSessionId, newSessionDraft: session.newSessionDraft });
      forgetSpaceCreationRequest(requestId);
      useSpacesStore.setState({ journey });
    };
  }, [state]);
  if (!state) return null;
  const tag = (root: HTMLElement) => {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const wrapper = frame?.firstElementChild;
    const surface = wrapper?.firstElementChild;
    if (!surface) return;
    if (state.previewIsolation === true && state.draftSpace?.kind !== "preparing") {
      wrapper?.setAttribute("data-testid", state.id);
      surface.setAttribute("data-testid", `${state.id}-pane`);
    } else {
      surface.setAttribute("data-testid", state.id);
      if (state.previewIsolation === false) surface.firstElementChild?.setAttribute("data-testid", `${state.id}-unsafe`);
    }
  };
  return (
    <LogoProviders>
      <TooltipProvider>
        <SyncRuntimeContext.Provider value={runtime}>
          <SyncContext.Provider value={runtime}>
            <div style={{ padding: 16 }}>
              <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ position: "relative", width: state.width, height: state.height }}>
                {Surface ? <div style={{ position: "relative", width: "100%", height: "100%" }}><Surface visible={state.visible} registerBackHandler={() => undefined} /></div> : null}
              </div>
            </div>
            <Tagger apply={tag} />
          </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </TooltipProvider>
    </LogoProviders>
  );
}
