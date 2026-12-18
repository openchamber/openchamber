import { join } from "node:path";

const source = process.env.NSH_LAB_SOURCE;
const run = process.env.NSH_LAB_RUN;
const compiler = new Bun.Transpiler({
  loader: "tsx",
  tsconfig: { compilerOptions: { jsx: "react", jsxFactory: "h" } },
});

function h(type, props, ...children) {
  const input = { ...props, children: children.length > 1 ? children : children[0] };
  return type instanceof Function ? type(input) : { type, props: input };
}

function signal(value) {
  const read = () => value;
  read.set = (next) => { value = next; };
  return read;
}

async function load(file, exported, bindings) {
  const tsx = await Bun.file(join(source, "packages/nsh/src/ui", file)).text();
  const code = compiler.transformSync(tsx);
  const executable = code.replace(/^import [^\n]*\n/gmu, "").replace(/^export \{[\s\S]*?\};?\s*$/mu, "")
    .replace(/^export function /gmu, "function ");
  return new Function(...Object.keys(bindings), `${executable}\nreturn ${exported};`)(...Object.values(bindings));
}

try {
  const view = { h, View: "View", Text: "Text", Icon: "Icon" };
  const SelectTrigger = await load("select-trigger.tsx", "SelectTrigger", { ...view, TopLight: "TopLight", FOCUS_FILL: "" });
  const Select = await load("select.tsx", "Select", {
    ...view, SelectTrigger, signal, platform: { idiom: "desktop" }, Popover: "Popover", BaseSelect: "Select",
    useMenuTooltipScope: () => null, FLOATING_SHADOW: "",
  });
  // The real Select and SelectTrigger run against stand-ins for NSH host primitives.
  const tree = Select({ label: "Workspace", options: [], popover: true });
  const trigger = tree.props.trigger;
  if (trigger.props.role !== "combobox" || trigger.props.accessibilityLabel !== "Workspace") {
    console.error("The empty workspace combobox lost its accessible name", trigger.props);
    await Bun.write(join(run, "failure-id"), "empty-select-accessible-name\n");
    process.exitCode = 1;
  } else {
    console.log("Empty workspace combobox retains its accessible name", {
      role: trigger.props.role, label: trigger.props.accessibilityLabel, disabled: trigger.props.disabled,
    });
    await Bun.write(join(run, "coverage.json"), JSON.stringify({
      schema: 1,
      candidate: process.env.NSH_LAB_CANDIDATE,
      scope: "select-empty-combobox-accessible-name",
      paths: ["packages/nsh/src/ui/select.tsx", "packages/nsh/src/ui/select-trigger.tsx"],
    }));
  }
} catch (error) {
  console.error(error);
  process.exitCode = 2;
}
