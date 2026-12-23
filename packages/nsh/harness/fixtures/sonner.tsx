import { host, View } from "nsh";

import { Toaster } from "../../src/ui/sonner";
import { TOAST_DURATION_MS, TOAST_FIXTURE, toastStates } from "../../src/ui/sonner.states";
import { toast } from "../../src/ui/toast";
import { probe } from "../probe";

export function SonnerFixture() {
  if (host.params.replaceToast === true) {
    toast.loading("Saving first image", { id: "save" });
    return (
      <View testID="fixture" class="flex-1">
        <View role="button" testID="replace-toast" class="size-10" onPress={() => {
          toast.success("Saved second image", {
            id: "save",
            duration: Infinity,
            action: { label: "Reveal", onClick: probe("reveal-replacement") },
          });
        }} />
        <Toaster />
      </View>
    );
  }
  const duration = Number(host.params.duration);
  if (host.params.longTitle) {
    const title = String(host.params.longTitle);
    toast.info(title, { id: "long", toasterId: "bottom-right", duration: TOAST_DURATION_MS });
    toast.info(title, { id: "long-action", toasterId: "bottom-left", duration: TOAST_DURATION_MS, action: { label: "Reveal", onClick: probe("reveal-long") } });
  }
  for (const state of toastStates) {
    const options = {
      id: host.params.sharedId === true ? "same-id" : state.id,
      toasterId: state.position,
      description: state.description,
      duration: duration === host.params.duration ? duration : TOAST_DURATION_MS,
      action: state.action ? { label: state.action, onClick: probe(`action:${state.id}`) } : undefined,
      cancel: state.cancel ? { label: state.cancel, onClick: probe(`cancel:${state.id}`) } : undefined,
      onDismiss: probe(`dismissed:${state.id}`),
    };
    if (state.kind === "default") toast(state.title, options);
    else toast[state.kind](state.title, options);
  }
  return (
    <View testID="fixture" class="self-start bg-background" style={TOAST_FIXTURE}>
      {[...new Set(toastStates.map((state) => state.position))].map((position) => (
        <Toaster
          id={position}
          position={position}
          rtl={host.params.rtl === true}
          testIDs={host.params.sharedId === true ? { "same-id": toastStates.find((state) => state.position === position)!.id } : undefined}
        />
      ))}
    </View>
  );
}
