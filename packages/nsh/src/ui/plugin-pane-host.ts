import type { PluginPaneConnection, PluginPaneFrame, PluginPaneProps } from "./plugin-pane";
import { ownHostOnly } from "./webview-hosts";

export type PluginPaneHost = (props: PluginPaneProps) => PluginPaneConnection;

let paneHost: PluginPaneHost | null = null;

export const setPluginPaneHost = (next: PluginPaneHost | null): void => {
  paneHost = next;
};

export const pluginPaneHost = (): PluginPaneHost | null => paneHost;

export const pluginPaneWebViewProps = (frame: Pick<PluginPaneFrame, "src" | "srcDoc">) => ({
  src: frame.srcDoc === undefined ? frame.src : undefined,
  html: frame.srcDoc,
  allowNavigation: frame.srcDoc === undefined ? ownHostOnly(frame.src) : [],
  incognito: true,
  javaScriptEnabled: true,
});
