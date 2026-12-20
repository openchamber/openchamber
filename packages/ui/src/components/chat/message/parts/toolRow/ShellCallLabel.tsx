import React from 'react';
import { Text } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import { SHELL_LABEL_COMMAND_CLASS, shellCallLabelClasses, shellCallTooltip } from './shellCallLabelClasses';

export function ShellCallLabel({ title, command, tooltip, open, animate = false, className, titleClassName, titleStyle, commandClassName, children }: {
    title: string;
    command: string;
    tooltip?: boolean;
    open: boolean;
    animate?: boolean;
    className?: string;
    titleClassName?: string;
    titleStyle?: React.CSSProperties;
    commandClassName?: string;
    children?: React.ReactNode;
}) {
    const classes = shellCallLabelClasses(open);
    const variant = animate ? 'generate-effect' : 'static';
    return (
        <span className={cn(classes.label, className)} title={tooltip ? shellCallTooltip(title, command) : undefined}>
            <Text variant={variant} dir="auto" className={cn(classes.title, titleClassName)} style={titleStyle}>{title}</Text>
            {open ? null : (
                <>
                    {' '}
                    <Text variant={variant} dir="ltr" className={cn(SHELL_LABEL_COMMAND_CLASS, commandClassName)}>{children ?? command}</Text>
                </>
            )}
        </span>
    );
}
