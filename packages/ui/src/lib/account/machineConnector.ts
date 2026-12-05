import type { MachineConnector } from '@/lib/account/machineConnectFlow';
import { isDesktopShell } from '@/lib/desktop';
import { connectDesktopAccountMachine } from '@/lib/desktopHostActions';

export const machineConnector = (): MachineConnector | null => (isDesktopShell() ? connectDesktopAccountMachine : null);
