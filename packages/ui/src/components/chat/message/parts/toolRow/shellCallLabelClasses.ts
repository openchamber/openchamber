const CLOSED = {
    label: 'flex h-[1lh] min-w-0 flex-wrap items-center gap-x-2 overflow-clip',
    title: 'min-w-0 max-w-full truncate oc-ui-start-align',
};

const OPEN = {
    label: 'flex min-w-0',
    title: 'min-w-0 whitespace-normal break-words oc-ui-start-align',
};

export const shellCallLabelClasses = (open: boolean) => (open ? OPEN : CLOSED);

export const SHELL_LABEL_COMMAND_CLASS = 'min-w-24 flex-1 basis-0 truncate oc-ui-start-align';

export const shellCallTooltip = (title: string, command: string): string => `${title}\n${command}`;

export const SHELL_DESCRIBED_NAME_CLASS = 'max-sm:hidden';
