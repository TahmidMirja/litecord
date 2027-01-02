// Lightweight per-view React Error Boundary so one view crash can NEVER freeze LiteCord.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { recordCrashSummary } from './RootErrorBoundary';

interface Props {
  name: string;
  children: ReactNode;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ViewErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Unexpected view error.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    recordCrashSummary(
      `view:${this.props.name}`,
      `${error?.message || 'Error'} | ${(info?.componentStack || '').trim().slice(0, 180)}`,
    );
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex-1 flex items-center justify-center p-6 min-w-0 min-h-0">
        <div
          className="w-full max-w-[380px] rounded-[12px] p-5 space-y-3 text-center"
          style={{
            backgroundColor: 'var(--surface-1)',
            border: '1px solid var(--border-default)',
          }}
        >
          <div
            className="mx-auto w-9 h-9 rounded-[9px] flex items-center justify-center"
            style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: '#F28B8B' }}
          >
            <AlertTriangle size={18} strokeWidth={1.75} />
          </div>
          <div className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {this.props.name} hit a temporary error
          </div>
          <div className="text-[12px] break-words" style={{ color: 'var(--text-muted)' }}>
            {this.state.message}
          </div>
          <button
            type="button"
            onClick={this.handleRetry}
            className="lc-press inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[7px] text-[12.5px] font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-ink)' }}
          >
            <RotateCw size={13} strokeWidth={1.75} />
            Retry {this.props.name}
          </button>
        </div>
      </div>
    );
  }
}
