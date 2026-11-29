import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Home, ChevronDown, ChevronUp, Copy, Check } from 'lucide-react';
import { PomoFocusLogo } from './PomoFocusLogo';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  showDetails: boolean;
  copied: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    showDetails: false,
    copied: false
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[PomoFocus Global Error Boundary Caught]:', error, errorInfo);
    this.setState({ errorInfo });
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetToApp = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    window.location.href = '/app';
  };

  private toggleDetails = () => {
    this.setState((prev) => ({ showDetails: !prev.showDetails }));
  };

  private handleCopyDetails = async () => {
    const errorText = `PomoFocus Error Report:\n${this.state.error?.toString()}\n\nComponent Stack:\n${this.state.errorInfo?.componentStack || 'N/A'}`;
    try {
      await navigator.clipboard.writeText(errorText);
      this.setState({ copied: true });
      setTimeout(() => this.setState({ copied: false }), 2000);
    } catch (e) {
      console.error('Failed to copy error details:', e);
    }
  };

  public render() {
    if (this.state.hasError) {
      const { error, errorInfo, showDetails, copied } = this.state;

      return (
        <div
          data-testid="error-boundary-fallback"
          style={{
            paddingTop: 'max(16px, env(safe-area-inset-top))',
            paddingBottom: 'max(16px, env(safe-area-inset-bottom))',
          }}
          className="fixed inset-0 z-[100] min-h-screen w-full bg-[#0F1115] text-[#ECEFF4] flex flex-col justify-between px-4 sm:px-6 select-none font-sans overflow-y-auto antialiased"
        >
          {/* Header tối giản */}
          <header className="relative z-10 flex items-center justify-start max-w-lg mx-auto w-full pt-2">
            <PomoFocusLogo size={22} showWordmark={true} wordmarkClassName="text-xs font-bold text-[#ECEFF4] tracking-tight" />
          </header>

          {/* Hộp thông báo trung tâm */}
          <main className="relative z-10 flex-1 flex items-center justify-center py-6">
            <div className="max-w-lg w-full p-6 sm:p-8 rounded-3xl border border-[#2A303C] bg-[#171A21]/95 backdrop-blur-2xl text-center shadow-2xl space-y-5">
              <div className="space-y-3">
                <div className="w-12 h-12 mx-auto rounded-2xl bg-[#1F242D] border border-[#2A303C] text-[#93C5FD] flex items-center justify-center">
                  <AlertTriangle size={24} />
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1F242D] border border-[#2A303C] text-[#A1A9B8] text-xs font-medium">
                  <span>Phút nghỉ ngắn ngoài dự kiến</span>
                </div>
              </div>

              <div className="space-y-2">
                <h1 className="text-xl sm:text-2xl font-bold text-[#ECEFF4] tracking-tight">
                  Không gian học tập đang tạm dừng
                </h1>
                <p className="text-xs sm:text-sm text-[#A1A9B8] leading-relaxed max-w-md mx-auto">
                  Ứng dụng vừa gặp trục trặc nhỏ. Dữ liệu học tập và AI Credits của bạn vẫn được giữ an toàn.
                </p>
              </div>

              {/* Nút hành động */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  data-testid="error-boundary-reload-btn"
                  onClick={this.handleReload}
                  className="w-full sm:flex-1 min-h-[44px] py-2.5 px-5 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs sm:text-sm transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                >
                  <RotateCcw size={15} className="shrink-0" />
                  <span>Khởi động lại không gian</span>
                </button>

                <button
                  type="button"
                  data-testid="error-boundary-home-btn"
                  onClick={this.handleResetToApp}
                  className="w-full sm:flex-1 min-h-[44px] py-2.5 px-5 rounded-xl bg-[#1F242D] border border-[#5F697A] hover:bg-[#29303D] text-[#ECEFF4] font-semibold text-xs sm:text-sm transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer active:scale-95"
                >
                  <Home size={15} className="shrink-0" />
                  <span>Về bàn học cá nhân</span>
                </button>
              </div>

              {/* Chi tiết kỹ thuật thu gọn mặc định */}
              <div className="pt-2 border-t border-[#2A303C] text-left">
                <button
                  type="button"
                  data-testid="error-toggle-details-btn"
                  aria-expanded={showDetails}
                  onClick={this.toggleDetails}
                  className="w-full min-h-[44px] flex items-center justify-between text-xs text-[#A1A9B8] hover:text-[#ECEFF4] transition py-1 cursor-pointer"
                >
                  <span>Chi tiết kỹ thuật</span>
                  {showDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>

                {showDetails && (
                  <div className="mt-2 p-3 rounded-xl bg-[#0F1115] border border-[#2A303C] text-[11px] font-mono text-[#A1A9B8] space-y-2 select-text">
                    <div className="flex items-center justify-between text-[#A1A9B8] pb-1 border-b border-[#2A303C]">
                      <span>Lỗi: {error?.name || 'Error'}</span>
                      <button
                        type="button"
                        onClick={this.handleCopyDetails}
                        className="min-h-[36px] flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#1F242D] hover:bg-[#29303D] text-[#ECEFF4] text-[11px] transition cursor-pointer"
                      >
                        {copied ? <Check size={12} className="text-[#34D399]" /> : <Copy size={12} />}
                        <span>{copied ? 'Đã sao chép' : 'Sao chép'}</span>
                      </button>
                    </div>

                    <p className="text-[#F87171] break-words font-medium">
                      {error?.message || 'Không có thông báo lỗi cụ thể.'}
                    </p>

                    {errorInfo?.componentStack && (
                      <pre className="text-[10px] text-[#7A8291] overflow-x-auto max-h-32 p-2 bg-[#171A21] rounded-lg border border-[#2A303C] leading-tight">
                        {errorInfo.componentStack}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            </div>
          </main>
        </div>
      );
    }

    return this.props.children;
  }
}
