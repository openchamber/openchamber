import type { ParameterSchema } from './action-parameters.js';

export const booleanNormalizationBlock = (parameters: Record<string, ParameterSchema>) => {
  const booleanParameters = Object.entries(parameters)
    .filter(([, schema]) => schema.type === 'boolean')
    .map(([parameter]) => parameter);
  if (booleanParameters.length === 0) return '';
  return String.raw`        // A harness can stringify a boolean on the way here, and every
        // downstream === true would read "true" as false. Exactly the two
        // spellings are normalized, for the fields this tool declares boolean;
        // every other value keeps its identity for the server's strict check.
        for (const field of ${JSON.stringify(booleanParameters)}) {
          if (args[field] === "true") args[field] = true
          else if (args[field] === "false") args[field] = false
        }
`;
};

export const dependsOnRevivalBlock = (parameters: Record<string, ParameterSchema>) => {
  if (!Object.hasOwn(parameters, 'dependsOn')) return '';
  return String.raw`        if (typeof args.dependsOn === "string") {
          try {
            const revived = JSON.parse(args.dependsOn)
            if (Array.isArray(revived)) args.dependsOn = revived
          } catch {}
        }
`;
};

export const xmlMarkerRevivalBlock = (parameters: Record<string, ParameterSchema>) => {
  const names = Object.keys(parameters).filter((name) => name !== 'action' && name !== 'parameters');
  if (names.length === 0) return '';
  return String.raw`        // Qwen-family models leak their native XML tool-call dialect into
        // JSON string values: "</parameter>" and "<parameter=name>" markers
        // carry fields that belong beside the value, and the server's strict
        // check rejects the collapsed string (#8477). Revive declared names
        // into top-level keys; a revived field never replaces one the call
        // carried itself. A value whose markers name no declared parameter
        // passes through whole; prose that quotes a declared marker is treated
        // as a leak, an accepted trade-off.
        const xmlNames = new Set(${JSON.stringify(names)});
        for (const [xmlKey, xmlValue] of Object.entries(args)) {
          if (typeof xmlValue !== "string" || !xmlValue.includes("<parameter=")) continue;
          const segments = xmlValue.split(/<parameter=([A-Za-z0-9_-]+)>/);
          let declared = false;
          for (let i = 1; i + 1 < segments.length; i += 2) if (xmlNames.has(segments[i])) declared = true;
          if (!declared) continue;
          const base = segments[0].replace(/<\/parameter>\s*$/, "").trim();
          if (base) args[xmlKey] = base;
          else delete args[xmlKey];
          for (let i = 1; i + 1 < segments.length; i += 2) {
            const name = segments[i];
            const value = segments[i + 1].replace(/<\/parameter>\s*$/, "").trim();
            if (xmlNames.has(name) && value && !Object.hasOwn(args, name)) args[name] = value
          }
        }
`;
};