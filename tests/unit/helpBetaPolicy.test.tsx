import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { HelpView } from '../../src/components/HelpView';

afterEach(cleanup);
it('explains the existing three-year beta entitlement in Help', () => {
  render(<HelpView />);
  fireEvent.click(screen.getByRole('button', { name: /Gói Free và PRO khác nhau/ }));
  expect(screen.getByText(/tài khoản mới đăng ký qua Email hoặc Google được tự động kích hoạt 3 năm PRO miễn phí/)).toBeDefined();
  expect(screen.queryByText(/không tự động cấp PRO/)).toBeNull();
});
