import { bareActionAliases } from '../openchamber-control/actions.js';

export interface ActionDefinition {
  action: string;
  description: string;
}

const reviveActionFields = String.raw`        let revivedAction
        if (typeof args.action === "string" && args.action.trim().startsWith("{")) {
          try {
            const revived = JSON.parse(args.action)
            if (revived !== null && typeof revived === "object" && !Array.isArray(revived)) {
              const { action: innerAction, parameters: revivedParameters, ...revivedFields } = revived
              const nested = revivedParameters !== null && typeof revivedParameters === "object" && !Array.isArray(revivedParameters) ? revivedParameters : {}
              revivedAction = innerAction ?? nested.action
              for (const [field, value] of Object.entries({ ...revivedFields, ...nested })) {
                if (!Object.hasOwn(args, field)) args[field] = value
              }
            }
          } catch {}
        }
`;

export const multiActionSchema = (definitions: readonly ActionDefinition[], fallbackAction?: string) => {
  const actions = definitions.map((entry) => entry.action);
  const aliases = bareActionAliases(actions);
  const names = [...actions, ...Object.keys(aliases)];
  const property = {
    type: 'string' as const,
    description: `OpenChamber action to perform (${definitions.map((entry) => `${entry.action}: ${entry.description}`).join('; ')})`,
  };
  const chooseAction = fallbackAction ? `${reviveActionFields}        args.action = [args.action, revivedAction, parameters?.action].find((name) => ${JSON.stringify(names)}.includes(name)) ?? ${JSON.stringify(fallbackAction)}
` : '';
  return {
    property: fallbackAction ? property : { ...property, enum: names },
    required: fallbackAction ? [] : ['action'],
    normalize: chooseAction + String.raw`        const actionAliases = ${JSON.stringify(aliases)}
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
