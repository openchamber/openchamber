import { cva } from 'class-variance-authority';

import './control-states.css';

const NEUTRAL_FOCUS = 'oc-control-focus outline-none';

export const dropdownTriggerVariants = cva(
  [
    'flex items-center justify-between gap-1.5 rounded-md border-0 text-foreground shadow-none',
    'bg-[color-mix(in_srgb,var(--foreground)_6%,transparent)] dark:bg-[color-mix(in_srgb,var(--foreground)_7%,transparent)]',
    'hover:bg-[color-mix(in_srgb,var(--foreground)_9%,transparent)] dark:hover:bg-[color-mix(in_srgb,var(--foreground)_10%,transparent)]',
    'data-[popup-open]:bg-[color-mix(in_srgb,var(--foreground)_11%,transparent)] dark:data-[popup-open]:bg-[color-mix(in_srgb,var(--foreground)_12%,transparent)]',
    'typography-ui-label whitespace-nowrap text-start transition-colors duration-150',
    NEUTRAL_FOCUS,
    'aria-invalid:outline-solid aria-invalid:outline-1 aria-invalid:-outline-offset-1 aria-invalid:outline-[var(--status-error)]',
    'forced-colors:outline-solid forced-colors:outline-1 forced-colors:-outline-offset-1',
    'disabled:cursor-not-allowed disabled:opacity-50',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='text-'])]:text-muted-foreground",
  ].join(' '),
  {
    variants: {
      size: {
        default: "h-7 min-h-7 px-2.5 [&_svg:not([class*='size-'])]:size-4",
        mobile: "h-8 min-h-8 px-3 [&_svg:not([class*='size-'])]:size-4",
        touch: "h-11 min-h-11 px-3 [&_svg:not([class*='size-'])]:size-4",
      },
    },
    defaultVariants: {
      size: 'default',
    },
  },
);

export const INLINE_DROPDOWN_TRIGGER_CLASS = `inline-grid h-8 w-max max-w-full min-w-0 grid-flow-col auto-cols-max items-center rounded-md border-0 bg-transparent dark:bg-transparent shadow-none select-none [&_.text-muted-foreground]:transition-colors enabled:hover:[&_.text-muted-foreground]:text-foreground data-[popup-open]:[&_.text-muted-foreground]:text-foreground ${NEUTRAL_FOCUS}`;
