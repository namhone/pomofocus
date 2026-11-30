import React from 'react';

export interface LiquidSliderProps {
  id?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  disabled?: boolean;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  ariaLabel?: string;
  testId?: string;
  compact?: boolean;
}

/**
 * Thanh trượt chuẩn Apple Liquid Glass / iOS Control Center:
 * Track bo tròn mảnh, dải tiến trình Cool-Slate #60A5FA, thumb tròn tinh tế, vùng chạm >= 44px trên cảm ứng.
 */
export const LiquidSlider: React.FC<LiquidSliderProps> = ({
  id,
  min,
  max,
  step = 1,
  value,
  disabled = false,
  onChange,
  ariaLabel,
  testId,
  compact = false,
}) => {
  const span = max - min;
  const pct = span > 0 ? Math.max(0, Math.min(100, ((value - min) / span) * 100)) : 0;

  return (
    <div
      className={`relative w-full flex items-center select-none ${
        compact ? 'min-h-[30px]' : 'min-h-[44px]'
      } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      {/* Visual Track */}
      <div className="relative w-full h-2 rounded-full bg-white/10 border border-white/[0.08] overflow-hidden shadow-inner pointer-events-none">
        <div
          className="h-full rounded-full transition-[width] duration-75"
          style={{
            width: `${pct}%`,
            background: disabled
              ? 'rgba(161, 161, 170, 0.45)'
              : 'linear-gradient(90deg, rgba(96, 165, 250, 0.85) 0%, #60A5FA 100%)',
          }}
        />
      </div>

      {/* Visual Thumb */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full bg-white shadow-[0_2px_8px_rgba(0,0,0,0.45)] transition-transform duration-100 ${
          disabled ? 'ring-1 ring-white/20 scale-90' : 'ring-2 ring-[#60A5FA]/50'
        }`}
        style={{ left: `${pct}%` }}
      />

      {/* Accessible Native Range Input Overlay (transparent track/thumb so Liquid Glass track shows through) */}
      <input
        id={id}
        type="range"
        data-testid={testId}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={onChange}
        aria-label={ariaLabel}
        className={`absolute inset-0 w-full h-[3px] my-auto appearance-none bg-transparent m-0 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:bg-transparent [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-transparent ${
          disabled ? 'opacity-30 cursor-not-allowed' : 'opacity-100 cursor-pointer'
        }`}
      />
    </div>
  );
};
