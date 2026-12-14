import { mount, signal, Storage, Text, View } from "nsh";

import type { ProjectEntry } from "@/lib/api/types";
import { createProjectIdentityForm } from "../../src/ui/project-identity/identity-form";

function IdentityFormApp() {
  const project = signal<ProjectEntry>({ id: "a", path: "/a", label: "Alpha", iconImage: { mime: "image/png", updatedAt: 1, source: "custom" } });
  const success = async () => ({ ok: true as const });
  const form = createProjectIdentityForm({
    project,
    imageFilterLabel: () => "Images",
    uploadIcon: success,
    removeIcon: async (id) => {
      await Storage.setItem("removedFor", id);
      return { ok: true };
    },
    discoverIcon: success,
    report: () => undefined,
  });
  let pending: ReturnType<typeof form> | undefined;

  return (
    <View>
      <View role="button" testID="switch" onPress={() => {
        form().setName("Alpha edited");
        form().handleRemoveImageIcon();
        pending = form();
        project.set({ id: "b", path: "/b", label: "Beta" });
      }}><Text>Switch project</Text></View>
      <View role="button" testID="save" onPress={() => {
        if (!pending) return;
        const snapshot = pending;
        void snapshot.prepareSaveData({ silent: true }).then((data) => Storage.setItem("save", JSON.stringify({ id: snapshot.projectId, label: data?.label })));
      }}><Text>Save previous project</Text></View>
      <Text>{form().name}</Text>
    </View>
  );
}

mount(IdentityFormApp);
