import React from 'react';
import { Button, ButtonFeedback } from './button';
import { Card, CardContent, CardHeader, CardTitle } from './card';
import { copyTextToClipboard } from '@/lib/clipboard';
import { useI18n } from '@/lib/i18n';
import { DisclosureSummary } from '@/components/ui/disclosure-summary';
import { Icon } from "@/components/icon/Icon";

interface ErrorBoundaryState {
  hasError: boolean;
  error?: Error;
  errorInfo?: React.ErrorInfo;
  copied?: boolean;
}

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode;
}

interface ErrorBoundaryStrings {
  unknownError: string;
  title: string;
  description: string;
  detailsSummary: string;
  componentStackLabel: string;
  tryAgain: string;
  copied: string;
  copy: string;
}

interface InnerErrorBoundaryProps extends ErrorBoundaryProps {
  strings: ErrorBoundaryStrings;
}

class InnerErrorBoundary extends React.Component<InnerErrorBoundaryProps, ErrorBoundaryState> {
  copiedTimer: number | undefined;

  constructor(props: InnerErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    this.setState({ error, errorInfo, copied: false });

    console.error('Error caught by boundary:', error, errorInfo);
  }

  componentWillUnmount() {
    window.clearTimeout(this.copiedTimer);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: undefined, errorInfo: undefined });
  };

  handleCopy = async () => {
    const { strings } = this.props;
    const errorText = this.state.error ? String(this.state.error) : strings.unknownError;
    const stack = this.state.error?.stack ? `\n\nStack:\n${this.state.error.stack}` : '';
    const componentStack = this.state.errorInfo?.componentStack ? `\n\n${strings.componentStackLabel}${this.state.errorInfo.componentStack}` : '';
    const payload = `${errorText}${stack}${componentStack}`;

    const result = await copyTextToClipboard(payload);
    if (result.ok) {
      this.setState({ copied: true });
      window.clearTimeout(this.copiedTimer);
      this.copiedTimer = window.setTimeout(() => {
        this.setState((prev) => (prev.copied ? { copied: false } : null));
      }, 1500);
    }
  };

  render() {
    const { strings } = this.props;

    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="p-4 flex items-center justify-center min-h-screen">
          <Card className="w-full max-w-md">
            <CardHeader className="text-center">
              <CardTitle className="flex items-center justify-center gap-2">
                <Icon name="error-warning" className="h-5 w-5 text-[var(--status-error)]" />
                {strings.title}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground text-center">
                {strings.description}
              </p>

              {this.state.error && (
                <details className="oc-tile rounded-md p-3 font-mono text-xs">
                  <DisclosureSummary className="text-muted-foreground transition-colors hover:text-foreground">{strings.detailsSummary}</DisclosureSummary>
                  <pre dir="ltr" className="mt-2 max-h-48 overflow-auto">
                    {this.state.error.toString()}
                    {this.state.errorInfo?.componentStack ? `\n\n${strings.componentStackLabel}${this.state.errorInfo.componentStack}` : ''}
                  </pre>
                </details>
              )}

              <div className="flex gap-2">
                <Button onClick={this.handleReset} variant="outline" className="flex-1">
                  <Icon name="restart" className="size-4" />
                  {strings.tryAgain}
                </Button>
                <Button onClick={this.handleCopy} variant="outline" className="flex-1">
                  <ButtonFeedback state={this.state.copied ? 'success' : null}>{strings.copy}</ButtonFeedback>
                </Button>
                <span role="status" className="sr-only">{this.state.copied ? strings.copied : null}</span>
              </div>
            </CardContent>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}

export const ErrorBoundary: React.FC<ErrorBoundaryProps> = ({ children, fallback }) => {
  const { t } = useI18n();

  const strings: ErrorBoundaryStrings = React.useMemo(() => ({
    unknownError: t('errorBoundary.state.unknownError'),
    title: t('errorBoundary.title'),
    description: t('errorBoundary.description'),
    detailsSummary: t('errorBoundary.actions.errorDetails'),
    componentStackLabel: t('errorBoundary.state.componentStackLabel'),
    tryAgain: t('errorBoundary.actions.tryAgain'),
    copied: t('errorBoundary.actions.copied'),
    copy: t('errorBoundary.actions.copy'),
  }), [t]);

  return (
    <InnerErrorBoundary fallback={fallback} strings={strings}>
      {children}
    </InnerErrorBoundary>
  );
};
