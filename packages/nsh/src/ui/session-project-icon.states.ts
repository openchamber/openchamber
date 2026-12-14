export const iconHome = "/Users/me";
export const iconMachineId = "a1b2c3d4e5f6";
export const iconCheckout = `/nodes/${iconMachineId}/home/me/app`;
export const iconProjects = {
  checkout: `${iconHome}/app-alt`,
  folder: `${iconHome}/notes`,
  colored: `${iconHome}/studio`,
  image: `${iconHome}/openchamber`,
  failed: `${iconHome}/camera`,
};

export const sessionProjectIconStates = [
  { id: "session-project-icon-chat", directory: `${iconHome}/.config/openchamber/chats/session-1` },
  { id: "session-project-icon-unknown-machine", directory: "/nodes/112233445566/home/me/app/src" },
  { id: "session-project-icon-remote-checkout", directory: `${iconCheckout}/src` },
  { id: "session-project-icon-folder", directory: iconProjects.folder },
  { id: "session-project-icon-colored", directory: `${iconProjects.colored}/src` },
  { id: "session-project-icon-image", directory: iconProjects.image },
  { id: "session-project-icon-failed", directory: iconProjects.failed },
  { id: "session-project-icon-no-directory", directory: null },
] as const;
