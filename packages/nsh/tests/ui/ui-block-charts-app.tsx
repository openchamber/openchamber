import { mount, signal, Text, View } from "nsh";

import "../../src/host/install";
import { UiBlock } from "../../src/ui/ui-block";

const blocks = {
  heatmap: ["root = Stack([chart])", 'chart = Heatmap(["Mon", "Tue", "Wed"], [a, b], "ms")', 'a = Series("API", [12, 48, null])', 'b = Series("Web", [30, 9, 21])'],
  waterfall: ["root = Stack([chart])", 'chart = Waterfall("Start", 100, [{label: "New", delta: 40.1}, {label: "Lost", delta: -25}], "End", "$")'],
  gantt: ["root = Stack([chart])", 'chart = Gantt([{label: "Plan", start: 0, end: 3}, {label: "Build", start: 2, end: 8}], "days")'],
  donut: ["root = Stack([chart])", 'chart = BarChart(["Cache", "Input", "Output"], [s], "k", true)', 's = Series("Share", [600, 300, 100])'],
  grouped: ["root = Stack([chart])", 'chart = BarChart(["Q1", "Q2"], [a, b])', 'a = Series("Plan", [12, -4])', 'b = Series("Fact", [10, 6])'],
  carded: ["root = Stack([card])", 'card = Card("Trend", [table])', 'table = Table(["Worker", "Load", "Week"], [["Mail", 33, [3, null, 2.5]], ["Login", 9, [null]]])'],
  history: ["root = Stack([stat, table, steps])", 'stat = Stat("Latency", 87, "-12%", "success", [120, 98, null, 104, 87])', 'table = Table(["Service", "Last **week**"], [["API", [1, 4, 2, 8]], ["# Web", [3, null, 2, 2]]])', 'steps = Steps([{title: "Build", status: "done", duration: "2 min"}, {title: "Ship", status: "current"}])'],
};

const streamed = signal(false);
const streaming = () => ["root = Stack([steps])", `steps = Steps([{title: "Read"}, {title: "${streamed() ? "Written" : "Wri"}"}], "row")`].join("\n");

mount(() => (
  <View class="w-[560px]">
    <View testID="stream" onPress={() => streamed.set(true)}><Text>Stream</Text></View>
    <UiBlock testID="streaming" source={streaming()} complete={streamed()} />
    {Object.entries(blocks).map(([id, lines]) => <UiBlock testID={id} source={lines.join("\n")} complete />)}
  </View>
));
