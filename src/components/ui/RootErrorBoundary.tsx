// Root React ErrorBoundary + global crash recovery so LiteCord NEVER freezes on a blank black screen.
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Copy, RotateCw, Trash2, AlertTriangle } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
  copied: boolean;
}

const LAST_CRASH_KEY = 'litecord.lastCrash.v1';

export function recordCrashSummary(source: string, message: string) {
  try {
    const clean = `${source}: ${String(message || 'Unknown error').slice(0, 600)}`;
    localStorage.setItem(LAST_CRASH_KEY, JSON.stringify({ at: new Date().toISOString(), clean }));
  } catch {}
}

export class RootErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '', copied: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return {
      hasError: true,
      message: error?.message || 'An unexpected UI error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    recordCrashSummary(
      'render',
      `${error?.message || 'Error'} | ${(info?.componentStack || '').trim().slice(0, 220)}`,
    );
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetAndReload = () => {
    try {
      for (const k of Object.keys(localStorage)) {
        if (k.startsWith('litecord.') || k.startsWith('lc.')) {
          localStorage.removeItem(k);
        }
      }
      sessionStorage.clear();
    } catch {}
    window.location.reload();
  };

  private handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(this.state.message || 'LiteCord render error');
      this.setState({ copied: true });
      window.setTimeout(() => this.setState({ copied: false }), 2000);
    } catch {}
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="w-screen h-screen flex items-center justify-center p-6 select-none"
        style={{ backgroundColor: '#111317', color: '#F1F3F6' }}
      >
        <div
          className="w-full max-w-[440px] rounded-[14px] p-6 space-y-4"
          style={{
            backgroundColor: '#1E2028',
            border: '1px solid rgba(255,255,255,0.10)',
            boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
          }}
        >
          <div className="flex items-start gap-3">
            <div
              className="w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0"
              style={{ backgroundColor: 'rgba(218,55,60,0.16)', color: '#F28B8B' }}
            >
              <AlertTriangle size={20} strokeWidth={1.75} />
            </div>
            <div className="min-w-0 space-y-1">
              <h1 className="text-[16px] font-semibold">LiteCord recovered from a display error</h1>
              <p className="text-[12.5px] leading-relaxed" style={{ color: '#9CA3B2' }}>
                Instead of staying on a black screen, LiteCord caught the problem safely. Reload to continue right where you left off.
              </p>
            </div>
          </div>

          <pre
            className="selectable text-[11.5px] p-3 rounded-[8px] overflow-x-auto whitespace-pre-wrap break-words max-h-28"
            style={{
              backgroundColor: '#111317',
              border: '1px solid rgba(255,255,255,0.08)',
              color: '#9CA3B2',
              fontFamily: 'Consolas, monospace',
            }}
          >
            {this.state.message}
          </pre>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={this.handleResetAndReload}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: '#262933',
                  border: '1px solid rgba(255,255,255,0.10)',
                  color: '#F28B8B',
                }}
              >
                <Trash2 size={14} strokeWidth={1.75} />
                Reset UI &amp; Reload
              </button>
              <button
                type="button"
                onClick={() => void this.handleCopy()}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-[8px] text-[12px] font-medium cursor-pointer"
                style={{
                  backgroundColor: '#262933',
                  border: '1px solid rgba(255,255,255,0.10)',
                  color: '#9CA3B2',
                }}
              >
                <Copy size={14} strokeWidth={1.75} />
                {this.state.copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-[8px] text-[13px] font-semibold text-white cursor-pointer"
              style={{ backgroundColor: '#4F7DF3' }}
            >
              <RotateCw size={14} strokeWidth={1.75} />
              Reload App
            </button>
          </div>
        </div>
      </div>
    );
  }
}
