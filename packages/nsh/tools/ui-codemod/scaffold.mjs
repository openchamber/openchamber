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
    if (/^(?:readonly\s+string\[\]|string\[\]|(?:Readonly)?Array<string>|ReadonlyArray<string>)$/.test(type)) {
      dataTypes.push(`${member.name}${member.optional ? "?" : ""}: readonly string[];`);
      base[member.name] = ["src/lib/example.ts", "42 lines", "UTF-8"];
      variants.push([`${member.name}-empty`, { [member.name]: [] }]);
      variants.push([`${member.name}-one`, { [member.name]: ["src/lib/example.ts"] }]);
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

const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z])([A-Z][a-z])/g, "$1-$2").toLowerCase();

export function stateParts(unit, components) {
  return components.map(({ name, plan }, index) => ({
    component: name,
    plan,
    statesName: index === 0 ? `${camel(unit)}States` : `${camel(unit)}${name}States`,
    typeName: `${name}State`,
    prefix: index === 0 ? unit : `${unit}-${kebab(name)}`,
  }));
}

function statesBlock(part) {
  const { plan, prefix } = part;
  const states = [{ id: `${prefix}-base`, width: 320, direction: "ltr", props: plan.base }];
  for (const [suffix, change] of plan.variants) states.push({ id: `${prefix}-${suffix}`, width: 320, direction: "ltr", props: { ...plan.base, ...change } });
  states.push({ id: `${prefix}-narrow`, width: 160, direction: "ltr", props: plan.base });
  states.push({ id: `${prefix}-rtl`, width: 320, direction: "rtl", props: plan.base });
  const lines = states.map((state) => `  { id: ${JSON.stringify(state.id)}, width: ${state.width}, direction: ${JSON.stringify(state.direction)}, props: ${JSON.stringify(state.props)} },`);
  return `export type ${part.typeName} = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {${plan.dataTypes.length > 0 ? `\n    ${plan.dataTypes.join("\n    ")}\n  ` : ""}};
};

export const ${part.statesName}: readonly ${part.typeName}[] = [
${lines.join("\n")}
];
`;
}

export function statesFile(parts) {
  return parts.map(statesBlock).join("\n");
}

export function harnessFixture(unit, parts, fragmentRoot = false) {
  const needsText = parts.some((part) => (part.plan.nodeProps ?? []).length > 0);
  const needsProbe = parts.some((part) => part.plan.handlers.length > 0);
  const blocks = parts.map((part) => {
    const handlers = part.plan.handlers.map((handler) => ` ${handler}={probe(\`\${id}:${handler}\`)}`).join("") + (part.plan.nodeProps ?? []).map((name) => ` ${name}={<Text>{props.${name}}</Text>}`).join("");
    return `      {${part.statesName}.map(({ id, width, direction, props }) => (
        <View testID={\`\${id}-frame\`} style={{ width, direction }}>
          ${fragmentRoot === "row" ? `<View testID={id} class="flex-row items-center">
            <${part.component} {...props}${handlers} />
          </View>` : `<${part.component} testID={id} {...props}${handlers} />`}
        </View>
      ))}`;
  });
  const main = parts[0].component;
  return `import { ${needsText ? "Text, View" : "View"} } from "nsh";

import { ${parts.map((part) => part.component).join(", ")} } from "../../src/ui/${unit}";
import { ${parts.map((part) => part.statesName).join(", ")} } from "../../src/ui/${unit}.states";
${needsProbe ? `import { probe } from "../probe";\n` : ""}
export function ${main}Fixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
${blocks.join("\n")}
    </View>
  );
}
`;
}

export function referenceFixture(unit, parts, modulePath, fragmentRoot = false) {
  const blocks = parts.map((part) => {
    const handlers = part.plan.handlers.map((handler) => ` ${handler}={() => undefined}`).join("") + (part.plan.nodeProps ?? []).map((name) => ` ${name}={<div>{props.${name}}</div>}`).join("");
    return `        {${part.statesName}.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={\`\${id}-frame\`} style={{ width }}>
            ${fragmentRoot ? `<div data-testid={id}${fragmentRoot === "row" ? ' style={{ display: "flex", alignItems: "center", gap: 0 }}' : ""}>
              <${part.component} {...props}${handlers} />
            </div>` : `<Tag id={id}>
              <${part.component} {...props}${handlers} />
            </Tag>`}
          </div>
        ))}`;
  });
  return `import { ${parts.map((part) => part.component).join(", ")} } from "@/${modulePath}";
import { I18nProvider } from "@/lib/i18n";

import { ${parts.map((part) => part.statesName).join(", ")} } from "../../../src/ui/${unit}.states";${fragmentRoot ? "" : '\nimport { Tag } from "./tag";'}

export function ${parts[0].component}Fixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
${blocks.join("\n")}
      </div>
    </I18nProvider>
  );
}
`;
}

export function behaviorTest(unit, parts) {
  const lists = parts.map((part) => part.statesName);
  return `import { describe, expect, test } from "nsh/test";

import { ${lists.join(", ")} } from "../../src/ui/${unit}.states";
import reactDark from "../../units/${unit}/react.dark.layout.json";
import reactLight from "../../units/${unit}/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [${lists.map((list) => `...${list}`).join(", ")}];

describe("${parts[0].component}", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(\`every state is drawn where React draws one, with React's height and fill, \${scheme}\`, async () => {
      const app = await openUnit("${unit}", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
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
