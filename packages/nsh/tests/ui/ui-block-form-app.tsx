import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { UiBlock } from "../../src/ui/ui-block";

const tabs = `root = Stack([tabs])
tabs = Tabs([one, two])
one = Tab("Names", [Input("project", "Project")])
two = Tab("Places", [Input("folder", "Folder")])`;

const cards = `root = Stack([a, b])
a = Card("First", [Text("One"), Button("Keep", "primary", "First"), Button("Drop", "secondary", "First")])
b = Card("Second", [Text("Two"), Button("Keep", "primary", "Second")])`;

const chart = `root = Stack([share, name, size, step])
share = BarChart(["Cache", "Input", "Output"], [a], "%", true)
a = Series("Share", [60, 30, 10])
name = Input("name", "Name")
size = Slider("size", 0, 10, "Size")
step = Slider("step", 0, 10, "Step", 3)`;

mount(() => {
  const sent = signal("");
  const page = signal("");
  return (
    <View class="flex-1 bg-background">
      <UiBlock testID="page" source={tabs} complete host={{ kind: "page", answered: null, submit: ({ data }) => { page.set(JSON.stringify(data)); return Promise.resolve(); } }} />
      <UiBlock testID="cards" source={cards} complete host={{ kind: "reply", answered: null, submit: (answer) => { sent.set(JSON.stringify(answer.picks)); return Promise.resolve(); } }} />
      <UiBlock testID="chart" source={chart} complete host={{ kind: "reply", answered: null, submit: () => Promise.resolve() }} />
      <Text>{`page ${page()}`}</Text>
      <Text>{`sent ${sent()}`}</Text>
    </View>
  );
});
