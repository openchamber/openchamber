import { host, mount, signal, Text, View } from "nsh";

import { useWebviewFocusGuard } from "../../../../src/ported/components/browser/useWebviewFocusGuard";
import { useHook } from "../../../../src/state/hooks/use-hook";

type Target = NonNullable<Parameters<typeof useWebviewFocusGuard>[0]>;

function Fixture() {
  const report = signal("Waiting");
  const listeners = new Set<() => void>();
  const stage = { current: { visible: true, left: 0, width: 400, viewportWidth: 600 } };
  const names = new Map<Target, string>();
  let focused: Target | null = null;
  const changeFocus = (target: Target | null) => {
    focused = target;
    listeners.forEach((listener) => listener());
  };
  const target = (name: string) => {
    const node = { isAttached: () => true, focus: () => changeFocus(node), blur: () => changeFocus(null) };
    names.set(node, name);
    return node;
  };
  const composer = target("Composer");
  const page = target("Page");
  const other = target("Other");
  composer.focus();
  const adapter = {
    activeTarget: () => focused,
    onFocusChange: (listener: () => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    onWindowBlur: () => () => {},
  };
  const guard = useHook(() => useWebviewFocusGuard(page, stage, adapter));

  const run = async () => {
    const seen: string[] = [];
    const record = () => seen.push(focused ? names.get(focused) ?? "Unknown" : "None");
    switch (host.params.scenario) {
      case "hidden":
        stage.current.visible = false;
        page.focus();
        break;
      case "visible":
        page.focus();
        break;
      case "opening":
        await guard()(async () => { page.focus(); record(); });
        break;
      case "holding":
        stage.current.visible = false;
        await guard()(async (hold) => { hold(); page.focus(); record(); });
        break;
      case "release":
        await guard()(async (hold) => {
          const release = hold();
          page.focus();
          release();
          record();
          page.focus();
          record();
        });
        break;
      case "already-in-page":
        page.focus();
        await guard()(async (hold) => { hold(); });
        break;
      case "left-before-hold":
        page.focus();
        await guard()(async (hold) => {
          composer.focus();
          const release = hold();
          page.focus();
          release();
          record();
        });
        break;
      case "new-field":
        await guard()(async () => { other.focus(); });
        break;
    }
    record();
    report.set(seen.join(", "));
  };

  return <View><Text>{report()}</Text><View testID="run" role="button" onPress={() => void run()}><Text>Run</Text></View></View>;
}

mount(Fixture);
