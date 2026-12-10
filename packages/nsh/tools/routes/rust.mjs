import { readFileSync, writeFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('./routes.manifest.json', import.meta.url), 'utf8'));
const output = new URL('../../ext/openchamber-native/src/routes/generated.rs', import.meta.url);
const definitions = new Map();
const references = new Map();
const keywords = new Set('as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while async await dyn abstract become box do final macro override priv typeof unsized virtual yield try gen'.split(' '));
const value = 'serde_json::Value';

function words(input) {
  return input.replace(/([a-z0-9])([A-Z])/g, '$1 $2').match(/[a-zA-Z0-9]+/g) ?? [];
}

function typeName(input) {
  const name = words(input).map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join('');
  return /^[A-Za-z]/.test(name) ? name : `Field${name}`;
}

function fieldsName(input, used) {
  const wordsName = words(input).map((word) => word.toLowerCase()).join('_');
  let name = /^[a-z]/.test(wordsName) ? wordsName : `field_${wordsName}`;
  if (keywords.has(name)) name = `${name}_`;
  const base = name;
  for (let ordinal = 2; used.has(name); ordinal += 1) name = `${base}_${ordinal}`;
  used.add(name);
  return name;
}

function rustString(input) {
  return JSON.stringify(input).replaceAll('\\u0000', '\\u{0}');
}

function dereference(ref, name) {
  if (ref.endsWith('/JsonValue') || ref.endsWith('/Json')) return value;
  const appPrefix = '#/defs/';
  const openCodePrefix = '#/components/schemas/';
  const target = ref.startsWith(appPrefix)
    ? manifest.defs[ref.slice(appPrefix.length)]
    : ref.startsWith(openCodePrefix)
      ? manifest.components.schemas[ref.slice(openCodePrefix.length)]
      : undefined;
  if (!target) throw new Error(`Missing schema ${ref} at ${name}`);
  if (references.has(ref)) return `Box<${references.get(ref)}>`;
  const refName = `${name}Ref`;
  references.set(ref, refName);
  const resolved = rustType(target, refName);
  if (resolved !== refName) definitions.set(refName, `pub type ${refName} = ${resolved};`);
  return `Box<${refName}>`;
}

function rustStruct(schema, name) {
  const used = new Set();
  const props = Object.entries(schema.properties ?? {}).sort(([a], [b]) => a.localeCompare(b, 'en'));
  const required = new Set(schema.required ?? []);
  const fields = props.map(([key, property]) => {
    const ident = fieldsName(key, used);
    const field = rustType(property, `${name}${typeName(ident)}`);
    const rename = ident === key ? '' : `    #[serde(rename = ${rustString(key)})]\n`;
    const optional = !required.has(key);
    const type = optional ? `Option<${field}>` : field;
    const presence = optional
      ? '    #[serde(default, deserialize_with = "super::present", skip_serializing_if = "Option::is_none")]\n'
      : field.startsWith('Option<')
        ? '    #[serde(deserialize_with = "serde::Deserialize::deserialize")]\n'
        : '';
    return `${rename}${presence}    pub ${ident}: ${type},`;
  });
  if (schema.additionalProperties && schema.additionalProperties !== false) {
    const nameOfExtras = fieldsName('additional_properties', used);
    const type = rustType(schema.additionalProperties, `${name}AdditionalProperty`);
    fields.push(`    #[serde(flatten)]\n    pub ${nameOfExtras}: std::collections::BTreeMap<String, ${type}>,`);
  }
  definitions.set(name, `#[derive(Debug, Clone, PartialEq, serde::Deserialize, serde::Serialize)]\npub struct ${name} {\n${fields.join('\n')}\n}`);
  return name;
}

function rustType(schema, name) {
  if (Object(schema) !== schema) return value;
  if (schema.$ref) return dereference(schema.$ref, name);
  if ('const' in schema) {
    const literal = schema.const;
    if (String(literal) === literal) return 'String';
    if (literal === true || literal === false) return 'bool';
    return Number.isFinite(literal) ? 'f64' : value;
  }
  const union = schema.anyOf ?? schema.oneOf;
  if (union) {
    const present = union.filter((part) => !part['x-undefined'] && part.type !== 'null');
    if (present.length === 1 && present.length !== union.length) {
      const parsed = rustType(present[0], `${name}Present`);
      return union.some((part) => part.type === 'null') ? `Option<${parsed}>` : parsed;
    }
    if (present.length && present.every((part) => String(part.const) === part.const) && present.length === union.length) {
      const variants = new Set();
      const declarations = present.map((part) => {
        const stem = typeName(part.const);
        let variant = stem === 'Self' ? 'SelfValue' : stem;
        for (let ordinal = 2; variants.has(variant); ordinal += 1) variant = `${stem}${ordinal}`;
        variants.add(variant);
        return `    #[serde(rename = ${rustString(part.const)})]\n    ${variant},`;
      });
      definitions.set(name, `#[derive(Debug, Clone, PartialEq, serde::Deserialize, serde::Serialize)]\npub enum ${name} {\n${declarations.join('\n')}\n}`);
      return name;
    }
    return value;
  }
  if (schema.type === 'array') {
    return schema.prefixItems
      ? `(${schema.prefixItems.map((part, index) => rustType(part, `${name}Item${index}`)).join(', ')},)`
      : `Vec<${rustType(schema.items, `${name}Item`)}>`;
  }
  if (schema.type === 'object') {
    return Object.keys(schema.properties ?? {}).length
      ? rustStruct(schema, name)
      : `std::collections::BTreeMap<String, ${rustType(schema.additionalProperties, `${name}Value`)}>`;
  }
  return { string: 'String', boolean: 'bool', integer: 'i64', number: 'f64', null: '()' }[schema.type] ?? value;
}

const methods = [];
const decoders = [];
const replayRoutes = [];
const names = new Set();
for (const route of manifest.routes) {
  const { method, path, name, body, response } = route;
  if (names.has(name)) throw new Error(`Duplicate generated method: ${name}`);
  names.add(name);
  if (method === 'WS' || path === '/api/openchamber/events' || body.kind === 'binary' || body.kind === 'multipart') continue;
  const type = typeName(name);
  const result = `${type}Response`;
  const resultType = response.kind === 'binary' ? 'Vec<u8>' : response.kind === 'text' ? 'String' : rustType(response.schema, result);
  if (resultType !== result) definitions.set(result, `pub type ${result} = ${resultType};`);
  const request = `${type}Request`;
  const includesBody = body.kind !== 'none' && !method.startsWith('GET');
  if (includesBody) {
    const requestType = rustType(body.schema, request);
    if (requestType !== request) definitions.set(request, `pub type ${request} = ${requestType};`);
  }
  const pathParams = route.params.map((param) => `(${rustString(param)}, &str)`);
  const params = pathParams.length ? `params: [&str; ${pathParams.length}], ` : '';
  const bindings = route.params.map((param, index) => `(${rustString(param)}, params[${index}])`).join(', ');
  const arg = includesBody ? `, body: Option<&${request}>` : '';
  const bodySource = includesBody ? 'body.map(serde_json::to_value).transpose()?' : 'None';
  const verb = method.split('@')[0];
  const call = response.kind === 'binary' && verb === 'GET'
    ? 'self.bytes(&path)'
    : response.kind === 'text' && verb === 'GET'
      ? 'self.text(&path)'
      : `self.json(${rustString(verb)}, &path, ${bodySource})`;
  methods.push(`    pub fn ${name}(&self, ${params}query: &Query${arg}) -> Result<${result}, Error> {\n        let path = route_path(${rustString(path)}, &[${bindings}], query)?;\n        ${call}\n    }`);
  if (response.kind === 'json') {
    const key = rustString(`${method} ${path}`);
    replayRoutes.push(`    ${key},`);
    decoders.push(`        ${key} => round_trip::<${result}>(wire),`);
  }
}

const decoder = `#[cfg(test)]
pub(super) const REPLAY_ROUTES: &[&str] = &[
${replayRoutes.join('\n')}
];

#[cfg(test)]
pub(super) fn replay_response(route: &str, wire: serde_json::Value) -> Option<serde_json::Result<serde_json::Value>> {
    fn round_trip<T: serde::de::DeserializeOwned + serde::Serialize>(value: serde_json::Value) -> serde_json::Result<serde_json::Value> {
        serde_json::from_value::<T>(value).and_then(serde_json::to_value)
    }
    Some(match route {
${decoders.join('\n')}
        _ => return None,
    })
}`;
const source = `// Generated by tools/routes/rust.mjs. Do not edit by hand.\n#![allow(dead_code)]\n\nuse super::{route_path, Client, Error, Query};\n\n${[...definitions.values()].join('\n\n')}\n\nimpl Client {\n${methods.join('\n\n')}\n}\n\n${decoder}\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(output, 'utf8') !== source) throw new Error('Rust routes are out of date');
} else {
  writeFileSync(output, source);
}
console.log(`${methods.length} generated HTTP methods; ${manifest.routes.length - methods.length} requirements need streaming or binary writes`);
