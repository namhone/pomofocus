import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HelpQuickStart } from '../../src/components/HelpQuickStart';
import { RouterProvider, useRouter } from '../../src/services/router';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function CurrentRoute() {
  return <output aria-label="Current route">{useRouter().currentPath}</output>;
}

describe('Help quick start', () => {
  it('provides an ordered guide with desktop, Android and mobile web instructions', () => {
    render(<HelpQuickStart />);
    expect(screen.getByRole('region', { name: 'Bắt đầu trong 1 phút' })).toBeDefined();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText(/Workspace sẽ mở trang chọn trải nghiệm/)).toBeDefined();
    expect(screen.getByText(/Mixer âm thanh/)).toBeDefined();
  });

  it.each([
    ['Mở Workspace', '/app'],
    ['Tải ứng dụng Android', '/download']
  ])('navigates %s through the existing router', (name, path) => {
    window.history.replaceState({}, '', '/help');
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<RouterProvider><HelpQuickStart /><CurrentRoute /></RouterProvider>);
    const link = screen.getByRole('link', { name });
    expect(link.getAttribute('href')).toBe(path);
    fireEvent.click(link);
    expect(screen.getByLabelText('Current route').textContent).toBe(path);
  });
});
