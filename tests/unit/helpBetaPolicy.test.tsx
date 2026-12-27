import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { HelpView } from '../../src/components/HelpView';

afterEach(cleanup);
it('explains the accurate Free vs PRO policy without 3-year Demo Beta contradiction in Help', () => {
  render(<HelpView />);
  fireEvent.click(screen.getByRole('button', { name: /Gói Free và PRO khác nhau/ }));
  expect(screen.getByText(/không tự động cấp PRO/)).toBeDefined();
  expect(screen.queryByText(/tự động kích hoạt 3 năm PRO miễn phí/)).toBeNull();
  expect(screen.getByTestId('help-open-workspace-btn')).toBeDefined();
});
