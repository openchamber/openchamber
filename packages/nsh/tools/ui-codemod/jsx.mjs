import { readFileSync } from "node:fs";
import path from "node:path";
import { children, kind, source, start, SyntaxKind, walk } from "./parse.mjs";
import { literalValues } from "./units.mjs";
const VIEW_TAGS = new Set(["div", "section", "article", "header", "footer", "nav", "main", "aside", "form", "fieldset", "ul", "ol", "li", "figure", "dl", "dt", "dd"]);
const TEXT_TAGS = new Set(["span", "p", "h1", "h2", "h3", "h4", "h5", "h6", "label", "strong", "em", "b", "i", "small", "code", "bdi", "mark", "abbr", "time", "sub", "sup", "kbd", "q", "s", "u", "del", "ins", "pre", "blockquote", "legend"]);
const LAYOUT_CLASS = /(^|\s)(?:[\w-]+:)*(flex|inline-flex|grid|inline-grid)(\s|$)/;
const ACCESSIBILITY_ROLES = new Set(["none", "button", "link", "search", "textbox", "image", "imagebutton", "keyboardkey", "text", "adjustable", "header", "summary", "alert", "checkbox", "combobox", "menu", "menubar", "menuitem", "progressbar", "radio", "radiogroup", "scrollbar", "spinbutton", "switch", "tab", "tablist", "timer", "toolbar", "list", "grid", "table", "row", "cell", "columnheader", "rowgroup", "listbox", "option", "group", "region", "navigation", "tree", "treeitem", "menuitemcheckbox", "menuitemradio", "dialog", "alertdialog", "tabpanel"]);
const ROLE_NAMES = new Map([["img", "image"], ["heading", "header"], ["presentation", "none"], ["separator", "none"], ["status", ""], ["log", ""], ["note", ""], ["tooltip", ""], ["listitem", "none"], ["slider", "adjustable"]]);
const BLOCK_TEXT_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "blockquote", "legend"]);
const BLOCK_CLASS = /(^|\s)(block|truncate|line-clamp-\d+|flex|inline-flex|grid|absolute|fixed|w-\S+|h-\S+|size-\S+)(\s|$)/;
const EVENTS = new Map([
  ["onClick", "onPress"],
  ["onMouseEnter", "onMouseEnter"],
  ["onMouseLeave", "onMouseLeave"],
  ["onKeyDown", "onKeyDown"],
  ["onFocus", "onFocus"],
  ["onBlur", "onBlur"]
]);
const DROPPED = new Map([
  ["type", "a button's type has no NSH counterpart (there are no forms; a press calls onPress)"],
  ["tabIndex", "NSH orders focus by the tree"],
  ["id", "element ids have no NSH counterpart"],
  ["htmlFor", "labels are linked by accessibilityLabel in NSH"],
  ["draggable", "dragging is a gesture in NSH"],
  ["spellCheck", "spell checking is the platform's in NSH"],
  ["translate", "translate has no NSH counterpart"]
]);
const isJsx = (node) => node.kind === SyntaxKind.JsxElement || node.kind === SyntaxKind.JsxSelfClosingElement || node.kind === SyntaxKind.JsxFragment;
function containsJsx(node) {
  if (isJsx(node))
    return true;
  let found = false;
  node.forEachChild((child) => {
    if (!found && containsJsx(child))
      found = true;
  });
  return found;
}
export function rewrite(node, context, replace) {
  const text = context.text;
  const from = start(text, node);
  let out = "";
  let at = from;
  const visit = (child) => {
    const replaced = replace(child);
    if (replaced !== null) {
      const childStart = start(text, child);
      const lineStart = text.lastIndexOf("\n", childStart - 1) + 1;
      const lineIndent = /^[ \t]*/.exec(text.slice(lineStart, childStart))[0];
      out += text.slice(at, childStart) + replaced.split("\n").join(`\n${lineIndent}`);
      at = child.end;
      return;
    }
    child.forEachChild(visit);
  };
  node.forEachChild(visit);
  return out + text.slice(at, node.end);
}
export function convertExpression(node, context) {
  if (isJsx(node))
    return convertJsx(node, context, false);
  return rewrite(node, context, (child) => isJsx(child) ? convertJsx(child, context, false) : null);
}
function jsxTextValue(raw) {
  const lines = raw.split(/\r\n|\n|\r/);
  let result = "";
  lines.forEach((line, index) => {
    let trimmed = line.replace(/\t/g, " ");
    if (index !== 0)
      trimmed = trimmed.replace(/^[ ]+/, "");
    if (index !== lines.length - 1)
      trimmed = trimmed.replace(/[ ]+$/, "");
    if (trimmed) {
      if (result && index !== 0)
        result += " ";
      result += trimmed;
    }
  });
  return result;
}
function tagOf(node, context) {
  const opening = node.kind === SyntaxKind.JsxElement ? node.openingElement : node;
  return source(context.text, opening.tagName);
}
function attributesOf(node) {
  const opening = node.kind === SyntaxKind.JsxElement ? node.openingElement : node;
  return opening.attributes.properties;
}
function jsxChildren(node) {
  if (node.kind === SyntaxKind.JsxSelfClosingElement)
    return [];
  return node.children;
}
function classOf(node, context) {
  for (const attribute of attributesOf(node)) {
    if (attribute.kind !== SyntaxKind.JsxAttribute)
      continue;
    const name = source(context.text, attribute.name);
    if (name !== "className")
      continue;
    return [...source(context.text, attribute).matchAll(/(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g)].map((match) => match[2]).join(" ");
  }
  return "";
}
function elementKind(node, context) {
  if (node.kind === SyntaxKind.JsxFragment)
    return "fragment";
  const tag = tagOf(node, context);
  if (VIEW_TAGS.has(tag))
    return "view";
  if (TEXT_TAGS.has(tag))
    return "text";
  return "other";
}
function isTextish(node, context) {
  if (node.kind === SyntaxKind.JsxText)
    return true;
  if (node.kind === SyntaxKind.JsxExpression) {
    const expression = node.expression;
    if (!expression)
      return true;
    if (containsJsx(expression)) {
      const found = [];
      const collect = (node) => {
        if (node.kind === SyntaxKind.JsxElement || node.kind === SyntaxKind.JsxSelfClosingElement || node.kind === SyntaxKind.JsxFragment) {
          found.push(node);
          return;
        }
        if (node.kind === SyntaxKind.ArrowFunction || node.kind === SyntaxKind.FunctionExpression || node.kind === SyntaxKind.CallExpression) {
          found.push(null);
          return;
        }
        node.forEachChild(collect);
      };
      collect(expression);
      return found.every((jsx) => jsx !== null && jsx.kind !== SyntaxKind.JsxFragment && isTextish(jsx, context));
    }
    const name = source(context.text, expression);
    return !context.nodeProps.has(name) && !context.nodeProps.has(name.split(/[.?(]/)[0]);
  }
  if (elementKind(node, context) !== "text")
    return false;
  if (BLOCK_TEXT_TAGS.has(tagOf(node, context)) || BLOCK_CLASS.test(classOf(node, context)))
    return false;
  return jsxChildren(node).every((child) => isTextish(child, context));
}
function convertChildren(node, context, inText) {
  const out = [];
  for (const child of jsxChildren(node)) {
    if (child.kind === SyntaxKind.JsxText) {
      const value = jsxTextValue(context.text.slice(child.pos, child.end));
      if (value)
        out.push({ kind: "text", code: /[{}<>]/.test(value) ? `{${JSON.stringify(value)}}` : value });
      continue;
    }
    if (child.kind === SyntaxKind.JsxExpression) {
      const expression = child.expression;
      if (!expression)
        continue;
      const textish = isTextish(child, context);
      const guarded = expression.kind === SyntaxKind.BinaryExpression && expression.operatorToken.kind === SyntaxKind.AmpersandAmpersandToken && !containsJsx(expression);
      out.push({ kind: textish ? "text" : "node", code: `{${convertExpression(expression, context)}}`, guard: guarded ? [convertExpression(expression.left, context), convertExpression(expression.right, context)] : null });
      continue;
    }
    const textish = isTextish(child, context);
    out.push({ kind: textish ? "text" : "node", code: convertJsx(child, context, inText || textish) });
  }
  return out;
}
function joinChildren(children, wrapText, context) {
  if (!wrapText)
    return children.length > 0 && children.every((child) => child.kind === "text") ? [children.map((child) => child.code).join("")] : children.map((child) => child.code);
  const out = [];
  let run = [];
  let guard = null;
  const flush = () => {
    if (run.length > 0) {
      context.needs.elements.add("Text");
      out.push(run.length === 1 && guard ? `{${guard[0]} ? <Text>{${guard[1]}}</Text> : null}` : `<Text>${run.join("")}</Text>`);
    }
    run = [];
    guard = null;
  };
  for (const child of children) {
    if (child.kind === "text" && context.flexParent && child.code.startsWith("<")) {
      flush();
      out.push(child.code);
    } else if (child.kind === "text") {
      guard = run.length === 0 ? child.guard ?? null : null;
      run.push(child.code);
    }
    else {
      flush();
      out.push(child.code);
    }
  }
  flush();
  return out;
}

const indent = (code) => code.split("\n").map((line) => (line ? `  ${line}` : line)).join("\n");

export function layout(tag, attributes, children) {
  const inlineProps = attributes.length > 0 ? ` ${attributes.join(" ")}` : "";
  const props = inlineProps.length > 90 || attributes.some((attribute) => attribute.includes("\n")) ? `\n${attributes.map(indent).join("\n")}\n` : inlineProps;
  if (children.length === 0) return `<${tag}${props}${props.endsWith("\n") ? "" : " "}/>`;
  const single = children.length === 1 && !children[0].includes("\n") && !children[0].startsWith("<");
  if (single && !props.includes("\n") && props.length + children[0].length < 100) return `<${tag}${props}>${children[0]}</${tag}>`;
  return `<${tag}${props}>\n${children.map(indent).join("\n")}\n</${tag}>`;
}
function translateClassExpression(node, context) {
  if (node.kind === SyntaxKind.StringLiteral || node.kind === SyntaxKind.NoSubstitutionTemplateLiteral) {
    return JSON.stringify(context.classes.translate(node.text, context.issues));
  }
  return rewrite(node, context, (child) => {
    if (child.kind === SyntaxKind.StringLiteral || child.kind === SyntaxKind.NoSubstitutionTemplateLiteral) {
      return JSON.stringify(context.classes.translate(child.text, context.issues));
    }
    if (child.kind === SyntaxKind.Identifier) {
      const name = source(context.text, child);
      if (name === "cn" || name === "clsx") {
        context.needs.cx = true;
        return "cx";
      }
      const constant = context.importedConstants.get(name);
      if (constant !== undefined)
        return JSON.stringify(context.classes.translate(constant, context.issues));
      return null;
    }
    if (child.kind === SyntaxKind.TemplateExpression) {
      context.issues.push({ level: "error", what: `classes built from a template (${source(context.text, child)}) are not translated` });
      return null;
    }
    if (child.kind === SyntaxKind.CallExpression) {
      const callee = source(context.text, child.expression);
      if (callee !== "cn" && callee !== "clsx")
        context.issues.push({ level: "error", what: `classes from ${source(context.text, child)} are React's and are not translated` });
    }
    return null;
  });
}
function styleValue(node, context) {
  return rewrite(node, context, (child) => {
    if (child.kind !== SyntaxKind.StringLiteral)
      return null;
    const value = child.text;
    const variable = /^var\(--([\w-]+)\)$/.exec(value);
    if (!variable)
      return null;
    if (!context.classes.tokens.has(variable[1])) {
      context.issues.push({ level: "error", what: `style value ${value}: not a token of the NSH theme` });
      return null;
    }
    context.needs.token = true;
    return `token(${JSON.stringify(variable[1])})`;
  });
}
function attributeValue(attribute, context) {
  const initializer = attribute.initializer;
  if (!initializer)
    return null;
  if (initializer.kind === SyntaxKind.JsxExpression)
    return initializer.expression ?? null;
  return initializer;
}
const MODIFIER_KEYS = new Map([["shiftKey", "modifiers.shift"], ["metaKey", "modifiers.platform"], ["ctrlKey", "modifiers.control"], ["altKey", "modifiers.alt"]]);
const EVENT_MEMBERS = {
  onClick: new Map([...MODIFIER_KEYS, ["detail", "clickCount"], ["stopPropagation", null], ["preventDefault", null]]),
  onKeyDown: new Map([...MODIFIER_KEYS, ["key", "key"], ["code", "code"], ["repeat", "repeat"], ["preventDefault", null]]),
};

function eventUses(fn, parameter) {
  const uses = [];
  let other = false;
  walk(fn.body, (node) => {
    if (node.kind !== SyntaxKind.Identifier || node.text !== parameter) return undefined;
    const parent = node.parent;
    if (parent?.kind === SyntaxKind.PropertyAccessExpression && parent.expression === node) uses.push(parent);
    else other = true;
    return undefined;
  });
  return { uses, other };
}

function rewriteHandler(name, expression, context, nshKind) {
  const allowed = EVENT_MEMBERS[name] ?? new Map();
  const fn = expression.kind === SyntaxKind.ArrowFunction || expression.kind === SyntaxKind.FunctionExpression ? expression : null;
  if (!fn) {
    if (expression.kind === SyntaxKind.Identifier) {
      const declared = context.handlers?.get(expression.text);
      if (declared) {
        const { uses, other } = eventUses(declared.fn, declared.parameter);
        const bad = uses.map((use) => use.name.text).filter((member) => !allowed.has(member) || allowed.get(member) === null || allowed.get(member) !== member);
        if (other || bad.length > 0) context.issues.push({ level: "error", what: `${name}={${expression.text}}: the handler reads the DOM event (${[...new Set(bad)].join(", ") || "passes it on"}); NSH events differ` });
      }
    }
    return null;
  }
  const parameter = fn.parameters[0];
  if (!parameter) return null;
  if (parameter.name.kind !== SyntaxKind.Identifier) {
    context.issues.push({ level: "error", what: `${name} handler destructures the DOM event; NSH events differ` });
    return null;
  }
  const { uses, other } = eventUses(fn, parameter.name.text);
  const bad = [...new Set(uses.map((use) => use.name.text).filter((member) => !allowed.has(member)))];
  if (other || bad.length > 0) {
    context.issues.push({ level: "error", what: `${name} handler reads the DOM event (${bad.join(", ") || "passes it on"}); NSH events differ` });
    return null;
  }
  if (nshKind === "input" && name === "onKeyDown") {
    context.issues.push({ level: "error", what: "onKeyDown on an input: a focused NSH input reports no key events; use onSubmit or keymap.bind" });
    return null;
  }
  const replace = (child) => {
    if (child.kind === SyntaxKind.ExpressionStatement && droppedCall(child.expression, parameter.name.text, allowed)) return "";
    if (droppedCall(child, parameter.name.text, allowed)) return "undefined";
    if (child.kind === SyntaxKind.PropertyAccessExpression && child.expression.kind === SyntaxKind.Identifier && child.expression.text === parameter.name.text) {
      const mapped = allowed.get(child.name.text);
      return mapped ? `${parameter.name.text}.${mapped}` : null;
    }
    if (isJsx(child)) return convertJsx(child, context, false);
    return null;
  };
  if (fn.kind === SyntaxKind.FunctionExpression) return `{${rewrite(fn, context, replace)}}`;
  const body = droppedCall(fn.body, parameter.name.text, allowed) ? "undefined" : rewrite(fn.body, context, replace);
  const stillUsed = uses.some((use) => allowed.get(use.name.text) !== null);
  const isAsync = (fn.modifiers ?? []).some((modifier) => modifier.kind === SyntaxKind.AsyncKeyword) ? "async " : "";
  return `{${isAsync}(${stillUsed ? parameter.name.text : ""}) => ${body}}`;
}

function droppedCall(node, parameter, allowed) {
  return node.kind === SyntaxKind.CallExpression && node.expression.kind === SyntaxKind.PropertyAccessExpression && node.expression.expression.kind === SyntaxKind.Identifier && node.expression.expression.text === parameter && allowed.has(node.expression.name.text) && allowed.get(node.expression.name.text) === null;
}

function convertAttributes(node, context, nshKind) {
  const out = [];
  const state = [];
  const value = [];
  for (const attribute of attributesOf(node)) {
    if (attribute.kind === SyntaxKind.JsxSpreadAttribute) {
      context.issues.push({ level: "error", what: `spread props {${source(context.text, attribute)}} carry React's attribute names` });
      continue;
    }
    const name = source(context.text, attribute.name);
    const expression = attributeValue(attribute, context);
    const code = expression ? expression.kind === SyntaxKind.StringLiteral ? source(context.text, expression) : `{${convertExpression(expression, context)}}` : "{true}";
    const raw = expression ? source(context.text, expression) : "true";
    if (name === "className") {
      if (expression)
      {
        const classes = translateClassExpression(expression, context);
        out.push(/^"[^"\\]*"$/.test(classes) ? `class=${classes}` : `class={${classes}}`);
      }
      continue;
    }
    if (name === "style") {
      if (expression)
        out.push(`style={${styleValue(expression, context)}}`);
      continue;
    }
    if (name === "key") {
      out.push(`key=${code}`);
      continue;
    }
    if (name === "data-testid") {
      out.push(`testID=${code}`);
      continue;
    }
    if (name === "title") {
      context.needs.tooltip = true;
      context.needs.elements.add("Text");
      const body = `<TooltipContent><Text>{${raw}}</Text></TooltipContent>`;
      out.push(expression && expression.kind !== SyntaxKind.StringLiteral ? `tooltip={${raw} ? ${body} : undefined}` : `tooltip={${body}}`);
      continue;
    }
    if (name === "aria-label") {
      out.push(`accessibilityLabel=${code}`);
      continue;
    }
    if (name === "data-row-tooltip") {
      context.needs.tooltip = true;
      context.needs.elements.add("Text");
      out.push(`tooltip={${raw} ? <TooltipContent><Text>{${raw}}</Text></TooltipContent> : undefined}`);
      continue;
    }
    if (name === "aria-hidden") {
      out.push(raw === "true" || raw === '"true"' ? "accessibilityElementsHidden" : `accessibilityElementsHidden={${raw} === true || ${raw} === "true"}`);
      continue;
    }
    if (name === "role") {
      const role = expression?.kind === SyntaxKind.StringLiteral ? expression.text : null;
      const mapped = role === null ? null : (ROLE_NAMES.get(role) ?? role);
      if (role === null) context.issues.push({ level: "error", what: `role=${raw} is computed; check it against NSH's AccessibilityRole` });
      else if (mapped === "") context.issues.push({ level: "note", what: `role="${role}" dropped: NSH has no such accessibility role` });
      else if (!ACCESSIBILITY_ROLES.has(mapped)) context.issues.push({ level: "error", what: `role="${role}" is not one of NSH's accessibility roles` });
      else out.push(`role="${mapped}"`);
      continue;
    }
    if (name === "aria-valuenow" || name === "aria-valuemin" || name === "aria-valuemax") {
      value.push(`${name.slice("aria-value".length)}: ${raw}`);
      continue;
    }
    if (name === "aria-disabled" || name === "aria-expanded" || name === "aria-selected" || name === "aria-checked" || name === "aria-pressed" || name === "aria-busy") {
      state.push(`${name.slice("aria-".length)}: ${raw}`);
      continue;
    }
    if (name === "aria-live") {
      out.push(`accessibilityLiveRegion=${code}`);
      continue;
    }
    if (name === "disabled") {
      out.push(`disabled=${code}`);
      continue;
    }
    if (name === "dir") {
      if (raw === '"auto"' || raw === "'auto'") {
        context.issues.push({ level: "note", what: `dir="auto" dropped: NSH text takes its paragraph's direction from its first strong character` });
        continue;
      }
      out.push(nshKind === "text" ? `style={{ writingDirection: ${raw} }}` : `style={{ direction: ${raw} }}`);
      continue;
    }
    if (name === "src" && nshKind === "image") {
      out.push(`src=${code}`);
      continue;
    }
    if (name === "alt" && nshKind === "image") {
      out.push(`accessibilityLabel=${code}`);
      continue;
    }
    const event = EVENTS.get(name);
    if (event) {
      const handler = expression ? rewriteHandler(name, expression, context, nshKind) : null;
      out.push(`${event}=${handler ?? code}`);
      continue;
    }
    const dropped = DROPPED.get(name);
    if (dropped) {
      context.issues.push({ level: "note", what: `${name} dropped: ${dropped}` });
      continue;
    }
    if (name === "ref") {
      if (expression?.kind === SyntaxKind.Identifier && context.refUses?.get(expression.text) === true) {
        context.nativeRefs.add(expression.text);
        out.push(`ref={(node) => { ${expression.text}.current = node; }}`);
        continue;
      }
      context.issues.push({ level: "error", what: `ref={${raw}}: a DOM ref (measurement, focus) has no NSH counterpart here` });
      continue;
    }
    context.issues.push({ level: "error", what: `attribute ${name}=${raw.slice(0, 60)} has no NSH counterpart` });
  }
  if (state.length > 0)
    out.push(`accessibilityState={{ ${state.join(", ")} }}`);
  if (value.length > 0)
    out.push(`accessibilityValue={{ ${value.join(", ")} }}`);
  return out;
}
function element(tag, attributes, children, context) {
  context.needs.elements.add(tag);
  if (context.rootAt === context.jsxDepth && !attributes.some((attribute) => attribute.startsWith("testID="))) {
    context.rootAt = null;
    return layout(tag, ["testID={props.testID}", ...attributes], children);
  }
  return layout(tag, attributes, children);
}
function convertIcon(node, context) {
  let name = null;
  const attributes = ["accessibilityElementsHidden"];
  for (const attribute of attributesOf(node)) {
    if (attribute.kind !== SyntaxKind.JsxAttribute)
      continue;
    const key = source(context.text, attribute.name);
    const expression = attributeValue(attribute, context);
    if (key === "name" && expression && expression.kind === SyntaxKind.StringLiteral)
      name = expression.text;
    else if (key === "className" && expression)
      attributes.push(`class={cxIcon(${translateClassExpression(expression, context)})}`);
    else if (key === "aria-hidden")
      continue;
    else
      context.issues.push({ level: "error", what: `Icon prop ${key} has no NSH counterpart` });
  }
  if (!name) {
    context.issues.push({ level: "error", what: `Icon with a computed name (${source(context.text, node).slice(0, 60)})` });
    return "";
  }
  context.needs.icons.add(name);
  if (!context.iconNames.has(name))
    context.issues.push({ level: "note", what: `icon ${name} added to src/ui/icons/names.json; run node tools/icons.mjs` });
  const iconClass = attributes.find((attribute) => attribute.startsWith("class=")) ?? null;
  const rest = attributes.filter((attribute) => !attribute.startsWith("class="));
  const expression = iconClass ? iconClass.slice("class={cxIcon(".length, -2) : null;
  const classes = expression === null ? `class="tint-current"` : expression.startsWith('"') ? `class=${JSON.stringify(`tint-current ${JSON.parse(expression)}`)}` : `class={["tint-current", ${expression}].join(" ")}`;
  return element("Image", [`src={icons[${JSON.stringify(name)}]}`, ...rest, classes], [], context);
}
function textOnly(node, context) {
  const kids = jsxChildren(node);
  return kids.length > 0 && kids.every((child) => child.kind === SyntaxKind.JsxText || (child.kind === SyntaxKind.JsxExpression && (!child.expression || (!containsJsx(child.expression) && !context.nodeProps.has(source(context.text, child.expression))))));
}

function textValue(node, context) {
  const parts = [];
  for (const child of jsxChildren(node)) {
    if (child.kind === SyntaxKind.JsxText) {
      const value = jsxTextValue(context.text.slice(child.pos, child.end));
      if (value) parts.push({ text: value });
    } else if (child.kind === SyntaxKind.JsxExpression && child.expression) parts.push({ code: convertExpression(child.expression, context) });
  }
  if (parts.length === 1 && parts[0].code !== undefined) return `{${parts[0].code}}`;
  if (parts.every((part) => part.text !== undefined)) return JSON.stringify(parts.map((part) => part.text).join("").trim());
  const template = parts.map((part) => (part.text !== undefined ? part.text.replace(/[`\\]|\$\{/g, (match) => `\\${match}`) : `\${${part.code}}`)).join("");
  return `{\`${template}\`}`;
}

const MAPPED_DROPPED = new Map([
  ["id", "element ids have no NSH counterpart"],
  ["tabIndex", "NSH orders focus by the tree"],
  ["htmlFor", "labels are linked by accessibilityLabel in NSH"],
  ["autoComplete", "NSH inputs take no browser autofill hint"],
  ["spellCheck", "the NSH input keeps the platform's spell checking"],
  ["autoCorrect", "the NSH input keeps the platform's autocorrection"],
  ["autoCapitalize", "the NSH input keeps the platform's capitalization"],
  ["name", "there are no forms in NSH"],
]);

function adaptHandler(kind, name, expression, context) {
  const fn = expression.kind === SyntaxKind.ArrowFunction || expression.kind === SyntaxKind.FunctionExpression ? expression : null;
  const parameter = fn?.parameters[0]?.name;
  if (!fn || !parameter || parameter.kind !== SyntaxKind.Identifier) {
    context.issues.push({ level: "error", what: `${name}={${source(context.text, expression).slice(0, 60)}}: adapt the handler to NSH's ${kind === "value" ? "onChange(value)" : "onSubmit"} by hand` });
    return null;
  }
  const event = parameter.text;
  const reads = [];
  let loose = false;
  walk(fn.body, (node) => {
    if (node.kind !== SyntaxKind.Identifier || node.text !== event) return undefined;
    const chain = [];
    let at = node;
    while (at.parent?.kind === SyntaxKind.PropertyAccessExpression && at.parent.expression === at) {
      chain.push(at.parent.name.text);
      at = at.parent;
      if (kind === "value" && chain.length === 2 && chain[1] === "value") break;
    }
    if (chain.length === 0) loose = true;
    reads.push({ chain: chain.join("."), node: at });
    return undefined;
  });
  if (kind === "value") {
    if (loose || reads.some((read) => read.chain !== "target.value" && read.chain !== "currentTarget.value")) {
      context.issues.push({ level: "error", what: `${name} handler reads more of the DOM event than its value; NSH's onChange gives the value only` });
      return null;
    }
    const taken = new Set();
    walk(fn.body, (node) => {
      if (node.kind === SyntaxKind.Identifier) taken.add(node.text);
      return undefined;
    });
    const argument = ["value", "nextValue", "inputValue", "typedValue"].find((candidate) => !taken.has(candidate)) ?? "nshInputValue";
    const body = rewrite(fn.body, context, (child) => (reads.some((read) => read.node === child) ? argument : isJsx(child) ? convertJsx(child, context, false) : null));
    return `{(${argument}) => ${body}}`;
  }
  const allowed = new Set(["key", "preventDefault", "shiftKey", "nativeEvent.isComposing"]);
  const keys = [];
  walk(fn.body, (node) => {
    if (node.kind === SyntaxKind.StringLiteral && node.parent?.kind === SyntaxKind.BinaryExpression) keys.push(node.text);
    return undefined;
  });
  if (loose || reads.some((read) => !allowed.has(read.chain)) || keys.some((key) => key !== "Enter") || !keys.includes("Enter")) {
    context.issues.push({ level: "error", what: `${name} handler handles keys other than Enter (${[...new Set(keys)].join(", ") || "none"}); a focused NSH input reports Enter only, as onSubmit` });
    return null;
  }
  const body = rewrite(fn.body, context, (child) => {
    if (child.kind === SyntaxKind.ExpressionStatement && child.expression.kind === SyntaxKind.CallExpression && reads.some((read) => read.node === child.expression.expression && read.chain === "preventDefault")) return "";
    const read = reads.find((candidate) => candidate.node === child);
    if (read?.chain === "key") return '"Enter"';
    if (read?.chain === "shiftKey" || read?.chain === "nativeEvent.isComposing") return "false";
    return isJsx(child) ? convertJsx(child, context, false) : null;
  });
  return `{() => ${body}}`;
}

const MAPPED_RENAMES = [["className", "class"], ["data-testid", "testID"], ["onClick", "onPress"], ["aria-label", "accessibilityLabel"], ["aria-pressed", "pressed"], ["delayDuration", "delay"]];

function mappedAttributes(attributes, tag, target, context) {
  const out = [];
  const props = target.props;
  for (const attribute of attributes) {
    if (attribute.kind === SyntaxKind.JsxSpreadAttribute) {
      context.issues.push({ level: "error", what: `<${tag} ${source(context.text, attribute)}>: spread props on a mapped component` });
      continue;
    }
    const name = source(context.text, attribute.name);
    const expression = attributeValue(attribute, context);
    if (name === "key") {
      out.push(`key=${expression ? (expression.kind === SyntaxKind.StringLiteral ? source(context.text, expression) : `{${convertExpression(expression, context)}}`) : "{true}"}`);
      continue;
    }
    if (name === "type" && expression?.kind === SyntaxKind.StringLiteral && (expression.text === "button" || expression.text === "submit")) continue;
    const special = target.rename?.[name];
    if (special?.adapt && expression) {
      const adapted = adaptHandler(special.adapt, name, expression, context);
      if (adapted !== null) out.push(`${special.to}=${adapted}`);
      continue;
    }
    if (special?.classes && expression) {
      const classes = translateClassExpression(expression, context);
      out.push(/^"[^"\\]*"$/.test(classes) ? `${special.to}=${classes}` : `${special.to}={${classes}}`);
      continue;
    }
    if (special && !special.text && expression) {
      out.push(`${special.to}=${expression.kind === SyntaxKind.StringLiteral ? source(context.text, expression) : `{${convertExpression(expression, context)}}`}`);
      continue;
    }
    if (special && expression) {
      context.needs.elements.add("Text");
      const value = expression.kind === SyntaxKind.StringLiteral ? source(context.text, expression) : `{${convertExpression(expression, context)}}`;
      out.push(special.text ? `${special.to}={<Text>${value}</Text>}` : `${special.to}=${value}`);
      continue;
    }
    const renamed = MAPPED_RENAMES.find(([from, to]) => from === name && props.has(to))?.[1] ?? name;
    const member = props.get(renamed);
    if (!member && MAPPED_DROPPED.has(name)) {
      context.issues.push({ level: "note", what: `<${tag} ${name}> dropped: ${MAPPED_DROPPED.get(name)}` });
      continue;
    }
    if (!member) {
      context.issues.push({ level: "error", what: `<${tag} ${name}=…>: ${target.name} in ${target.module} has no prop ${renamed}` });
      continue;
    }
    if (name === "className") {
      const classes = translateClassExpression(expression, context);
      out.push(/^"[^"\\]*"$/.test(classes) ? `class=${classes}` : `class={${classes}}`);
      continue;
    }
    if (expression?.kind === SyntaxKind.StringLiteral) {
      const allowed = literalValues(member, target.files);
      if (allowed && !allowed.has(expression.text)) context.issues.push({ level: "error", what: `<${tag} ${name}="${expression.text}">: ${target.name}'s ${renamed} takes ${[...allowed].join(" | ")}` });
      out.push(`${renamed}=${source(context.text, expression)}`);
      continue;
    }
    const handler = expression && EVENTS.has(name) ? rewriteHandler(name, expression, context, "view") : null;
    out.push(handler ? `${renamed}=${handler}` : expression ? `${renamed}={${convertExpression(expression, context)}}` : renamed);
  }
  return out;
}

function convertTooltip(node, tag, target, context) {
  const parts = jsxChildren(node).filter((child) => child.kind !== SyntaxKind.JsxText || source(context.text, child).trim());
  const trigger = parts.find((child) => (child.kind === SyntaxKind.JsxElement || child.kind === SyntaxKind.JsxSelfClosingElement) && tagOf(child, context) === "TooltipTrigger");
  const content = parts.find((child) => (child.kind === SyntaxKind.JsxElement || child.kind === SyntaxKind.JsxSelfClosingElement) && context.mapped?.get(tagOf(child, context))?.name === "TooltipContent");
  if (!trigger || !content || parts.length !== 2) {
    context.issues.push({ level: "error", what: `<${tag}> is not a TooltipTrigger with one TooltipContent` });
    return "";
  }
  const triggerAttributes = attributesOf(trigger).filter((attribute) => !(attribute.kind === SyntaxKind.JsxAttribute && source(context.text, attribute.name) === "asChild"));
  if (triggerAttributes.length > 0) context.issues.push({ level: "error", what: `<TooltipTrigger> props other than asChild (${triggerAttributes.map((attribute) => source(context.text, attribute)).join(" ")})` });
  const attributes = [...mappedAttributes(attributesOf(node), tag, target, context), ...mappedAttributes(attributesOf(content), "TooltipContent", target, context)];
  const body = textOnly(content, context) ? [`<Text>${convertChildren(content, context, true).map((child) => child.code).join("")}</Text>`] : joinChildren(convertChildren(content, context, false), true, context);
  if (textOnly(content, context)) context.needs.elements.add("Text");
  const contentCode = body.length === 1 ? body[0] : layout("", [], body).replace(/<\/>$/, "</>");
  const inner = joinChildren(convertChildren(trigger, context, false), true, context);
  const rootAttributes = context.rootAt === context.jsxDepth && target.props.has("triggerTestID") ? ["triggerTestID={props.testID}"] : [];
  if (rootAttributes.length > 0) context.rootAt = null;
  return layout(target.name, [...rootAttributes, ...attributes, `content={${contentCode}}`], inner);
}

function convertMapped(node, tag, target, context) {
  if (target.name === null) {
    context.issues.push({ level: "note", what: `<${tag}> dropped: ${target.reason}` });
    return context.jsxDepth > 1 ? "{null}" : "null";
  }
  if (!target.props) {
    context.issues.push({ level: "error", what: `<${tag}>: the codemod cannot read the props of ${target.name} in ${target.module}` });
    return "";
  }
  if (target.name === "Tooltip" && target.module === "src/ui/tooltip.tsx") return convertTooltip(node, tag, target, context);
  const attributes = mappedAttributes(attributesOf(node), tag, target, context);
  const kids = jsxChildren(node).filter((child) => child.kind !== SyntaxKind.JsxText || source(context.text, child).trim());
  let children = [];
  if (kids.length > 0) {
    if (textOnly(node, context) && target.props.has("label") && !attributes.some((attribute) => attribute.startsWith("label="))) attributes.push(`label=${textValue(node, context)}`);
    else if (target.props.has("children")) children = joinChildren(convertChildren(node, context, false), true, context);
    else context.issues.push({ level: "error", what: `<${tag}> has children, and ${target.name} takes none` });
  }
  const rootID = target.props.has("triggerTestID") ? "triggerTestID" : "testID";
  if (context.rootAt === context.jsxDepth && target.props.has(rootID) && !attributes.some((attribute) => attribute.startsWith(`${rootID}=`))) {
    context.rootAt = null;
    attributes.unshift(`${rootID}={props.testID}`);
  }
  return layout(target.name, attributes, children);
}

export function convertJsx(node, context, inText) {
  const root = context.rootTestID === true && !(context.jsxDepth > 0);
  context.jsxDepth = (context.jsxDepth ?? 0) + 1;
  if (root) context.rootAt = context.jsxDepth;
  try {
    return convertJsxInner(node, context, inText);
  } finally {
    if (root) context.rootAt = null;
    context.jsxDepth -= 1;
  }
}

export function indentOf(text, node) {
  const at = start(text, node);
  const lineStart = text.lastIndexOf("\n", at - 1) + 1;
  return /^[ \t]*/.exec(text.slice(lineStart, at))[0].length;
}

function convertJsxInner(node, context, inText) {
  if (node.kind === SyntaxKind.JsxFragment) {
    const atRoot = context.rootAt === context.jsxDepth;
    if (atRoot) context.rootAt = null;
    const children = joinChildren(convertChildren(node, context, inText), !inText, context);
    if (atRoot && children.length === 1 && /^<\w/.test(children[0])) {
      context.fragmentRoot = true;
      return children[0].replace(/^<(\w+)/, "<$1 testID={props.testID}");
    }
    if (atRoot) {
      context.fragmentRoot = "row";
      context.issues.push({ level: "note", what: "the component returns a fragment of several parts: its fixtures wrap it in a row that carries the state's test id" });
    }
    return layout("", [], children).replace(/^< ?\/>$/, "<></>").replace(/<\/>$/, "</>");
  }
  const tag = tagOf(node, context);
  if (tag === "Icon")
    return convertIcon(node, context);
  if (/^[A-Z]/.test(tag) || tag.includes(".")) {
    if (context.localComponents.has(tag)) {
      const attributes = attributesOf(node).map((attribute) => {
        if (attribute.kind !== SyntaxKind.JsxAttribute)
          return source(context.text, attribute);
        const name = source(context.text, attribute.name);
        const expression = attributeValue(attribute, context);
        const value = expression ? expression.kind === SyntaxKind.StringLiteral ? source(context.text, expression) : `{${name === "className" ? translateClassExpression(expression, context) : convertExpression(expression, context)}}` : "";
        return `${name === "className" ? "class" : name}${value ? `=${value}` : ""}`;
      });
      return layout(tag, attributes, joinChildren(convertChildren(node, context, inText), false, context));
    }
    const target = context.mapped?.get(tag);
    if (target) return convertMapped(node, tag, target, context);
    context.issues.push({ level: "error", what: `component <${tag}> has no NSH mapping yet` });
    return "";
  }
  const kindOfElement = elementKind(node, context);
  if (tag === "button") {
    const attributes = convertAttributes(node, context, "button");
    return element("View", ['role="button"', ...attributes], joinChildren(convertChildren(node, context, false), true, context), context);
  }
  if (tag === "img")
    return element("Image", convertAttributes(node, context, "image"), [], context);
  if (kindOfElement === "other") {
    context.issues.push({ level: "error", what: `<${tag}> has no NSH counterpart the codemod knows (${kind(node)})` });
    return "";
  }
  const textish = kindOfElement === "text" ? isTextish(node, context) : false;
  const allText = jsxChildren(node).length > 0 && jsxChildren(node).every((child) => isTextish(child, context));
  if (tag === "pre")
    context.issues.push({ level: "note", what: "<pre> became a Text: NSH keeps its line breaks; check whitespace" });
  if (inText || textish || allText && !LAYOUT_CLASS.test(classOf(node, context))) {
    return element("Text", convertAttributes(node, context, "text"), joinChildren(convertChildren(node, context, true), false, context), context);
  }
  const attributes = convertAttributes(node, context, "view");
  const outer = context.flexParent;
  context.flexParent = LAYOUT_CLASS.test(classOf(node, context));
  try {
    return element("View", attributes, joinChildren(convertChildren(node, context, false), true, context), context);
  } finally {
    context.flexParent = outer;
  }
}
export function readExportedConstants(file) {
  const constants = new Map;
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return constants;
  }
  for (const match of text.matchAll(/export const ([A-Z][A-Z0-9_]*)\s*=\s*(['"`])([^'"`$]*)\2/g))
    constants.set(match[1], match[3]);
  return constants;
}
export function resolveModule(fromFile, specifier, uiSource) {
  const base = specifier.startsWith("@/") ? path.join(uiSource, specifier.slice(2)) : specifier.startsWith(".") ? path.resolve(path.dirname(fromFile), specifier) : null;
  if (!base)
    return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, path.join(base, "index.ts"), path.join(base, "index.tsx")]) {
    try {
      readFileSync(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
}
