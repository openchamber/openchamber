import * as vscode from 'vscode';

const defaults = { apiUrl: '', opencodeBinary: '', useSharedOpenCodeService: false };
type MachineSettingKey = keyof typeof defaults;

type MachineSettingLevels = {
  globalLocalValue?: unknown;
  globalRemoteValue?: unknown;
  workspaceValue?: unknown;
};

function comesOnlyFromLocalUserSettings(levels: MachineSettingLevels | undefined): boolean {
  return levels?.globalLocalValue !== undefined
    && levels.globalRemoteValue === undefined
    && levels.workspaceValue === undefined;
}

export function readMachineSetting<Key extends MachineSettingKey>(key: Key): (typeof defaults)[Key] {
  const config = vscode.workspace.getConfiguration('openchamber');
  if (vscode.env.remoteName) {
    const levels: MachineSettingLevels | undefined = config.inspect(key);
    if (comesOnlyFromLocalUserSettings(levels)) {
      return defaults[key];
    }
  }
  return config.get<(typeof defaults)[Key]>(key) ?? defaults[key];
}
