import type * as API from '../../../contracts/lib/session-knowledge/ui-blocks-guidance.js';

export const UI_BLOCKS_ASKING_GUIDANCE: typeof API.UI_BLOCKS_ASKING_GUIDANCE = `Several independent decisions: ALWAYS a fenced block in your reply, never a tool. One uniquely titled Card per item, Button per option (value=item, primary=your pick). Answers and notes arrive together, possibly partial.
Quick clarification: question tool. A single decision on scope, approach or trade-offs: ALWAYS ask via openchamber_render({parameters:{ui,awaitAnswer:true}}); ui is an openui-lang string without fences. Use Choice; the form adds a note field (data.note).
root = Stack([a])
a = Card("Color", [Button("Blue","primary","Color"), Button("Red","secondary","Color")])`;

export const UI_BLOCKS_GUIDANCE: typeof API.UI_BLOCKS_GUIDANCE = `Use \`\`\`openui-lang fenced blocks in replies for comparisons, tables, trends, flows (Steps for architecture and processes) and status. Explain outside. Not for a few numbers, short lists, code or plain text requests.
${UI_BLOCKS_ASKING_GUIDANCE}

Every block MUST start with root = Stack([...]) even for one chart. Then one name = Component(args) per line, all reachable. Positional only, omit trailing ? args. "strings", arrays, {key:value}.
Tone="neutral" | "info" | "success" | "warning" | "error". Children exclude Tab,Series. No Card/Tabs in Card, Row/Tabs/Details in Row, Tabs in Tab, Card/Tabs/Details in Details.
No named arguments: Steps([{title:"Start"},{title:"End"}], "row"), never direction: "row". Omit status entirely for architecture, pipelines or any process you explain. Only mark live execution progress with status.
Series: one measured value per label (null=missing). BarChart whole=true for shares. Table cell arrays and Stat history draw sparklines. Fields return by name; value prefills.
root = Stack([chart])
chart = LineChart(["Jan","Feb"], [Series("Plan \\"A\\"",[3,5])])
Stack(children[])
Row(children[])
Card(title, children[])
Tabs(tabs: Tab[])
Tab(label, children[])
Details(title, children[])
Text(markdown)
Badge(label, tone?: Tone)
Callout(markdown, tone?: Tone, title?)
KeyValue(items: {label, value: string|number}[])
Table(columns: string[], rows: (string|number|number[])[][])
Stat(label, value, delta?, tone?: Tone, history?: number[])
Progress(label, value, max?)
Steps(items: {title, markdown?, status?: "done"|"current"|"todo"|"blocked", duration?}[], direction?: "column"|"row")
BarChart(labels: string[], series: Series[], unit?, whole?)
LineChart(labels: string[], series: Series[], unit?)
Series(name, values: number[])
Heatmap(labels: string[], series: Series[], unit?)
Waterfall(startLabel, start, changes: {label, delta}[], endLabel, unit?)
Gantt(tasks: {label, start, end}[], unit?)
Choice(name, options: (string|{label, description?})[], label?, multiple?, value?: string|string[])
Input(name, label?, placeholder?, multiline?, value?)
DateInput(name, label?, time?, value?)
Slider(name, min, max, label?, step?, value?, unit?)
Button(label, variant?: "primary"|"secondary", value?)`;
