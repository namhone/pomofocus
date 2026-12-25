import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AiCreditsTopupModal } from '../../src/components/AiCreditsTopupModal';
import { useAuthStore } from '../../src/stores/useAuthStore';
import { useAiStore } from '../../src/stores/useAiStore';

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }));
  useAiStore.setState({ aiCreditsBalance: 50, refreshCreditsFromCloud: vi.fn() });
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); useAuthStore.setState({ user: null, isAuthenticated: false }); });

it('shows Founder unlimited credits in the modal balance label', () => {
  useAuthStore.setState({ isAuthenticated: true, user: { id: 'fixture-owner', email: 'namho03052k9@gmail.com' } as any });
  render(<AiCreditsTopupModal isOpen onClose={() => {}} />);
  expect(screen.getByText(/Hiện có:/).textContent).toContain('∞');
});

it('preserves member balance and exposes a named close button', () => {
  useAuthStore.setState({ isAuthenticated: true, user: { id: 'fixture-member', email: 'member@example.test' } as any });
  const close = vi.fn();
  render(<AiCreditsTopupModal isOpen onClose={close} />);
  expect(screen.getByText(/Hiện có:/).textContent).toContain('50');
  expect(screen.getByRole('spinbutton', { name: 'Số AI credits cần nạp' })).toBeDefined();
  expect(screen.getByRole('slider', { name: 'Điều chỉnh số AI credits' })).toBeDefined();
  fireEvent.click(screen.getByRole('button', { name: 'Đóng nạp AI credits' }));
  expect(close).toHaveBeenCalledOnce();
});
