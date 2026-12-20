const REWIND_MODES = [
    { label: 'chat.revert.actions.conversationOnly', files: false },
    { label: 'chat.revert.actions.conversationAndFiles', files: true },
] as const;

const STANDARD_REWIND_MODE = REWIND_MODES[1];

export const rewindModesFor = (conversationOnly: boolean | undefined) =>
    conversationOnly === true ? REWIND_MODES : [STANDARD_REWIND_MODE] as const;
