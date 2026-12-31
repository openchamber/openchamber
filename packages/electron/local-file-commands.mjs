const COMMANDS = new Set(['desktop_open_path', 'desktop_reveal_path', 'desktop_open_file_in_app']);

export const isLocalFileCommand = (command) => COMMANDS.has(command);

export const requireLocalFileWindow = (window, isLocalBootWindow) => {
  const runtime = window?.__ocRuntimeKey;
  if (!window || window.__ocPrivateRelay || !(runtime ? runtime === 'local' : isLocalBootWindow(window))) {
    throw new Error('Local desktop window required');
  }
};
