export const UI_PASSWORD_VARIABLES = ['OPENCHAMBER_UI_PASSWORD', 'OPENCHAMBER_UI_PASSWORD_FILE'];

export const isUiPasswordVariable = (name: string) => UI_PASSWORD_VARIABLES.includes(name.toUpperCase());

export function stripUiPasswordEnv(env: NodeJS.ProcessEnv) {
  for (const name of Object.keys(env)) {
    if (isUiPasswordVariable(name)) delete env[name];
  }
}
