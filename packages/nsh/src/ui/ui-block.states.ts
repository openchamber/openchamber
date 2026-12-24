export type UiBlockState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  host: "none" | "page" | "reply";
  source: string;
};

const lines = (...rows: string[]) => rows.join("\n");

export const uiBlockStates: readonly UiBlockState[] = [
  {
    id: "ui-block-card",
    width: 560,
    direction: "ltr",
    host: "none",
    source: lines(
      "root = Stack([card, note])",
      'card = Card("Release 1.18", [Badge("Ready", "success"), Text("The **desktop** build passed every check.")])',
      'note = Callout("Two flaky tests were retried once.", "warning", "Retries")',
    ),
  },
  {
    id: "ui-block-figures",
    width: 560,
    direction: "ltr",
    host: "none",
    source: lines(
      "root = Stack([stats, values, progress])",
      "stats = Row([a, b])",
      'a = Stat("Sessions", 1284, "+12%", "success")',
      'b = Stat("Failures", 7, "-3", "error")',
      'values = KeyValue([{label: "Branch", value: "main"}, {label: "Commits", value: 42}])',
      'progress = Progress("Migration", 64)',
    ),
  },
  {
    id: "ui-block-steps",
    width: 560,
    direction: "ltr",
    host: "none",
    source: lines(
      "root = Stack([steps])",
      'steps = Steps([{title: "Plan", status: "done"}, {title: "Port", markdown: "One unit at a time", status: "current"}, {title: "Verify", status: "todo"}])',
    ),
  },
  {
    id: "ui-block-bars",
    width: 560,
    direction: "ltr",
    host: "none",
    source: lines("root = Stack([chart])", 'chart = BarChart(["Mon", "Tue", "Wed"], [s])', 's = Series("Runs", [12, 30, 18])'),
  },
  {
    id: "ui-block-line",
    width: 560,
    direction: "ltr",
    host: "none",
    source: lines("root = Stack([chart])", 'chart = LineChart(["W1", "W2", "W3", "W4"], [s])', 's = Series("Latency", [120, 98, 104, 87])'),
  },
  {
    id: "ui-block-reply",
    width: 560,
    direction: "ltr",
    host: "reply",
    source: lines("root = Stack([c])", 'c = Card("#12 Login fails on Safari", [Button("Fix now", "primary", "#12"), Button("Later", "secondary", "#12")])'),
  },
  {
    id: "ui-block-form",
    width: 560,
    direction: "ltr",
    host: "page",
    source: lines("root = Stack([name])", 'name = Input("name", "Project name")'),
  },
  {
    id: "ui-block-invalid",
    width: 560,
    direction: "ltr",
    host: "none",
    source: "root = Stack([missing",
  },
  {
    id: "ui-block-narrow",
    width: 240,
    direction: "ltr",
    host: "none",
    source: lines("root = Stack([card])", 'card = Card("A card title long enough to wrap in a narrow column", [Text("Body text.")])'),
  },
  {
    id: "ui-block-rtl",
    width: 560,
    direction: "rtl",
    host: "none",
    source: lines("root = Stack([card])", 'card = Card("Release", [Badge("Ready", "success"), Text("Body text.")])'),
  },
];
