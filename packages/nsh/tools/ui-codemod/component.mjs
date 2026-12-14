import path from "node:path";
import { convertExpression, indentOf, readExportedConstants, resolveModule, rewrite } from "./jsx.mjs";
import { source, start, SyntaxKind, walk } from "./parse.mjs";
import { addLayoutRefs, analyzeRefs, rewriteRefUses } from "./refs.mjs";

const NODE_TYPES = /\b(ReactNode|ReactElement|JSX\.Element|React\.ReactNode|React\.ReactElement)\b/;
const HOOK_CALL = /^(React\.)?use[A-Z]\w*$/;

const DOM_GLOBALS = new Set(["document", "window", "navigator", "getComputedStyle", "ResizeObserver", "IntersectionObserver", "MutationObserver", "HTMLElement", "HTMLDivElement", "HTMLInputElement", "HTMLTextAreaElement", "HTMLButtonElement", "Element", "Node", "localStorage", "sessionStorage", "matchMedia"]);
const SEAM_GLOBALS = new Set(["navigator", "localStorage", "sessionStorage", "matchMedia"]);
const WINDOW_DOM_MEMBERS = new Set(["document", "getComputedStyle", "getSelection", "ResizeObserver", "MutationObserver", "IntersectionObserver", "HTMLElement", "Element", "Node", "frames", "parent", "top", "opener", "postMessage"]);
const DOCUMENT_SEAM_MEMBERS = new Set(["addEventListener", "removeEventListener", "visibilityState", "hidden", "hasFocus"]);
const PATTERN_ONLY = new Set(["TooltipTrigger", "TooltipProvider", "useI18n"]);
const NSH_ELEMENTS = new Set(["View", "Text", "Image", "ScrollView", "TextInput", "Pressable"]);

const isComponentName = (name) => /^[A-Z]/.test(name);

function unwrapFunction(node) {
  if (!node) return null;
  if (node.kind === SyntaxKind.ArrowFunction || node.kind === SyntaxKind.FunctionExpression) return node;
  if (node.kind === SyntaxKind.ParenthesizedExpression) return unwrapFunction(node.expression);
  return null;
}

export function findComponents(sourceFile, text, issues, aliasesOf = []) {
  const components = [];
  for (const statement of sourceFile.statements) {
    const exported = (statement.modifiers ?? []).some((modifier) => modifier.kind === SyntaxKind.ExportKeyword);
    if (statement.kind === SyntaxKind.FunctionDeclaration && statement.name && isComponentName(statement.name.text)) {
      components.push({ statement, name: statement.name.text, fn: statement, exported, typeFromVariable: null });
      continue;
    }
    if (statement.kind !== SyntaxKind.VariableStatement) continue;
    for (const declaration of statement.declarationList.declarations) {
      const name = declaration.name?.text;
      if (!name || !isComponentName(name)) continue;
      const fn = unwrapFunction(declaration.initializer);
      if (fn) {
        components.push({ statement, name, fn, exported, typeFromVariable: declaration.type ?? null });
        continue;
      }
      const initializer = declaration.initializer ? source(text, declaration.initializer) : "";
      if (/^(React\.)?memo(<[^(]*>)?\(/.test(initializer) && declaration.initializer.kind === SyntaxKind.CallExpression) {
        const inner = declaration.initializer.arguments[0];
        const innerFn = unwrapFunction(inner);
        if (innerFn) {
          const typeArgument = declaration.initializer.typeArguments?.[0] ?? null;
          components.push({ statement, name, fn: innerFn, exported, typeFromVariable: null, typeArgument, memo: true });
          continue;
        }
        if (inner?.kind === SyntaxKind.Identifier) {
          const target = components.find((candidate) => candidate.name === inner.text);
          if (target) {
            issues.push({ level: "note", what: `${name} = memo(${inner.text}): the NSH unit names ${inner.text}'s function ${name}; NSH components render once` });
            target.renamedFrom = target.name;
            target.name = name;
            target.exported = target.exported || exported;
            target.aliasStatement = statement;
            continue;
          }
        }
      }
      if (/^(React\.)?(memo|forwardRef)(<[^(]*>)?\(/.test(initializer)) issues.push({ level: "error", what: `${name} is wrapped in ${initializer.split("(")[0]}; the codemod converts plain function components only` });
    }
  }
  return components;
}

function propsTypeText(component, text, sourceFile) {
  const parameter = component.fn.parameters[0];
  if (parameter?.type) return source(text, parameter.type);
  if (component.typeArgument) return source(text, component.typeArgument);
  if (component.typeFromVariable) {
    const typeText = source(text, component.typeFromVariable);
    const generic = /^(?:React\.)?(?:FC|FunctionComponent)<([\s\S]+)>$/.exec(typeText);
    if (generic) return generic[1];
  }
  return null;
}

function localTypeMembers(typeText, sourceFile, text) {
  if (!typeText) return null;
  if (typeText.startsWith("{")) return typeText;
  for (const statement of sourceFile.statements) {
    if ((statement.kind === SyntaxKind.InterfaceDeclaration || statement.kind === SyntaxKind.TypeAliasDeclaration) && statement.name.text === typeText) {
      if (statement.kind === SyntaxKind.InterfaceDeclaration) return `{${statement.members.map((member) => source(text, member)).join(" ")}}`;
      return source(text, statement.type);
    }
  }
  return null;
}

export function propMembers(typeLiteral) {
  if (!typeLiteral) return [];
  const members = [];
  const body = typeLiteral.trim().replace(/^\{/, "").replace(/\}$/, "");
  let depth = 0;
  let current = "";
  for (const ch of body) {
    if ("<({[".includes(ch)) depth += 1;
    if (")}]".includes(ch) || (ch === ">" && !current.endsWith("="))) depth -= 1;
    if ((ch === ";" || ch === "\n" || ch === ",") && depth === 0) {
      if (current.trim()) members.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  if (current.trim()) members.push(current.trim());
  return members.map((member) => {
    const match = /^(readonly\s+)?([\w$]+)(\?)?\s*:\s*([\s\S]+)$/.exec(member);
    return match ? { name: match[2], optional: Boolean(match[3]), type: match[4].trim() } : null;
  }).filter((member) => member !== null);
}

function bindingPrologue(parameter, text) {
  if (!parameter) return "";
  if (parameter.name.kind === SyntaxKind.Identifier) return parameter.name.text === "props" ? "" : `const ${parameter.name.text} = props;`;
  const pattern = rewrite(parameter.name, { text }, (child) => {
    if (child.kind === SyntaxKind.BindingElement && !child.propertyName && child.name.kind === SyntaxKind.Identifier && child.name.text === "className") {
      return `class: className${child.initializer ? ` = ${source(text, child.initializer)}` : ""}`;
    }
    return null;
  });
  const flat = pattern.replace(/\s*\n\s*/g, " ").replace(/,\s*\}/, " }").replace(/\{\s+/, "{ ");
  return `const ${flat} = props;`;
}

function usesHooks(body, text, setupCalls = new Map()) {
  let found = false;
  walk(body, (node) => {
    if (found) return false;
    if (node !== body && (node.kind === SyntaxKind.ArrowFunction || node.kind === SyntaxKind.FunctionExpression || node.kind === SyntaxKind.FunctionDeclaration)) return false;
    if (node.kind === SyntaxKind.CallExpression && HOOK_CALL.test(source(text, node.expression)) && source(text, node.expression) !== "useI18n" && !setupCalls.has(source(text, node.expression))) found = true;
    return undefined;
  });
  return found;
}

function convertBody(component, context, hookMode) {
  const { text } = context;
  const fn = component.fn;
  const body = fn.body;
  const returned = (expression) => {
    context.rootTestID = true;
    try {
      return convertExpression(expression, context);
    } finally {
      context.rootTestID = false;
    }
  };
  if (body.kind !== SyntaxKind.Block) {
    const jsx = returned(body);
    return hookMode ? `return () => (${jsx});` : `return ${jsx};`;
  }
  const statements = [];
  for (const statement of body.statements) {
    const code = source(text, statement);
    const setupCall = /^const\s+([\s\S]+?)\s*=\s*(\w+)\([^]*\);?$/.exec(code);
    if (setupCall && context.setupCalls.has(setupCall[2])) {
      const replacement = context.setupCalls.get(setupCall[2]);
      if (/\bt\(/.test(replacement)) context.needsT = true;
      context.setup.push(`const ${setupCall[1].replace(/\s+/g, " ")} = ${replacement};`);
      continue;
    }
    if (/^const\s*\{\s*t\s*\}\s*=\s*useI18n\(\);?$/.test(code)) {
      context.needsT = true;
      continue;
    }
    if (/\buseI18n\(/.test(code)) context.issues.push({ level: "error", what: `useI18n() used beyond const { t } = useI18n(): ${code.slice(0, 80)}` });
    if (statement.kind === SyntaxKind.ReturnStatement) {
      const bare = statement.expression ? unwrapParens(statement.expression) : null;
      const pure = bare && (bare.kind === SyntaxKind.JsxElement || bare.kind === SyntaxKind.JsxSelfClosingElement || bare.kind === SyntaxKind.JsxFragment);
      const converted = statement.expression ? returned(pure ? bare : statement.expression) : "null";
      const expression = pure ? converted : dedent(converted, indentOf(text, statement));
      const wrapped = expression.includes("\n") && !expression.startsWith("(") ? `(\n  ${expression.split("\n").join("\n  ")}\n)` : expression;
      statements.push(hookMode ? `return () => ${wrapped.startsWith("(") ? wrapped : `(${wrapped})`};` : `return ${wrapped};`);
      continue;
    }
    const converted = rewrite(statement, context, (child) => {
      const classDeclaration = translateClassDeclaration(child, context);
      if (classDeclaration !== null) return classDeclaration;
      if (child.kind === SyntaxKind.ReturnStatement && enclosedBy(child, statement, fn)) {
        const inner = child.expression ? unwrapParens(child.expression) : null;
        const raw = inner ? returned(inner) : "null";
        const expression = raw.includes("\n") ? `(\n  ${raw.split("\n").join("\n  ")}\n)` : raw;
        return hookMode ? `return () => ${raw.includes("\n") ? expression : `(${expression})`};` : `return ${expression};`;
      }
      if (child.kind === SyntaxKind.JsxElement || child.kind === SyntaxKind.JsxSelfClosingElement || child.kind === SyntaxKind.JsxFragment) return convertExpression(child, context);
      if (child.kind === SyntaxKind.ArrowFunction || child.kind === SyntaxKind.FunctionExpression || child.kind === SyntaxKind.FunctionDeclaration) return convertExpression(child, context);
      return null;
    });
    statements.push(dedent(converted, indentOf(text, statement)));
  }
  return statements.join("\n");
}

const isJsxNode = (node) => node.kind === SyntaxKind.JsxElement || node.kind === SyntaxKind.JsxSelfClosingElement || node.kind === SyntaxKind.JsxFragment;

function classRoots(sourceFile, text) {
  const roots = new Set();
  walk(sourceFile, (node) => {
    if (node.kind !== SyntaxKind.JsxAttribute || source(text, node.name) !== "className" || !node.initializer || node.initializer.kind !== SyntaxKind.JsxExpression || !node.initializer.expression) return undefined;
    walk(node.initializer.expression, (child) => {
      if (child.kind === SyntaxKind.Identifier && !(child.parent?.kind === SyntaxKind.PropertyAccessExpression && child.parent.name === child)) roots.add(child.text);
      return undefined;
    });
    return false;
  });
  for (const name of ["cn", "clsx", "className"]) roots.delete(name);
  return roots;
}

function translateClassDeclaration(node, context) {
  if (node.kind !== SyntaxKind.VariableDeclaration || node.name.kind !== SyntaxKind.Identifier || !node.initializer || !context.classRoots.has(node.name.text)) return null;
  if (containsJsxNode(node.initializer)) return null;
  const translated = rewrite(node.initializer, context, (child) => {
    if (child.kind === SyntaxKind.StringLiteral || child.kind === SyntaxKind.NoSubstitutionTemplateLiteral) {
      if (child.parent?.kind === SyntaxKind.PropertyAssignment && child.parent.name === child) return null;
      return JSON.stringify(context.classes.translate(child.text, context.issues));
    }
    if (child.kind === SyntaxKind.TemplateExpression) {
      context.issues.push({ level: "error", what: `classes built from a template in ${node.name.text} are not translated` });
      return null;
    }
    return null;
  });
  const head = source(context.text, node).slice(0, start(context.text, node.initializer) - start(context.text, node));
  return `${head}${translated}`;
}

function containsJsxNode(node) {
  let found = false;
  walk(node, (child) => {
    if (found) return false;
    if (child.kind === SyntaxKind.JsxElement || child.kind === SyntaxKind.JsxSelfClosingElement || child.kind === SyntaxKind.JsxFragment) found = true;
    return undefined;
  });
  return found;
}

function unwrapParens(node) {
  return node.kind === SyntaxKind.ParenthesizedExpression ? unwrapParens(node.expression) : node;
}

function dedent(code, column) {
  const prefix = new RegExp(`^[ \\t]{0,${column}}`);
  return code.split("\n").map((line, index) => (index === 0 ? line : line.replace(prefix, ""))).join("\n");
}

function enclosedBy(node, statement) {
  return node !== statement;
}

export function convertModule(parsed, options) {
  const { text, sourceFile } = parsed;
  const issues = [];
  const needs = { elements: new Set(), icons: new Set(), tooltip: false, cx: false, token: false };
  const components = findComponents(sourceFile, text, issues);
  const exportedComponents = components.filter((component) => component.exported || new RegExp(`export\\s*\\{[^}]*\\b${component.name}\\b`).test(text));
  if (components.length === 0) issues.push({ level: "error", what: "no function component found in the module" });
  const importedConstants = new Map();
  const mapped = new Map();
  const setupCalls = new Map();
  const imports = [];
  let needsReact = false;
  for (const statement of sourceFile.statements) {
    if (statement.kind !== SyntaxKind.ImportDeclaration) continue;
    const specifier = statement.moduleSpecifier.text;
    const code = source(text, statement);
    if (specifier === "react") {
      imports.push({ specifier, code, react: true });
      continue;
    }
    if (specifier === "@/lib/utils" && /\bcn\b/.test(code) && !/,/.test(code.replace(/\{[^}]*\bcn\b[^}]*\}/, (m) => m.replace(/,/g, "")))) continue;
    if (specifier === "@/components/icon/Icon") continue;
    const resolved = resolveModule(parsed.file, specifier, options.uiSource);
    const hostPortKey = resolved ? path.relative(options.uiSource, resolved).replace(/\.(tsx?|jsx?)$/, "").replace(/\/index$/, "") : null;
    if (hostPortKey && options.hostPorts.has(hostPortKey)) {
      imports.push({ specifier, code: code.replace(/(['"])[^'"]+\1(\s*;?)$/, `"@/${hostPortKey}";`), react: false });
      continue;
    }
    let rewritten = code;
    if (resolved && specifier.startsWith(".")) {
      const key = path.relative(options.uiSource, resolved).replace(/\.(tsx?|jsx?)$/, "").replace(/\/index$/, "");
      rewritten = code.replace(/(['"])[^'"]+\1\s*;?$/, `"@/${key}";`);
    }
    const unitKey = resolved ? path.relative(options.uiSource, resolved) : null;
    const unit = unitKey ? options.units.get(unitKey) : null;
    if (unit) {
      const statementTypeOnly = /^import\s+type\b/.test(code);
      const elements = statement.importClause?.namedBindings?.elements ?? [];
      if (statement.importClause?.name || !elements.length) issues.push({ level: "error", what: `imports ${specifier} without named imports; the codemod maps named components only` });
      const names = [];
      const elsewhere = new Map();
      for (const element of elements) {
        const reactName = (element.propertyName ?? element.name).text;
        const localName = element.name.text;
        if (PATTERN_ONLY.has(reactName)) continue;
        const value = unit.values.get(reactName);
        if (value instanceof Object && !value.setup) {
          names.push(value.name === localName ? value.name : `${value.name} as ${localName}`);
          continue;
        }
        if (value instanceof Object) {
          setupCalls.set(localName, value.setup);
          names.push(value.name === localName ? value.name : `${value.name} as ${localName}`);
          continue;
        }
        if (value) {
          const typePrefix = element.isTypeOnly && !statementTypeOnly ? "type " : "";
          names.push(`${typePrefix}${value === localName ? value : `${value} as ${localName}`}`);
          continue;
        }
        const target = statementTypeOnly || element.isTypeOnly ? null : unit.exports.get(reactName);
        if (!target) {
          issues.push({ level: "error", what: `imports ${reactName} from ${specifier}, which its NSH unit ${unit.module} does not export` });
          continue;
        }
        if (target.part) {
          mapped.set(localName, { part: target.part, rename: target.rename });
          continue;
        }
        if (target.name === null) {
          mapped.set(localName, { name: null, reason: target.reason });
          continue;
        }
        const alias = NSH_ELEMENTS.has(localName) ? `Ui${localName}` : localName;
        const binding = target.name === alias ? alias : `${target.name} as ${alias}`;
        if (target.module && target.module !== unit.module) elsewhere.set(target.module, [...(elsewhere.get(target.module) ?? []), binding]);
        else names.push(binding);
        mapped.set(localName, { name: alias, props: target.props, module: target.module ?? unit.module, files: options.unitFiles, rename: { ...(options.propAdapters.get(`${target.module ?? unit.module}#${target.name}`) ?? {}), ...(target.rename ?? {}) } });
      }
      const target = unit.module ? path.relative("src/ui", unit.module).replace(/\.tsx?$/, "").replace(/\/index$/, "") : "";
      if (names.length > 0) imports.push({ specifier, code: `import ${statementTypeOnly ? "type " : ""}{ ${names.join(", ")} } from "${target.startsWith(".") ? target : `./${target}`}";`, react: false });
      for (const [module, bindings] of elsewhere) {
        const other = path.relative("src/ui", module).replace(/\.tsx?$/, "").replace(/\/index$/, "");
        imports.push({ specifier, code: `import { ${bindings.join(", ")} } from "${other.startsWith(".") ? other : `./${other}`}";`, react: false });
      }
      continue;
    }
    if (resolved) {
      const key = path.relative(options.uiSource, resolved);
      const typeOnly = /^import\s+type\b/.test(code);
      if (!typeOnly) {
        for (const [name, value] of readExportedConstants(resolved)) importedConstants.set(name, value);
        if (/\.tsx$/.test(resolved)) issues.push({ level: "error", what: `imports ${specifier}, a React module (${key})` });
        else if (!options.registry.has(key) && !options.known.has(key)) issues.push({ level: "error", what: `imports ${specifier} (${key}), which is not in shared-modules.json` });
        else if (options.hot(key)) issues.push({ level: "error", what: `imports ${specifier} (${key}), which reaches the hot module ${options.hot(key)}; use its Rust or NSH counterpart` });
      }
    } else if (!/^import\s+type\b/.test(code) && !options.aliasedPackages.has(specifier)) {
      issues.push({ level: "error", what: `imports the package ${specifier}` });
    }
    imports.push({ specifier, code: rewritten, react: false });
  }
  const domGlobals = new Set();
  walk(sourceFile, (node) => {
    if (node.kind !== SyntaxKind.Identifier || !DOM_GLOBALS.has(node.text)) return undefined;
    const parent = node.parent;
    if (parent?.kind === SyntaxKind.PropertyAccessExpression && parent.name === node) return undefined;
    if (parent?.kind === SyntaxKind.TypeReference || parent?.kind === SyntaxKind.PropertyAssignment || parent?.kind === SyntaxKind.PropertySignature) return undefined;
    if (SEAM_GLOBALS.has(node.text)) return undefined;
    const member = parent?.kind === SyntaxKind.PropertyAccessExpression && parent.expression === node ? parent.name.text : null;
    if (node.text === "window" && member !== null && !WINDOW_DOM_MEMBERS.has(member)) return undefined;
    if (node.text === "document" && member !== null && DOCUMENT_SEAM_MEMBERS.has(member)) return undefined;
    domGlobals.add(member ? `${node.text}.${member}` : node.text);
    return undefined;
  });
  for (const name of domGlobals) issues.push({ level: "error", what: `uses the DOM global ${name}, which NSH does not have` });
  const handlers = new Map();
  walk(sourceFile, (node) => {
    if (node.kind === SyntaxKind.VariableDeclaration && node.name.kind === SyntaxKind.Identifier && node.initializer && (node.initializer.kind === SyntaxKind.ArrowFunction || node.initializer.kind === SyntaxKind.FunctionExpression) && node.initializer.parameters[0]?.name.kind === SyntaxKind.Identifier) handlers.set(node.name.text, { fn: node.initializer, parameter: node.initializer.parameters[0].name.text });
    if (node.kind === SyntaxKind.FunctionDeclaration && node.name && node.parameters[0]?.name.kind === SyntaxKind.Identifier && !isComponentName(node.name.text)) handlers.set(node.name.text, { fn: node, parameter: node.parameters[0].name.text });
    return undefined;
  });
  const refNames = new Set();
  walk(sourceFile, (node) => {
    if (node.kind === SyntaxKind.JsxAttribute && source(text, node.name) === "ref" && node.initializer?.expression?.kind === SyntaxKind.Identifier) refNames.add(node.initializer.expression.text);
    return undefined;
  });
  const refUses = analyzeRefs(sourceFile, refNames, options.refConsumers ?? new Set());
  const localComponents = new Set(components.map((component) => component.name));
  const iconNames = options.iconNames;
  const context = { text, file: parsed.file, issues, classes: options.classes, needs, nodeProps: new Set(), localComponents, importedConstants, iconNames, needsT: false, mapped, classRoots: classRoots(sourceFile, text), setupCalls, setup: [], handlers, refUses, nativeRefs: new Set() };
  const pieces = [];
  const typeDeclarations = [];
  for (const statement of sourceFile.statements) {
    if (statement.kind === SyntaxKind.ImportDeclaration) continue;
    if (statement.kind === SyntaxKind.ExportDeclaration) continue;
    if (components.some((candidate) => candidate.aliasStatement === statement)) continue;
    if (statement.kind === SyntaxKind.ExpressionStatement && /\.displayName\s*=/.test(source(text, statement))) continue;
    const component = components.find((candidate) => candidate.statement === statement);
    if (!component) {
      const isPropsType = (statement.kind === SyntaxKind.InterfaceDeclaration || statement.kind === SyntaxKind.TypeAliasDeclaration) && components.some((candidate) => propsTypeText(candidate, text, sourceFile) === statement.name.text);
      if (isPropsType) continue;
      pieces.push(rewrite(statement, context, (child) => translateClassDeclaration(child, context) ?? (isJsxNode(child) || child.kind === SyntaxKind.ArrowFunction || child.kind === SyntaxKind.FunctionExpression ? convertExpression(child, context) : null)));
      continue;
    }
    const typeText = propsTypeText(component, text, sourceFile);
    const members = propMembers(localTypeMembers(typeText, sourceFile, text));
    if (typeText && members.length === 0) issues.push({ level: "error", what: `${component.name}'s props type ${typeText} is not declared in the module` });
    for (const member of members) if (NODE_TYPES.test(member.type)) context.nodeProps.add(member.name);
    const propsName = `${component.name}Props`;
    const nshType = (type) => type.replace(/\b(?:React\.)?(?:ReactNode|ReactElement)\b/g, "JSX.Element").replace(/\b(?:React\.)?CSSProperties\b/g, "Record<string, string | number>");
    const nshMembers = members.map((member) => (member.name === "className" ? "class?: string;" : `${member.name}${member.optional ? "?" : ""}: ${nshType(member.type)};`));
    if (!members.some((member) => member.name === "testID")) nshMembers.push("testID?: string;");
    typeDeclarations.push(`${component === exportedComponents[0] || component.exported ? "export " : ""}type ${propsName} = {\n  ${nshMembers.join("\n  ")}\n};`);
    if (component.fn.body) walk(component.fn.body, (node) => {
      if (node.kind === SyntaxKind.VariableDeclaration && node.name.kind === SyntaxKind.Identifier && node.initializer && containsJsxNode(node.initializer)) context.nodeProps.add(node.name.text);
      return undefined;
    });
    const hookMode = component.fn.body ? usesHooks(component.fn.body, text, setupCalls) : false;
    context.setup = [];
    if (hookMode) {
      needsReact = true;
      context.hookMode = true;
    }
    const prologue = bindingPrologue(component.fn.parameters[0], text);
    const body = convertBody(component, context, hookMode);
    const exportWord = component.exported || exportedComponents.includes(component) ? "export " : "";
    const setupLines = context.setup.map((line) => `  ${line}\n`).join("");
    const inner = setupLines + (hookMode
      ? `  const view = useHook(() => {\n    ${prologue}\n    ${body.split("\n").join("\n    ")}\n  });\n  return () => view()();`
      : `  return () => {\n${prologue ? `    ${prologue}\n` : ""}    ${body.split("\n").join("\n    ")}\n  };`);
    pieces.push(`${exportWord}function ${component.name}(props: ${propsName}) {\n${inner}\n}`);
    component.members = members;
    component.hookMode = hookMode;
  }
  const header = [];
  const elements = [...needs.elements].filter((element) => element !== "Fragment").sort();
  const fromNsh = [...elements, ...(needs.token ? ["token"] : [])];
  if (fromNsh.length > 0) header.push(`import { ${fromNsh.join(", ")} } from "nsh";`);
  if (needsReact) header.push(`import { useHook } from "../state/hooks/use-hook";`);
  for (const entry of imports) {
    if (entry.react) {
      if (needsReact) header.push(entry.code);
      continue;
    }
    header.push(entry.code);
  }
  const passesT = context.needsT && pieces.some((piece) => /[(,]\s*t\s*[,)]/.test(piece));
  if (passesT) for (let index = 0; index < pieces.length; index += 1) pieces[index] = pieces[index].replace(/([(,]\s*)t(\s*[,)])/g, "$1translate$2");
  const usesT = context.needsT && pieces.some((piece) => /\bt\(/.test(piece));
  if (context.needsT) header.push(`import { ${[usesT ? "t" : null, passesT ? "translate" : null].filter(Boolean).join(", ")} } from "../lib/i18n";`);
  if (needs.cx) header.push(`import { cx } from "./class-names";`);
  if (needs.icons.size > 0) header.push(`import { icons } from "./icons";`);
  if (needs.tooltip) header.push(`import { TooltipContent } from "./tooltip";`);
  if (context.nativeRefs.size > 0) {
    const sized = [...context.nativeRefs].filter((name) => refUses.get(name)?.size);
    for (let index = 0; index < pieces.length; index += 1) {
      let piece = pieces[index].replace(/useRef<HTML\w*Element(\s*\|\s*null)?>/g, "useRef<ViewRef | null>");
      for (const name of context.nativeRefs) piece = rewriteRefUses(piece, name, refUses.get(name));
      pieces[index] = addLayoutRefs(piece, sized);
    }
  }
  const eventTypes = context.nativeRefs.size > 0 ? ["ViewRef"] : [];
  for (let index = 0; index < pieces.length; index += 1) {
    pieces[index] = pieces[index].replace(/\b(?:React\.)?KeyboardEvent(?:<[^<>]*>)?/g, () => {
      if (!eventTypes.includes("KeyEvent")) eventTypes.push("KeyEvent");
      return "KeyEvent";
    }).replace(/\b(?:React\.)?MouseEvent(?:<[^<>]*>)?/g, () => {
      if (!eventTypes.includes("PressEvent")) eventTypes.push("PressEvent");
      return "PressEvent";
    });
  }
  if (eventTypes.length > 0) header.splice(header.findIndex((line) => line.includes('from "nsh"')) + 1, 0, `import type { ${eventTypes.sort().join(", ")} } from "nsh";`);
  if (typeDeclarations.some((declaration) => /\bJSX\./.test(declaration))) header.splice(header.findIndex((line) => line.includes('from "nsh"')) + 1, 0, 'import type { JSX } from "nsh";');
  const code = `${header.join("\n")}\n\n${typeDeclarations.join("\n\n")}\n\n${pieces.join("\n\n")}\n`;
  const seen = new Set();
  const unique = issues.filter((issue) => {
    const key = `${issue.level}:${issue.what}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { code, issues: unique, components, exportedComponents, needs, fragmentRoot: context.fragmentRoot ?? false };
}
