import { cleanup, platform, WebView } from "nsh";
import type { WebViewRef } from "nsh";

import { guestFrameInjection } from "../host/guest-frame-shim";
import type { PluginPaneBridge } from "./plugin-pane";
import { pluginPaneWebViewProps } from "./plugin-pane-host";

export type GuestFrameSource = { kind: "url"; url: string } | { kind: "document"; html: string };

export function GuestFrameView(props: {
  source: GuestFrameSource;
  name: string;
  bridge: PluginPaneBridge | undefined;
  class: string;
  testID?: string;
  onError?: () => void;
}) {
  const source = props.source;
  const url = source.kind === "url" ? new URL(source.url).href : undefined;
  const webViewProps = pluginPaneWebViewProps({ src: url ?? "", srcDoc: source.kind === "document" ? source.html : undefined });
  const channelKey = `${crypto.randomUUID()}:`;
  let view: WebViewRef | undefined;
  let ownsNavigation = url === undefined;
  const send = (data: string) => {
    if (ownsNavigation) view?.postMessage(data);
  };
  cleanup(() => {
    view = undefined;
    props.bridge?.attach?.(null);
  });

  return (
    <WebView
      testID={props.testID}
      ref={(node) => {
        view = node;
        props.bridge?.attach?.(node ? send : null);
      }}
      accessibilityLabel={props.name}
      src={webViewProps.src}
      html={webViewProps.html}
      allowNavigation={webViewProps.allowNavigation}
      incognito={webViewProps.incognito}
      javaScriptEnabled={webViewProps.javaScriptEnabled}
      injectedJavaScriptBeforeContentLoaded={props.bridge?.injectedJavaScriptBeforeContentLoaded ?? guestFrameInjection(channelKey, url, platform.os === "web")}
      scrollable={false}
      class={props.class}
      onLoadStart={({ url: next }) => {
        ownsNavigation = !url || next === url;
      }}
      onLoad={({ url: loaded }) => {
        ownsNavigation = !url || loaded === url;
        if (ownsNavigation) props.bridge?.onLoad?.();
        else {
          props.bridge?.onLeft?.();
          props.onError?.();
        }
      }}
      onError={() => props.onError?.()}
      onMessage={({ data }) => {
        if (props.bridge?.injectedJavaScriptBeforeContentLoaded !== undefined) props.bridge.onMessage?.(data);
        else if (data.startsWith(channelKey)) props.bridge?.onMessage?.(data.slice(channelKey.length));
      }}
    />
  );
}
