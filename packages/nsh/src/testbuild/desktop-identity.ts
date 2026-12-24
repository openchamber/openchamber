import { platform } from "nsh";
import { shellInfo } from "nsh/updater";

import { openExternalUrl } from "@/lib/url";
import { useUIStore } from "@/stores/useUIStore";
import { useUpdateStore } from "@/stores/useUpdateStore";

import { desktopBridgeFor, desktopShellIdentity } from "../desktop";
import { installDesktopShell } from "../host/window";
import { browserPreviewAvailable } from "../lib/browser/preview-availability";

export function enterDesktopShell(): void {
  if (platform.os !== "macos") return;
  const bridge = desktopBridgeFor("main");
  const identity = desktopShellIdentity();
  if (!bridge || !identity) return;
  installDesktopShell(bridge, identity);
  if (shellInfo().version == null) useUpdateStore.setState({ checkForUpdates: async () => null });
  if (!browserPreviewAvailable) useUIStore.setState({ openContextPreview: (_directory, url) => void openExternalUrl(url) });
}
