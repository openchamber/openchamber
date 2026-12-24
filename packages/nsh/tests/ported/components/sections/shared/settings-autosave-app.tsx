import { Storage, Text, View, host, mount, signal } from "nsh";
import { Input } from "nsh/base";

import { switchRuntimeEndpoint } from "@/lib/runtime-switch";

import {
  AUTOSAVE_SAVED,
  AUTOSAVE_UNCHANGED,
  autosaveFailed,
  useAutosave,
  type AutosaveResult,
} from "../../../../../src/ported/components/sections/shared/SettingsAutosave";
import { useHook } from "../../../../../src/state/hooks/use-hook";
import { Toaster } from "../../../../../src/ui/sonner";

import { AUTOSAVE_KEY } from "./settings-autosave-keys";

const log: string[] = [];
const record = (entry: string) => {
  log.push(entry);
  void Storage.setItem(AUTOSAVE_KEY, JSON.stringify(log));
};

const mode = String(host.params.mode ?? "saved");
const pending: ((result: AutosaveResult) => void)[] = [];
let calls = 0;

const save = (): Promise<AutosaveResult> => {
  calls += 1;
  record(`call:${calls}`);
  if (mode === "unchanged") return Promise.resolve(AUTOSAVE_UNCHANGED);
  if (mode === "failed") return Promise.resolve(autosaveFailed("Command is required"));
  if (mode === "throw") return Promise.reject(new Error("disk is full"));
  if (mode === "pending") return new Promise((resolve) => pending.push(resolve));
  return Promise.resolve(AUTOSAVE_SAVED);
};

function Button(props: { id: string; onPress: () => void }) {
  return (
    <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress} class="h-6">
      <Text>{props.id}</Text>
    </View>
  );
}

function Page() {
  const autosave = useHook(() => useAutosave(save));
  return (
    <View class="gap-2">
      <Input testID="text" accessibilityLabel="text" value="" onBlur={() => autosave().onBlurCapture()} />
      <Button id="request" onPress={() => autosave().requestSave()} />
    </View>
  );
}

const item = signal("first");
const draft = signal("");
const prepareItemSave = () => {
  const target = `${item()}=${draft()}`;
  return (): Promise<AutosaveResult> => {
    record(`write:${target}`);
    return Promise.resolve(AUTOSAVE_SAVED);
  };
};

function ItemPage() {
  const autosave = useHook(() => useAutosave(prepareItemSave(), item()));
  return (
    <View class="gap-2">
      <Button id="edit" onPress={() => draft.set("typed")} />
      <Button id="save-and-leave" onPress={() => {
        autosave().requestSave();
        item.set("second");
        draft.set("");
      }} />
      <Button id="set-and-save" onPress={() => {
        draft.set("on");
        autosave().requestSave();
      }} />
    </View>
  );
}

const mounted = signal(true);

mount(() => (
  <View class="gap-2">
    {mounted() ? <Page /> : null}
    {mode === "item" ? <ItemPage /> : null}
    <Button id="resolve-ok" onPress={() => pending.shift()?.(AUTOSAVE_SAVED)} />
    <Button id="resolve-outdated" onPress={() => pending.shift()?.(autosaveFailed("stale"))} />
    <Button id="resolve-refused" onPress={() => pending.shift()?.(autosaveFailed("second write refused"))} />
    <Button id="switch-machine" onPress={() => switchRuntimeEndpoint({ apiBaseUrl: "http://localhost:9/", runtimeKey: "other-machine" })} />
    <Button id="unmount" onPress={() => mounted.set(false)} />
    <Toaster />
  </View>
));
