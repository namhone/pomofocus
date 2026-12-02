import React from 'react';
import { Minus, Plus } from 'lucide-react';

export interface MobileStepperRowProps {
  label: string;
  subtitle?: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  testId?: string;
  id?: string;
  onChange: (val: number) => void;
}

/**
 * MobileStepperRow Primitive (Liquid Zen Architecture v7.0)
 *
 * - Exact 56px height (h-14 / 56px), horizontal flex layout (flex items-center justify-between px-4).
 * - Left side: Category Icon pill (emerald/zinc styling), label text, and current value.
 * - Right side: Flex-locked pill container (bg-zinc-800/80 border border-white/10 rounded-2xl flex items-center p-1 gap-1).
 * - Buttons (− and +): Strict 48x48dp touch target minimum complying with Fitts's Law.
 * - Direct tap to type: Tapping the number opens numeric inputMode for precision entry.
 * - Upper/lower bounds clamping (defaults: min 1, max 120, step 1).
 * - Accessibility: role="spinbutton", aria-valuenow, aria-valuemin, aria-valuemax, aria-label.
 */
export const MobileStepperRow: React.FC<MobileStepperRowProps> = ({
  label,
  subtitle,
  value,
  min = 1,
  max = 120,
  step = 1,
  unit,
  icon,
  disabled = false,
  testId,
  id,
  onChange,
}) => {
  const effectiveTestId = testId || (id ? `mobile-stepper-${id}` : 'mobile-stepper-row');

  // Direction awareness for 120Hz rolling digit morph
  const [animDirection, setAnimDirection] = React.useState<'up' | 'down' | null>(null);
  const [isEditing, setIsEditing] = React.useState(false);
  const [tempValue, setTempValue] = React.useState(String(value));
  const prevValueRef = React.useRef(value);

  React.useEffect(() => {
    if (value > prevValueRef.current) {
      setAnimDirection('up');
    } else if (value < prevValueRef.current) {
      setAnimDirection('down');
    }
    prevValueRef.current = value;
    setTempValue(String(value));
  }, [value]);

  const handleCommitValue = () => {
    setIsEditing(false);
    const parsed = parseInt(tempValue, 10);
    if (!isNaN(parsed)) {
      const clamped = Math.max(min, Math.min(max, parsed));
      onChange(clamped);
    } else {
      setTempValue(String(value));
    }
  };

  // Safe Haptic feedback (10ms)
  const triggerHaptic = () => {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(10);
      } catch {}
    }
  };

  const handleDecrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled || value <= min) return;
    triggerHaptic();
    const nextVal = Math.max(min, value - step);
    onChange(nextVal);
  };

  const handleIncrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (disabled || value >= max) return;
    triggerHaptic();
    const nextVal = Math.min(max, value + step);
    onChange(nextVal);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'Down') {
      e.preventDefault();
      if (value > min) {
        triggerHaptic();
        onChange(Math.max(min, value - step));
      }
    } else if (e.key === 'ArrowUp' || e.key === 'Up') {
      e.preventDefault();
      if (value < max) {
        triggerHaptic();
        onChange(Math.min(max, value + step));
      }
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (value !== min) triggerHaptic();
      onChange(min);
    } else if (e.key === 'End') {
      e.preventDefault();
      if (value !== max) triggerHaptic();
      onChange(max);
    }
  };

  const isMinReached = value <= min;
  const isMaxReached = value >= max;

  return (
    <div
      role="spinbutton"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-disabled={disabled}
      data-testid={effectiveTestId}
      onKeyDown={handleKeyDown}
      className={`min-h-[56px] w-full flex items-center justify-between gap-2 px-3 py-2.5 bg-zinc-900/60 backdrop-blur-md rounded-2xl border border-white/5 select-none transition-opacity ${
        disabled ? 'opacity-50' : 'hover:border-white/10'
      }`}
    >
      {/* Left side: Category Icon pill, label/subtitle, stacked value + unit with 120Hz rolling digit morph */}
      <div className="flex items-center gap-2 min-w-0 flex-1">
        {icon && (
          <div className="w-7 h-7 rounded-xl bg-zinc-800/80 border border-white/10 flex items-center justify-center text-zinc-300 shrink-0">
            {icon}
          </div>
        )}
        <div className="flex items-center justify-between gap-1.5 min-w-0 flex-1">
          <div className="min-w-0 flex-1 flex flex-col justify-center">
            <span className="text-[13px] font-medium text-zinc-200 whitespace-normal break-words leading-snug">{label}</span>
            {subtitle ? (
              <span
                data-testid={`${effectiveTestId}-subtitle`}
                className="text-[10.5px] tracking-[-0.01em] text-zinc-400 whitespace-normal break-words leading-snug mt-0.5"
              >
                {subtitle}
              </span>
            ) : null}
          </div>
          <span className="inline-flex flex-col items-center justify-center shrink-0 overflow-hidden min-w-[28px] leading-none">
            {isEditing ? (
              <input
                type="number"
                inputMode="numeric"
                autoFocus
                min={min}
                max={max}
                value={tempValue}
                onChange={(e) => setTempValue(e.target.value)}
                onBlur={handleCommitValue}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                  if (e.key === 'Enter') handleCommitValue();
                  if (e.key === 'Escape') {
                    setIsEditing(false);
                    setTempValue(String(value));
                  }
                }}
                className="w-11 text-center bg-zinc-800 border border-white/20 rounded-md text-[14px] font-bold font-mono text-white p-0.5 focus:outline-none"
              />
            ) : (
              <span
                key={value}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!disabled) setIsEditing(true);
                }}
                title="Bấm để nhập số trực tiếp"
                className={`text-[15px] font-bold font-mono text-white tabular-nums leading-none cursor-pointer ${
                  animDirection === 'up'
                    ? 'animate-rolling-up'
                    : animDirection === 'down'
                    ? 'animate-rolling-down'
                    : ''
                }`}
              >
                {value}
              </span>
            )}
            {unit ? <span className="text-[9.5px] font-normal text-zinc-400 leading-none mt-0.5">{unit}</span> : null}
          </span>
        </div>
      </div>

      {/* Right side: Flex-locked pill container with 48x48dp Fitts's Law touch target buttons */}
      <div
        className="bg-zinc-800/80 border border-white/10 rounded-2xl flex items-center p-0.5 gap-0.5 shrink-0 flex-nowrap"
      >
        {/* Decrement Button (−) */}
        <button
          type="button"
          data-testid="mobile-stepper-btn-minus"
          onClick={handleDecrement}
          disabled={disabled || isMinReached}
          aria-label={`Giảm ${label}`}
          className="w-12 h-12 min-w-[48px] min-h-[48px] shrink-0 flex items-center justify-center rounded-xl bg-zinc-700/50 hover:bg-zinc-700 active:scale-95 text-white font-bold select-none transition-all disabled:opacity-40 disabled:pointer-events-none disabled:active:scale-100 touch-manipulation cursor-pointer"
        >
          <Minus className="w-4 h-4 stroke-[1.5]" aria-hidden="true" />
          <span className="sr-only">−</span>
        </button>

        {/* Increment Button (+) */}
        <button
          type="button"
          data-testid="mobile-stepper-btn-plus"
          onClick={handleIncrement}
          disabled={disabled || isMaxReached}
          aria-label={`Tăng ${label}`}
          className="w-12 h-12 min-w-[48px] min-h-[48px] shrink-0 flex items-center justify-center rounded-xl bg-zinc-700/50 hover:bg-zinc-700 active:scale-95 text-white font-bold select-none transition-all disabled:opacity-40 disabled:pointer-events-none disabled:active:scale-100 touch-manipulation cursor-pointer"
        >
          <Plus className="w-4 h-4 stroke-[1.5]" aria-hidden="true" />
          <span className="sr-only">+</span>
        </button>
      </div>
    </div>
  );
};

export default MobileStepperRow;
