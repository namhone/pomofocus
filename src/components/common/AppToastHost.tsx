import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { AppToastItem, dismissAppToast, subscribeAppToasts } from '../../utils/appToast';

const ICON_BY_VARIANT = {
  info: <Info size={16} className="text-[#60A5FA] shrink-0" aria-hidden="true" />,
  success: <CheckCircle2 size={16} className="text-emerald-400 shrink-0" aria-hidden="true" />,
  warning: <AlertCircle size={16} className="text-amber-400 shrink-0" aria-hidden="true" />,
  error: <AlertCircle size={16} className="text-rose-400 shrink-0" aria-hidden="true" />
};

const BORDER_BY_VARIANT = {
  info: 'border-white/15',
  success: 'border-emerald-500/30',
  warning: 'border-amber-500/30',
  error: 'border-rose-500/[0.35]'
};

export const AppToastHost: React.FC = () => {
  const [items, setItems] = useState<AppToastItem[]>([]);

  useEffect(() => subscribeAppToasts(setItems), []);

  if (items.length === 0) return null;

  return (
    <div
      data-testid="app-toast-host"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] flex flex-col gap-2 w-[calc(100%-24px)] max-w-md pointer-events-none"
    >
      {items.map((item) => (
        <div
          key={item.id}
          role={item.variant === 'error' ? 'alert' : 'status'}
          aria-live={item.variant === 'error' ? 'assertive' : 'polite'}
          className={`pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#101319]/95 backdrop-blur-xl border ${BORDER_BY_VARIANT[item.variant]} text-[#ECEFF4] text-xs leading-relaxed shadow-[0_12px_36px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.06)] animate-in fade-in slide-in-from-top-2 duration-150`}
        >
          <span className="mt-0.5">{ICON_BY_VARIANT[item.variant]}</span>
          <span className="flex-1 min-w-0 break-words">{item.message}</span>
          <button
            type="button"
            aria-label="Đóng thông báo"
            onClick={() => dismissAppToast(item.id)}
            className="shrink-0 -m-1 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
};
