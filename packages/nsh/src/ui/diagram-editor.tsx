import { cleanup, colorScheme, effect, signal, View, WebView } from "nsh";
import type { WebViewRef } from "nsh";

import { createDiagramSession, DIAGRAM_HOST, DIAGRAM_TITLE } from "./diagram-editor-session";

type DiagramEditorHandle = { getXml: () => string };
type DiagramEditorRef =
  | { current: DiagramEditorHandle | null }
  | ((handle: DiagramEditorHandle | null) => void | (() => void));

type DiagramEditorProps = {
  xml: string;
  readOnly?: boolean;
  className?: string;
  onChange?: (xml: string) => void;
  ref?: DiagramEditorRef | null;
  enterpriseMode?: boolean;
  testID?: string;
};

const ALLOWED_HOSTS = [DIAGRAM_HOST];

export function DiagramEditor(props: DiagramEditorProps) {
  const session = signal<ReturnType<typeof createDiagramSession> | null>(null);
  let web: WebViewRef | undefined;
  let inputXml = props.xml;
  let latestXml = inputXml;
  let templateShown = false;

  const getXml = () => {
    if (inputXml !== props.xml) {
      inputXml = props.xml;
      latestXml = inputXml;
    }
    return latestXml;
  };

  effect(() => {
    const xml = props.xml;
    const dark = colorScheme() === "dark";
    const readOnly = props.readOnly === true;
    getXml();
    if (props.enterpriseMode !== false) {
      session.set(null);
      return;
    }
    const page = createDiagramSession({
      token: crypto.randomUUID(),
      dark,
      readOnly,
      xml,
      latestXml: getXml,
      takeTemplate: () => {
        if (templateShown || props.xml !== xml || props.enterpriseMode !== false) return false;
        templateShown = true;
        return true;
      },
      send: (data) => {
        if (props.xml === xml && props.enterpriseMode === false) web?.postMessage(data);
      },
      onChange: (value) => {
        if (props.xml !== xml || props.enterpriseMode !== false) return;
        latestXml = value;
        props.onChange?.(value);
      },
    });
    session.set(page);
    return page.dispose;
  });

  effect(() => {
    const ref = props.ref;
    if (!ref) return;
    const handle: DiagramEditorHandle = { getXml };
    if ("current" in ref) {
      ref.current = handle;
      return () => { if (ref.current === handle) ref.current = null; };
    }
    return ref(handle) ?? (() => { ref(null); });
  });

  const focusTimer = setTimeout(() => {
    const page = session();
    if (!page) return;
    web?.focus();
    page.focusFrame();
  }, 600);
  cleanup(() => clearTimeout(focusTimer));

  return (
    <View testID={props.testID} class={`h-full w-full ${props.className ?? ""}`}>
      {session() !== null ? (
        <WebView
          ref={(node) => { web = node; }}
          testID={props.testID ? `${props.testID}-canvas` : undefined}
          class="h-full w-full min-h-[400px] min-w-[400px]"
          role="group"
          accessibilityLabel={DIAGRAM_TITLE}
          focusable
          html={session()?.html}
          allowNavigation={ALLOWED_HOSTS}
          onMessage={({ data }) => session()?.receive(data)}
        />
      ) : null}
    </View>
  );
}
