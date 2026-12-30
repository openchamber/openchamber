import { bareActionAliases } from '../openchamber-control/actions.js';

export const CONTROL_TOOL_DESCRIPTION = "OpenChamber projects, sessions and worktrees. One action per call; projectId or directory scope it, default this session's directory. "
  + "Delegate with outcome and authority. Smaller pieces go to the subagent tool. A dispatch returns at once. Use returnResult for a reply from someone else’s session. Leads read lead.board and wake once per assignment unless wakeOnDone:false. Other owners can defer reports with watch.start. "
  + "Use a worktree when requested or to prevent independent edits overwriting each other. Say when you create one. session.moveToWorktree takes this session and carry files to a new branch from the default branch. "
  + "This tool cannot delete sessions or worktrees.";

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
    property: fallbackAction || actions.includes('session.create') ? property : { ...property, enum: names },
    required: fallbackAction ? [] : ['action'],
    normalize: chooseAction + String.raw`        const actionAliases = ${JSON.stringify(aliases)}
        if (Object.hasOwn(actionAliases, args.action)) args.action = actionAliases[args.action]
${actions.includes('session.status') ? `        if (args.action === "status" && args.sessionId) args.action = "session.status"` : ''}
`,
  };
};

export const singleActionSchema = (definition: ActionDefinition) => ({
  property: { type: 'string', description: `${definition.action}: ${definition.description}` },
  required: [],
  normalize: `${reviveActionFields}        args.action = ${JSON.stringify(definition.action)}
`,
});
