import React, { Component } from 'react';
import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@databricks/appkit-ui/react';

interface Props {
  children: ReactNode;
  /**
   * When this value changes, the boundary clears a caught error and re-renders
   * its children. Pass the current route (e.g. location.pathname) so navigating
   * away from a page that errored automatically recovers instead of leaving the
   * whole app stuck on the error screen.
   */
  resetKey?: unknown;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: React.ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error);
    console.error('Error details:', errorInfo);
    this.setState({
      error,
      errorInfo,
    });
  }

  componentDidUpdate(prevProps: Props) {
    // Recover on navigation (or any resetKey change) so a transient error on one
    // page doesn't leave the entire console stuck until a manual reload.
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null, errorInfo: null });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-background p-4">
          <Card className="max-w-2xl mx-auto mt-8">
            <CardHeader>
              <CardTitle className="text-destructive">Application Error</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div>
                  <h3 className="font-semibold mb-2">Error Message:</h3>
                  <pre className="bg-muted p-3 rounded text-sm overflow-auto">{this.state.error?.toString()}</pre>
                </div>
                {this.state.errorInfo && (
                  <div>
                    <h3 className="font-semibold mb-2">Component Stack:</h3>
                    <pre className="bg-muted p-3 rounded text-sm overflow-auto">
                      {this.state.errorInfo.componentStack}
                    </pre>
                  </div>
                )}
                {this.state.error?.stack && (
                  <div>
                    <h3 className="font-semibold mb-2">Stack Trace:</h3>
                    <pre className="bg-muted p-3 rounded text-sm overflow-auto max-h-96">{this.state.error.stack}</pre>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}
