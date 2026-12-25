import React from 'react';

/**
 * Updates CSS custom properties (--lg-x, --lg-y, --lg-active) directly on the
 * target DOM element for GPU-composited Apple Liquid Glass inner illumination.
 * Zero React re-renders; automatically respects reduced motion.
 */
export function handleLiquidPointerMove(e: React.PointerEvent<HTMLElement>): void {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return;
  }
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top) / rect.height) * 100;
  el.style.setProperty('--lg-x', `${Math.max(0, Math.min(100, x)).toFixed(1)}%`);
  el.style.setProperty('--lg-y', `${Math.max(0, Math.min(100, y)).toFixed(1)}%`);
  el.style.setProperty('--lg-active', '1');
}

export function handleLiquidPointerLeave(e: React.PointerEvent<HTMLElement>): void {
  e.currentTarget.style.setProperty('--lg-active', '0');
}

export const liquidPointerProps = {
  onPointerMove: handleLiquidPointerMove,
  onPointerLeave: handleLiquidPointerLeave,
  onPointerCancel: handleLiquidPointerLeave,
};
