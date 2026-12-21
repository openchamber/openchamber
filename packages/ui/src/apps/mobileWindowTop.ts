import { cn } from '@/lib/utils';

type ShellColumns = {
  sidebar: { open: boolean; isResizing: boolean };
  workspace: { open: boolean; asPanel: boolean; isResizing: boolean; inPlace: boolean };
};

const SLIDE_CLASS = 'transition-[translate] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none';

export const shellColumnClasses = ({ sidebar, workspace }: ShellColumns) => ({
  sidebar: cn(
    'oc-window-top oc-window-top-no-end flex h-full shrink-0 flex-col border-e border-edge bg-background',
    SLIDE_CLASS,
    sidebar.isResizing && 'pointer-events-none',
    !sidebar.open && 'pointer-events-none select-none',
  ),
  header: cn(
    'oc-window-top contents',
    sidebar.open && 'oc-window-top-no-start',
    workspace.open && 'oc-window-top-no-end',
  ),
  workspace: cn(
    'flex h-full min-h-0 shrink-0 flex-col',
    SLIDE_CLASS,
    workspace.asPanel && 'oc-window-top oc-window-top-no-start border-s border-edge bg-background',
    workspace.isResizing && 'pointer-events-none',
    !workspace.inPlace && 'pointer-events-none select-none',
  ),
});
