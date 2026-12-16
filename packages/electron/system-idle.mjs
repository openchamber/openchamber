const DEFAULT_SYSTEM_IDLE_THRESHOLD_SECONDS = 60;

const IDLE_STATES = new Set(['active', 'idle', 'locked', 'unknown']);

export const readSystemIdleState = (powerMonitor) => {
  try {
    const state = powerMonitor?.getSystemIdleState?.(DEFAULT_SYSTEM_IDLE_THRESHOLD_SECONDS);
    const known = IDLE_STATES.has(state) ? state : 'unknown';
    return { state: known, active: known === 'active' };
  } catch {
    return { state: 'unknown', active: false };
  }
};

export const attachSystemIdleMonitor = ({ powerMonitor, emitToAllWindows, onSuspend, onResume }) => {
  if (!(powerMonitor?.on instanceof Function)) return;

  powerMonitor.on('suspend', () => {
    emitToAllWindows('openchamber:system-idle-state', { state: 'locked', active: false, reason: 'suspend' });
    onSuspend?.();
  });
  powerMonitor.on('resume', () => {
    emitToAllWindows('openchamber:system-resume', { timestamp: Date.now() });
    emitToAllWindows('openchamber:system-idle-state', { ...readSystemIdleState(powerMonitor), reason: 'resume' });
    onResume?.();
  });
  powerMonitor.on('lock-screen', () => {
    emitToAllWindows('openchamber:system-idle-state', { state: 'locked', active: false, reason: 'lock-screen' });
  });
  powerMonitor.on('unlock-screen', () => {
    emitToAllWindows('openchamber:system-idle-state', { state: 'active', active: true, reason: 'unlock-screen' });
  });
};
