export const UI_PASSWORD_VARIABLES = ['OPENCHAMBER_UI_PASSWORD', 'OPENCHAMBER_UI_PASSWORD_FILE'];

export function isUiPasswordVariable(name: string) {
  return UI_PASSWORD_VARIABLES.includes(name.toUpperCase());
}

export function stripUiPasswordEnv(env: NodeJS.ProcessEnv) {
  Object.keys(env).filter(isUiPasswordVariable).forEach(name => { delete env[name]; });
}
