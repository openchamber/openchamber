import { runBackgroundNetworkTask } from '@/lib/background-network';
import { openCodeTrustRefusalDirectory, requestOpenCodeTrust } from '@/lib/opencodeTrust';
import { runtimeFetch } from '@/lib/runtime-fetch';

export const requestSessionProjectRegistration = async (
  sessionId: string,
  directory: string,
  isCurrent: () => boolean,
  wantsPrompt: () => boolean,
) => {
  const register = () => runBackgroundNetworkTask(() => isCurrent() ? runtimeFetch('/api/projects/session-directory', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, directory }),
  }) : Promise.resolve(null));
  const response = await register();
  if (!response) return null;
  const refused = await openCodeTrustRefusalDirectory(response);
  if (!refused) return response;
  const deliberate = wantsPrompt();
  if (!await requestOpenCodeTrust(refused, { deliberate, wantsPrompt, background: !deliberate, throwOnError: true, isCurrent })) return null;
  return register();
};
