import { computed, mount, signal, Text, View } from "nsh";

import { RemoteInstancesPage } from "../../src/ui/remote-instances-page";

const policy = { known: true, remoteMachines: true };
const noop = () => undefined;

function App() {
  const folder = signal("");
  const domain = signal("");
  const saved = signal("nothing saved");
  const projectsFolder = computed(() => ({
    testID: "folder", value: folder(), loadFailed: false, setValue: folder.set, save: () => saved.set(`folder ${folder()}`),
  }));
  const previewDomain = computed(() => ({
    value: domain(), setValue: domain.set, invalid: false, setInvalid: noop, failed: false, saving: false,
    save: async () => { saved.set(`domain ${domain()}`); },
  }));
  return (
    <View class="h-full bg-background text-foreground">
      <Text>{saved()}</Text>
      <RemoteInstancesPage
        testID="page"
        remoteMachines
        thisComputer={{ policy, projectsFolder: projectsFolder(), previewDomain: { testID: "domain", previewDomain: previewDomain() } }}
      />
    </View>
  );
}

mount(App);
