import { z } from 'zod';
import { binding } from '../../native.js';
import { helperParts, moduleParts, setupParts } from '../../permission-plugin-parts.js';
import { policyFilePaths, readEnterprisePolicy } from '../enterprise-mode.js';
import { jsonObjectSchema } from '../routing/safety-action.js';
import type * as API from '../../../contracts/lib/permission-auto-accept/hook.js';

const route = '/api/openchamber/permission-evaluate';
const name = 'openchamber-permission-hook';
const render = binding<(parts: string[], fields: (string | number | readonly string[])[], encode: boolean[]) => string>('account.permissionSource');
export const createPermissionHookPluginHelpers: typeof API.createPermissionHookPluginHelpers = (files = policyFilePaths()) =>
  render(helperParts, [route, 6000, files], [true, false, true]);
export const createPermissionHookSetupCode: typeof API.createPermissionHookSetupCode = ({ callbackExpr, isActiveExpr = 'true' }) =>
  render(setupParts, [isActiveExpr, callbackExpr], [false, false]);
export const materializePermissionHookPlugin: typeof API.materializePermissionHookPlugin = async ({
  fsPromises, path, instanceDir, readPolicy = readEnterprisePolicy, limitFiles = policyFilePaths(),
}) => {
  const dir = path.join(instanceDir, 'permission-hook', name);
  const policy = path.join(dir, 'broken-policy.json');
  const manifest = { name, version: '0.0.0', private: true, type: 'module', exports: { '.': './index.js' } };
  await fsPromises.mkdir(dir, { recursive: true });
  await fsPromises.writeFile(path.join(dir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  await fsPromises.writeFile(policy, `${JSON.stringify(readPolicy().policyError ? { permissionModes: ['ask'] } : {})}\n`, { mode: 0o600 });
  const source = render(moduleParts, [
    createPermissionHookPluginHelpers([...limitFiles, policy]), name,
    createPermissionHookSetupCode({ callbackExpr: 'permissionCallback()' }),
  ], [false, true, false]);
  await fsPromises.writeFile(path.join(dir, 'index.js'), source, { mode: 0o600 });
  return dir;
};
const id = z.string().min(1);
export const permissionHookEventSchema: typeof API.permissionHookEventSchema = z.object({
  sessionID: id, agent: z.string().optional(), action: id, resources: z.array(z.string()), metadata: jsonObjectSchema.optional(),
  source: z.object({ type: z.string(), messageID: id, id }).optional(), effect: z.enum(['allow', 'ask']),
});
export const registerPermissionEvaluateRoute: typeof API.registerPermissionEvaluateRoute = (app, express, { authorizeRequest, evaluate }) => {
  app.post(route, express.json({ limit: '2mb' }), async (req, res) => {
    if (!authorizeRequest(req)) return res.status(401).json({ error: 'Unauthorized' });
    const parsed = permissionHookEventSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid permission event' });
    if (parsed.data.effect === 'allow') return res.json({ effect: 'allow' });
    try { return res.json(await evaluate(parsed.data)); }
    catch { return res.json({ effect: 'ask' }); }
  });
};
