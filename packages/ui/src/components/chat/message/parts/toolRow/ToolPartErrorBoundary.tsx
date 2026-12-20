import React from 'react';
import { cn } from '@/lib/utils';
import { getToolIcon } from '../toolPresentation';
import { TOOL_PART_ERROR_CLASS, TOOL_ROW_TITLE_CLASS, TOOL_ROW_DESCRIPTION_CLASS, TOOL_ERROR_ICON_STYLE, TOOL_ERROR_TITLE_STYLE } from './toolRowStyles';

type ToolPartErrorState = { hasError: boolean; error?: Error };

export class ToolPartErrorBoundary extends React.Component<{
    children: React.ReactNode;
    displayName: string;
    errorLabel: string;
    resetKey: unknown;
    toolName: string;
    onFailureChange?: (failed: boolean) => void;
    renderFallback?: (content: React.ReactNode) => React.ReactNode;
}, ToolPartErrorState> {
    state: ToolPartErrorState = { hasError: false };

    static getDerivedStateFromError(error: Error): ToolPartErrorState {
        return { hasError: true, error };
    }

    componentDidMount() {
        if (this.state.hasError) this.props.onFailureChange?.(true);
    }

    componentDidUpdate(prevProps: { resetKey: unknown }, prevState: ToolPartErrorState) {
        if (this.state.hasError !== prevState.hasError) this.props.onFailureChange?.(this.state.hasError);
        if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
            this.setState({ hasError: false, error: undefined });
        }
    }

    componentDidCatch(error: Error) {
        if (process.env.NODE_ENV === 'development') {
            console.warn('Tool part failed to render; showing safe fallback.', error);
        }
    }

    render() {
        if (!this.state.hasError) {
            return this.props.children;
        }

        const message = this.state.error?.message;
        const content = (
            <>
                <div className="h-3.5 w-3.5 flex-shrink-0" style={TOOL_ERROR_ICON_STYLE}>
                    {getToolIcon(this.props.toolName)}
                </div>
                <span className={cn(TOOL_ROW_TITLE_CLASS, 'flex-shrink-0')} style={TOOL_ERROR_TITLE_STYLE}>
                    {this.props.displayName}
                </span>
                {message ? (
                    <span className={cn(TOOL_ROW_DESCRIPTION_CLASS, 'min-w-0 truncate')} style={{ color: 'var(--tools-description)' }} title={message}>
                        {this.props.errorLabel}: {message}
                    </span>
                ) : null}
            </>
        );
        return this.props.renderFallback
            ? this.props.renderFallback(content)
            : <div className={TOOL_PART_ERROR_CLASS}>{content}</div>;
    }
}
