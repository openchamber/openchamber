import type { MachineConnector } from '@/hooks/useAccountMachineConnect';
import { isDesktopShell } from '@/lib/desktop';
import { connectDesktopAccountMachine } from '@/lib/desktopHostActions';

export const machineConnector = (): MachineConnector | null => (isDesktopShell() ? connectDesktopAccountMachine : null);
