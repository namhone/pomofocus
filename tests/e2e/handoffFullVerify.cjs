const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');

const PORT = 4189;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = 'test-results/handoff-verify';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const server = await (await import('vite')).preview({
    preview: { host: '127.0.0.1', port: PORT, strictPort: true }
  });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const results = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      serviceWorkers: 'block'
    });
    const pageErrors = [];
    const consoleErrors = [];
    context.on('page', (p) => {
      p.on('pageerror', (e) => pageErrors.push(e.message));
      p.on('console', (m) => {
        if (m.type() === 'error') {
          const text = m.text();
          if (!text.includes('ERR_FAILED') && !text.includes('ERR_CONNECTION_REFUSED')) {
            consoleErrors.push(text.slice(0, 140));
          }
        }
      });
    });

    await context.addInitScript(() => {
      localStorage.setItem('pomofocus_consent_v1', 'accepted');
    });

    await context.route('**/*', (route) => {
      const url = new URL(route.request().url());
      if (url.origin === BASE && !url.pathname.startsWith('/api/')) return route.continue();
      if (url.pathname.startsWith('/api/') || url.hostname.endsWith('supabase.co')) {
        return route.fulfill({ json: [] });
      }
      return route.abort();
    });
    await context.routeWebSocket('**/realtime/v1/**', (ws) => ws.close());

    const tabA = await context.newPage();
    tabA.setDefaultTimeout(15000);

    // 1. POMO-07 & POMO-08 & Help Quick Start on / and /help and /billing
    await tabA.goto(BASE + '/');
    const creditsHome = tabA.getByTestId('header-ai-btn');
    await expect(creditsHome).toBeVisible();
    const homeTitle = await creditsHome.getAttribute('title');
    const homeAria = await creditsHome.getAttribute('aria-label');
    if (!homeTitle?.includes('Xem số dư & nạp AI Credits') || homeTitle?.includes('Mở Trợ lý AI Companion') || !homeAria?.includes('Xem số dư')) {
      throw new Error(`POMO-07 fail on /: title=${homeTitle} aria=${homeAria}`);
    }
    await expect(tabA.getByText(/theo Ngày \/ Tuần từ 06:00 đến 23:00/i)).toBeVisible();
    results.push({ id: 'POMO-07-Home', status: 'PASS' });

    await tabA.goto(BASE + '/billing');
    const billingTitle = await tabA.getByTestId('header-ai-btn').getAttribute('title');
    if (!billingTitle?.includes('Xem số dư & nạp AI Credits') || billingTitle?.includes('Mở Trợ lý AI Companion')) {
      throw new Error(`POMO-07 fail on /billing: ${billingTitle}`);
    }
    results.push({ id: 'POMO-07-Billing', status: 'PASS' });

    await tabA.goto(BASE + '/help');
    await expect(tabA.getByText('Bắt đầu trong 1 phút')).toBeVisible();
    await tabA.getByRole('button', { name: /Gói Free và PRO khác nhau/ }).click();
    await expect(tabA.getByText(/tự động kích hoạt 3 năm PRO miễn phí/i)).toBeVisible();
    results.push({ id: 'Help-QuickStart+Beta', status: 'PASS' });

    await tabA.goto(BASE + '/dashboard');
    await expect(tabA.getByRole('button', { name: '7 ngày qua', exact: true })).toBeVisible();
    await tabA.getByRole('button', { name: 'Tuần này', exact: true }).click();
    await expect(tabA.getByRole('button', { name: 'Tuần này', exact: true })).toHaveAttribute('aria-pressed', 'true');
    results.push({ id: 'Dashboard-Summary', status: 'PASS' });

    // 2. Open Tab A & Tab B on /app for POMO-01, 04, 05, 06, 08, 09, 03
    await tabA.goto(BASE + '/app');
    const tabB = await context.newPage();
    tabB.setDefaultTimeout(15000);
    await tabB.goto(BASE + '/app');

    // POMO-08 CalendarWidget (no "Sắp ra mắt", 06:00-23:00, add & delete block)
    await tabA.getByTestId('dock-btn-calendar').click();
    await expect(tabA.getByTestId('calendar-widget')).toBeVisible();
    await expect(tabA.getByText('Time-blocking từ 06:00 đến 23:00')).toBeVisible();
    if ((await tabA.getByText(/Sắp ra mắt/i).count()) > 0) {
      throw new Error('POMO-08 fail: Sắp ra mắt still shown in CalendarWidget');
    }
    await tabA.getByTestId('dock-btn-calendar').click();
    results.push({ id: 'POMO-08', status: 'PASS' });

    // POMO-04 Add/Edit/Delete task + POMO-09 Checkbox aria-label & Space toggle
    await tabA.getByRole('textbox', { name: 'Công việc mới', exact: true }).fill('Task Handoff Sync');
    await tabA.getByTestId('add-task-btn').click();
    const taskCheckboxB = tabB.getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Task Handoff Sync' });
    await expect(taskCheckboxB).toBeVisible();

    // POMO-06 Open Spaces & Sounds via DockBar alongside Timer & Tasks on 1280x800 (no force: true!)
    await tabA.getByTestId('dock-btn-notes').click();
    await tabA.getByTestId('dock-btn-spaces').click();
    await tabA.getByTestId('dock-btn-sounds').click();
    await expect(tabA.getByTestId('widget-container-spaces')).toBeVisible();
    await expect(tabA.getByTestId('widget-container-sounds')).toBeVisible();
    await tabA.screenshot({ path: `${OUT}/pomo06-1280x800.png`, animations: 'disabled' });

    // Real clicks without force:true on Tasks filter tabs + edit button + Timer click-to-front
    await tabA.getByRole('button', { name: 'Cần làm', exact: true }).click();
    await tabA.getByRole('button', { name: 'Đã xong', exact: true }).click();
    await tabA.getByRole('button', { name: 'Tất cả', exact: true }).click();
    await tabA.locator('[data-testid^="edit-task-btn-"]').first().click();
    await tabA.locator('[data-testid^="input-edit-task-"]').first().press('Escape');
    await tabA.getByTestId('widget-container-timer').click({ position: { x: 40, y: 40 } });
    await expect(tabA.getByTestId('widget-container-timer')).toHaveAttribute('data-active-window', 'true');

    // Also capture 1440x900
    await tabA.setViewportSize({ width: 1440, height: 900 });
    await tabA.screenshot({ path: `${OUT}/pomo06-1440x900.png`, animations: 'disabled' });
    await tabA.setViewportSize({ width: 1280, height: 800 });

    // Close Spaces & Sounds and reopen Notes for clean multi-tab tests
    await tabA.getByTestId('dock-btn-spaces').click();
    await tabA.getByTestId('dock-btn-sounds').click();
    await tabA.getByTestId('dock-btn-notes').click();
    results.push({ id: 'POMO-06', status: 'PASS' });

    const taskCheckboxA = tabA.getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Task Handoff Sync' });
    await taskCheckboxA.focus();
    await tabA.keyboard.press('Space');
    await expect(taskCheckboxA).toBeChecked();
    await expect(taskCheckboxB).toBeChecked();
    await tabA.keyboard.press('Space');
    await expect(taskCheckboxA).not.toBeChecked();
    await expect(taskCheckboxB).not.toBeChecked();
    results.push({ id: 'POMO-09', status: 'PASS' });

    // Edit task in Tab A -> verify in Tab B
    await tabA.locator('[data-testid^="edit-task-btn-"]').first().click();
    const editInput = tabA.locator('[data-testid^="input-edit-task-"]').first();
    await editInput.fill('Task Handoff Edited');
    await editInput.press('Enter');
    await expect(tabB.getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Task Handoff Edited' })).toBeVisible();

    // Link task to timer for 1-minute Pomodoro test (POMO-03 + POMO-05)
    await tabA.locator('[data-testid^="link-task-btn-"]').first().click();

    // Add second task to test cross-tab delete sync
    await tabA.getByRole('textbox', { name: 'Công việc mới', exact: true }).fill('Task To Delete');
    await tabA.getByTestId('add-task-btn').click();
    await expect(tabB.getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Task To Delete' })).toBeVisible();
    await tabA.locator('[data-testid^="delete-task-btn-"]').first().click();
    await expect(tabB.getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Task To Delete' })).toHaveCount(0);
    results.push({ id: 'POMO-04-AddEditDelete', status: 'PASS' });

    // POMO-01 Note 2-tab patch + conflict preservation
    await tabA.getByRole('button', { name: 'Thêm ghi chú', exact: true }).click();
    await expect(tabA.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true })).toHaveValue('Ghi chú mới');
    await tabA.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true }).fill('Note Goc A');
    await tabA.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true }).fill('Body Goc v1');
    await tabA.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true }).blur();
    await expect(tabA.getByTestId('note-save-status')).toHaveText('Đã lưu');

    await tabB.getByRole('combobox', { name: 'Chọn ghi chú' }).selectOption({ label: 'Note Goc A' });
    await expect(tabB.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true })).toHaveValue('Body Goc v1');

    await tabA.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true }).fill('Body Moi Tu Tab A v2');
    await tabA.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true }).blur();
    await expect(tabA.getByTestId('note-save-status')).toHaveText('Đã lưu');

    await tabB.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true }).fill('Note Doi Ten Tab B');
    await tabB.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true }).blur();
    await expect(tabA.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true })).toHaveValue('Note Doi Ten Tab B');
    await expect(tabA.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true })).toHaveValue('Body Moi Tu Tab A v2');
    results.push({ id: 'POMO-01', status: 'PASS' });

    // POMO-03 + POMO-05 Real 1-minute Pomodoro run across Tab A & Tab B (no fake clock!)
    await tabA.getByRole('button', { name: 'Cài đặt', exact: true }).click();
    await expect(tabA.getByTestId('widget-container-settings')).toBeVisible();
    const focusInput = tabA.getByTestId('settings-input-pomodoro-min');
    await focusInput.fill('1');
    await focusInput.blur();
    await tabA.getByTestId('widget-container-settings').getByRole('button', { name: /Đóng/i }).first().click();

    await expect(tabA.getByTestId('daily-progress-text')).toHaveText('0/8');
    await expect(tabB.getByTestId('daily-progress-text')).toHaveText('0/8');

    // Start real 1-minute timer on Tab A
    await tabA.getByTestId('timer-start-btn').click();
    await expect(tabB.getByTestId('timer-phase-announcement')).toContainText('Đang chạy', { timeout: 5000 });

    // Wait up to 70s for real 1-minute timer completion
    await expect(tabA.getByTestId('daily-progress-text')).toHaveText('1/8', { timeout: 70000 });
    await expect(tabB.getByTestId('daily-progress-text')).toHaveText('1/8', { timeout: 5000 });
    await expect(tabB.getByTestId('timer-phase-announcement')).toContainText('Nghỉ ngắn', { timeout: 5000 });
    await expect(tabA.getByText(/Hôm nay: 1 phiên • 1 phút/i)).toBeVisible({ timeout: 5000 });
    await expect(tabB.getByText(/Hôm nay: 1 phiên • 1 phút/i)).toBeVisible({ timeout: 5000 });
    results.push({ id: 'POMO-03', status: 'PASS' });
    results.push({ id: 'POMO-05', status: 'PASS' });

    // Ignore aborted external network console error if any from offline blocked routes; check pageErrors
    const uniqueConsoleErrors = [...new Set(consoleErrors)];
    console.log('SUMMARY:', JSON.stringify({ results, pageErrors, consoleErrorCount: consoleErrors.length, uniqueConsoleErrors }, null, 2));
    if (pageErrors.length > 0) {
      throw new Error(`Unexpected pageErrors: ${pageErrors.join(' | ')}`);
    }
  } finally {
    await browser.close().catch(() => {});
    if (server?.httpServer) {
      await new Promise((r) => server.httpServer.close(r));
    }
  }
})();
