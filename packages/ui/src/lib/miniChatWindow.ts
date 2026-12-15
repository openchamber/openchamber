let miniChatWindow = false;

export const markMiniChatWindow = (): void => {
  miniChatWindow = true;
};

export const resetMiniChatWindowForTests = (): void => {
  miniChatWindow = false;
};

export const isMiniChatWindow = (): boolean => miniChatWindow;
