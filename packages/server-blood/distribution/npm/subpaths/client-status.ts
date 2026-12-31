import { binding } from './native.js';
import { isPersonAccountDeviceKind } from './lib/client-auth/hub-clients.js';
import type * as Remote from '../contracts/lib/client-auth/remote-clients.js';

const active = binding<typeof Remote.isActiveClient>('account.activeClient');
const machine = binding<(client: Parameters<typeof Remote.isAccountMachineIdentity>[0],
  person: typeof isPersonAccountDeviceKind) => boolean>('account.machineClient');
export const isActiveClient: typeof Remote.isActiveClient = (client, now = Date.now()) => active(client, now);
export const isAccountMachineIdentity: typeof Remote.isAccountMachineIdentity = client => machine(client, isPersonAccountDeviceKind);
