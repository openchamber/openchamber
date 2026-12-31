import { binding } from '../../native.js';
import { squadActions } from '../pools/actions.js';
import { SCHEDULE_PARAMETER_NAMES } from './schedule-parameters.js';
import type * as API from '../../../contracts/lib/agent-tool/action-parameters.js';
import type { JsonValue } from '../shared/json-values.js';
export type * from '../../../contracts/lib/agent-tool/action-parameters.js';

const catalog = binding<(squads: typeof squadActions, schedule: string[]) => {
  link: typeof API.LINK_PARAMETER;
  params: typeof API.ACTION_PARAMETER_NAMES;
  secret: typeof API.SECRET_RUN_FIELDS;
}>('core.parameterNames');
export const { link: LINK_PARAMETER, params: ACTION_PARAMETER_NAMES, secret: SECRET_RUN_FIELDS } =
  catalog(squadActions, SCHEDULE_PARAMETER_NAMES);
export const agentOnlyUsageError: typeof API.agentOnlyUsageError = binding<typeof API.agentOnlyUsageError>('core.agentUsage');
function parse(value: string): JsonValue | undefined {
  try { return JSON.parse(value); } catch { return undefined; }
}
type Validate = typeof API.unknownParameterError;
const validate = binding<(...args: [...Parameters<Validate>, typeof parse]) => string | null>('core.unknownField');
export const unknownParameterError: Validate = (input, names, schemas, action, guards, placeholders = []) =>
  validate(input, names, schemas, action, guards, placeholders, parse);
