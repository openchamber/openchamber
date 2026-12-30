import { bareActionAliases } from '../openchamber-control/actions.js';

export interface ActionDefinition {
  action: string;
  description: string;
}

const reviveActionFields = String.raw`        if (typeof args.action === "string" && args.action.trim().startsWith("{")) {
          try {
            const revived = JSON.parse(args.action)
            if (revived !== null && typeof revived === "object" && !Array.isArray(revived)) {
              const { action: _revivedAction, parameters: revivedParameters, ...revivedFields } = revived
              const nested = revivedParameters !== null && typeof revivedParameters === "object" && !Array.isArray(revivedParameters) ? revivedParameters : {}
              for (const [field, value] of Object.entries({ ...revivedFields, ...nested })) {
                if (!Object.hasOwn(args, field)) args[field] = value
              }
            }
          } catch {}
        }
`;

export const multiActionSchema = (definitions: readonly ActionDefinition[], fallback?: { action: string; aliases: string[] }) => {
  const actions = definitions.map((entry) => entry.action);
  const aliases = bareActionAliases(actions);
  const property = {
    type: 'string' as const,
    description: `OpenChamber action to perform (${definitions.map((entry) => `${entry.action}: ${entry.description}`).join('; ')})`,
  };
  return {
    property: fallback ? property : { ...property, enum: [...actions, ...Object.keys(aliases)] },
    required: fallback ? [] : ['action'],
    normalize: (fallback ? `${reviveActionFields}        if (!args.action || (typeof args.action === "string" && args.action.startsWith("{"))) args.action = parameters?.action ?? ${JSON.stringify(fallback.action)}
        if (${JSON.stringify(fallback.aliases)}.includes(args.action)) args.action = ${JSON.stringify(fallback.action)}
` : '') + String.raw`        const actionAliases = ${JSON.stringify(aliases)}
        if (Object.hasOwn(actionAliases, args.action)) args.action = actionAliases[args.action]
`,
  };
};

export const singleActionSchema = (definition: ActionDefinition) => ({
  property: { type: 'string', description: `${definition.action}: ${definition.description}` },
  required: [],
  normalize: `${reviveActionFields}        args.action = ${JSON.stringify(definition.action)}
`,
});
