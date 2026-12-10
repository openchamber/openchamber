import { readFileSync, writeFileSync } from "node:fs";

const PRIMITIVE = /^(string|number|boolean)(\s*\|\s*(null|undefined))*$/;
const LITERALS = /^('[^']*'|"[^"]*")(\s*\|\s*('[^']*'|"[^"]*"|null|undefined))*$/;
const HANDLER = /=>|^\(\s*\)|Function\b/;
const NODE = /\b(ReactNode|ReactElement|JSX\.Element)\b/;

function sampleString(name) {
  if (/path|file|directory|dir$/i.test(name)) return "/workspace/openchamber/src/lib/example-module.ts";
  if (/url|href|link/i.test(name)) return "https://example.com/openchamber";
  if (/id$/i.test(name)) return "example-1";
  if (/title|label|name|heading/i.test(name)) return "Example title";
  return "Example text for the preview";
}

function sampleNumber(name) {
  if (/percent|progress|ratio/i.test(name)) return 42;
  if (/count|total|number|size/i.test(name)) return 3;
  return 7;
}

export function planStates(members, issues, aliases = new Map()) {
  const base = {};
  const variants = [];
  const handlers = [];
  const dataTypes = [];
  const nodeProps = [];
  for (const member of members) {
    if (member.name === "className" || member.name === "testID") continue;
    const type = member.type.replace(/\s+/g, " ").trim().split("|").map((part) => aliases.get(part.trim()) ?? part.trim()).join(" | ");
    if (HANDLER.test(type)) {
      handlers.push(member.name);
      continue;
    }
    if (NODE.test(type)) {
      if (member.optional) continue;
      if (member.name !== "children") {
        issues.push({ level: "error", what: `required prop ${member.name}: ${type} needs content the states file cannot invent` });
        continue;
      }
      dataTypes.push("children: string;");
      nodeProps.push("children");
      base.children = "Example content";
      variants.push(["children-long", { children: "Example content that runs long enough to wrap or truncate in a narrow frame" }]);
      continue;
    }
    const nullable = /\b(null|undefined)\b/.test(type);
    if (PRIMITIVE.test(type)) {
      const primitive = type.split("|")[0].trim();
      dataTypes.push(`${member.name}${member.optional ? "?" : ""}: ${type};`);
      if (primitive === "boolean") {
        base[member.name] = false;
        variants.push([`${member.name}`, { [member.name]: true }]);
      } else if (primitive === "number") {
        base[member.name] = sampleNumber(member.name);
        variants.push([`${member.name}-zero`, { [member.name]: 0 }]);
      } else {
        base[member.name] = sampleString(member.name);
        variants.push([`${member.name}-long`, { [member.name]: `${sampleString(member.name)} that runs long enough to wrap or truncate in a narrow frame` }]);
      }
      if (nullable) variants.push([`${member.name}-null`, { [member.name]: null }]);
      continue;
    }
    if (LITERALS.test(type)) {
      const values = type.split("|").map((part) => part.trim()).filter((part) => part !== "null" && part !== "undefined").map((part) => part.slice(1, -1));
      dataTypes.push(`${member.name}${member.optional ? "?" : ""}: ${type};`);
      base[member.name] = values[0];
      for (const value of values.slice(1)) variants.push([`${member.name}-${value.replace(/[^\w-]+/g, "-")}`, { [member.name]: value }]);
      if (nullable) variants.push([`${member.name}-null`, { [member.name]: null }]);
      continue;
    }
    if (!member.optional && /\bnull\b/.test(type)) {
      dataTypes.push(`${member.name}: null;`);
      base[member.name] = null;
      issues.push({ level: "error", what: `required prop ${member.name}: ${type} has only its null state; add states with a ${type.split("|")[0].trim()} by hand` });
    } else if (!member.optional) issues.push({ level: "error", what: `required prop ${member.name}: ${type} needs a value the states file cannot invent` });
    else issues.push({ level: "note", what: `optional prop ${member.name}: ${type} is left out of the states` });
  }
  return { base, variants: variants.slice(0, 8), handlers, dataTypes, nodeProps };
}

export const camel = (unit) => unit.replace(/-(\w)/g, (_, ch) => ch.toUpperCase());

export function statesFile(unit, component, plan) {
  const name = `${camel(unit)}States`;
  const type = `${component}State`;
  const states = [{ id: `${unit}-base`, width: 320, direction: "ltr", props: plan.base }];
  for (const [suffix, change] of plan.variants) states.push({ id: `${unit}-${suffix}`, width: 320, direction: "ltr", props: { ...plan.base, ...change } });
  states.push({ id: `${unit}-narrow`, width: 160, direction: "ltr", props: plan.base });
  states.push({ id: `${unit}-rtl`, width: 320, direction: "rtl", props: plan.base });
  const lines = states.map((state) => `  { id: ${JSON.stringify(state.id)}, width: ${state.width}, direction: ${JSON.stringify(state.direction)}, props: ${JSON.stringify(state.props)} },`);
  return `export type ${type} = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {${plan.dataTypes.length > 0 ? `\n    ${plan.dataTypes.join("\n    ")}\n  ` : ""}};
};

export const ${name}: readonly ${type}[] = [
${lines.join("\n")}
];
`;
}

export function harnessFixture(unit, component, plan) {
  const name = `${camel(unit)}States`;
  const handlers = plan.handlers.map((handler) => ` ${handler}={probe(\`\${id}:${handler}\`)}`).join("") + (plan.nodeProps ?? []).map((name) => ` ${name}={<Text>{props.${name}}</Text>}`).join("");
  return `import { ${(plan.nodeProps ?? []).length > 0 ? "Text, View" : "View"} } from "nsh";

import { ${component} } from "../../src/ui/${unit}";
import { ${name} } from "../../src/ui/${unit}.states";
${plan.handlers.length > 0 ? `import { probe } from "../probe";\n` : ""}
export function ${component}Fixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {${name}.map(({ id, width, direction, props }) => (
        <View testID={\`\${id}-frame\`} style={{ width, direction }}>
          <${component} testID={id} {...props}${handlers} />
        </View>
      ))}
    </View>
  );
}
`;
}

export function referenceFixture(unit, component, modulePath, plan) {
  const name = `${camel(unit)}States`;
  const handlers = plan.handlers.map((handler) => ` ${handler}={() => undefined}`).join("");
  return `import { ${component} } from "@/${modulePath}";
import { I18nProvider } from "@/lib/i18n";

import { ${name} } from "../../../src/ui/${unit}.states";
import { Tag } from "./tag";

export function ${component}Fixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {${name}.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={\`\${id}-frame\`} style={{ width }}>
            <Tag id={id}>
              <${component} {...props}${handlers} />
            </Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
`;
}

export function behaviorTest(unit, component, plan) {
  const name = `${camel(unit)}States`;
  return `import { describe, expect, test } from "nsh/test";

import { ${name} } from "../../src/ui/${unit}.states";
import reactDark from "../../units/${unit}/react.dark.layout.json";
import reactLight from "../../units/${unit}/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("${component}", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(\`every state is drawn where React draws one, with React's height and fill, \${scheme}\`, async () => {
      const app = await openUnit("${unit}", { colorScheme: scheme });
      for (const { id } of ${name}) {
        const expected = react.nodes.find((node) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(\`id:\${id}\`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expect({ id, height: app.layout(\`id:\${id}\`)?.height, fill: app.viewStyle(\`id:\${id}\`)?.backgroundColor ?? null }).toEqual({
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("${unit}");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});
`;
}

export function snapshotTest(unit) {
  return `import { expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import reactDark from "../../units/${unit}/react.dark.layout.json";
import reactLight from "../../units/${unit}/react.light.layout.json";
import { headless, openUnit } from "../../tests/helpers/open-unit";

for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(\`${unit} fixture, \${scheme}\`, async () => {
    const app = await openUnit("${unit}", { platform: "linux", colorScheme: scheme }, { reportPlatform: "true" });
    const fixture = app.layout("id:fixture");
    expect(fixture).not.toBeNull();
    if (!fixture || headless(app)) return;
    await app.waitUntil(() => app.storage()[PROBE_KEY]?.startsWith("platform:") === true);
    const os = app.storage()[PROBE_KEY].slice("platform:".length);
    await app.setViewport(Math.ceil(Math.max(fixture.width, react.root.width)), Math.ceil(Math.max(fixture.height, react.root.height)));
    await app.screenshot(\`units/${unit}/\${os}.\${scheme}.png\`);
  });
}
`;
}

function insertSorted(file, importLine, entry, anchor) {
  const text = readFileSync(file, "utf8");
  if (text.includes(entry)) return;
  const lines = text.split("\n");
  const lastImport = lines.reduce((last, line, index) => (line.startsWith("import ") ? index : last), -1);
  lines.splice(lastImport + 1, 0, importLine);
  const mapStart = lines.findIndex((line) => line.includes(anchor));
  let at = mapStart + 1;
  while (at < lines.length && /^\s+\["/.test(lines[at]) && lines[at].trim() < entry.trim()) at += 1;
  lines.splice(at, 0, entry);
  writeFileSync(file, lines.join("\n"));
}

export function register(packageDir, unit, component) {
  insertSorted(`${packageDir}/harness/Harness.tsx`, `import { ${component}Fixture } from "./fixtures/${unit}";`, `  ["${unit}", ${component}Fixture],`, "new Map");
  insertSorted(`${packageDir}/reference/react/fixtures/index.ts`, `import { ${component}Fixture } from "./${unit}";`, `  ["${unit}", ${component}Fixture],`, "new Map");
}
