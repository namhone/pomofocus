import React, { useState } from 'react';
import { liquidPointerProps } from '../../utils/liquidPointer';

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
 * Thanh trượt chuẩn Apple WWDC25 Liquid Glass:
 * Khi chạm/kéo, nút trượt nhấc lên và biến thành thấu kính thủy tinh trong suốt
 * để nhìn xuyên dải tiến trình bên dưới; thả ra co đàn hồi mượt mà.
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
  const [isLifted, setIsLifted] = useState(false);
  const span = max - min;
  const pct = span > 0 ? Math.max(0, Math.min(100, ((value - min) / span) * 100)) : 0;

  return (
    <div
      className={`relative w-full flex items-center select-none ${
        compact ? 'min-h-[32px]' : 'min-h-[44px]'
      } ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
      {...liquidPointerProps}
    >
      {/* Visual Track */}
      <div
        className={`relative w-full rounded-full bg-white/[0.12] border border-white/[0.10] overflow-hidden shadow-inner pointer-events-none transition-[height,box-shadow] duration-200 ease-[cubic-bezier(0.22,1.32,0.36,1)] ${
          isLifted ? 'h-2.5 shadow-[inset_0_1px_4px_rgba(0,0,0,0.45)]' : 'h-2'
        }`}
      >
        <div
          className="h-full rounded-full transition-[width] duration-75"
          style={{
            width: `${pct}%`,
            background: disabled
              ? 'rgba(161, 161, 170, 0.45)'
              : 'linear-gradient(90deg, rgba(96, 165, 250, 0.72) 0%, #60A5FA 65%, #93C5FD 100%)',
            boxShadow: disabled ? 'none' : '0 0 12px rgba(96, 165, 250, 0.35)',
          }}
        />
      </div>

      {/* Visual Thumb: Pearl dot at rest -> Lifted transparent Liquid Glass lens while dragging */}
      <div
        aria-hidden="true"
        className={`lg-slider-thumb pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full ${
          disabled
            ? 'w-4 h-4 ring-1 ring-white/20 scale-90'
            : isLifted
              ? 'lg-slider-thumb-lifted w-7 h-5 scale-105'
              : 'w-4 h-4 ring-1 ring-white/40'
        }`}
        style={{ left: `${pct}%` }}
      />

      {/* Accessible Native Range Input Overlay */}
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
        onPointerDown={() => {
          if (!disabled) setIsLifted(true);
        }}
        onPointerUp={() => setIsLifted(false)}
        onPointerCancel={() => setIsLifted(false)}
        onBlur={() => setIsLifted(false)}
        onKeyDown={() => {
          if (!disabled) setIsLifted(true);
        }}
        onKeyUp={() => setIsLifted(false)}
        aria-label={ariaLabel}
        className={`absolute inset-0 w-full h-full my-auto appearance-none bg-transparent m-0 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-6 [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:bg-transparent [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-transparent ${
          disabled ? 'opacity-30 cursor-not-allowed' : 'opacity-100 cursor-pointer'
        }`}
      />
    </div>
  );
};
