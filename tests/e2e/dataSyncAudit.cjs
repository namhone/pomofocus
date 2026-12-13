// Local-only browser regression. Remote requests are blocked or fulfilled with fixtures.
const { chromium, expect } = require('@playwright/test');
const fs = require('node:fs');
const base = process.env.POMO_AUDIT_URL || 'http://127.0.0.1:4188';
const output = 'test-results/data-sync-audit';
fs.mkdirSync(output, { recursive: true });
(async () => {
  const server = process.env.POMO_AUDIT_URL ? null : await (await import('vite')).preview({ preview: { host: '127.0.0.1', port: 4188, strictPort: true } });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const results = [];
  try {
    for (const width of [1440, 390]) {
      console.log('START viewport', width);
      const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, serviceWorkers: 'block' });
      const errors = [];
      context.on('page', page => page.on('pageerror', error => errors.push(error.message)));
      await context.addInitScript(() => localStorage.setItem('pomofocus_consent_v1', 'accepted'));
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === base && !url.pathname.startsWith('/api/')) return route.continue();
        if (url.pathname.startsWith('/api/') || url.hostname.endsWith('supabase.co')) return route.fulfill({ json: [] });
        return route.abort();
      });
      await context.routeWebSocket('**/realtime/v1/**', ws => ws.close());
      const a = await context.newPage();
      a.setDefaultTimeout(15000);
      await a.goto(base + '/help');
      await a.getByRole('button', { name: /Gói Free và PRO khác nhau/ }).click();
      await expect(a.getByText(/tài khoản mới đăng ký qua Email hoặc Google được tự động kích hoạt 3 năm PRO miễn phí/)).toBeVisible();
      expect(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await a.screenshot({ timeout: 60000, animations: 'disabled', path: `${output}/help-${width}.png`, fullPage: true });
      results.push({ name: `help-beta-policy-${width}`, status: 'PASS' });
      if (width === 1440) {
        console.log('START two-tab notes');
        await a.goto(base + '/app');
        await a.getByRole('button', { name: 'Thêm ghi chú', exact: true }).click();
        await a.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true }).fill('Audit two-tab note');
        await a.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true }).fill('Body saved from tab A');
        await a.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true }).blur();
        await expect(a.getByTestId('note-save-status')).toHaveText('Đã lưu');
        const b = await context.newPage();
        await b.goto(base + '/app');
        await b.getByRole('combobox', { name: 'Chọn ghi chú' }).selectOption({ label: 'Audit two-tab note' });
        await expect(b.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true })).toHaveValue('Body saved from tab A');
        await b.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true }).fill('Renamed by tab B');
        await b.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true }).blur();
        await expect(a.getByRole('textbox', { name: 'Tiêu đề ghi chú', exact: true })).toHaveValue('Renamed by tab B');
        await expect(a.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true })).toHaveValue('Body saved from tab A');
        console.log('PASS cross-tab rename and body');
        await a.reload();
        await expect(a.getByRole('textbox', { name: 'Nội dung ghi chú', exact: true })).toHaveValue('Body saved from tab A');
        await a.getByRole('button', { name: 'Thêm ghi chú', exact: true }).click();
        await expect(b.getByRole('combobox', { name: 'Chọn ghi chú' }).getByRole('option', { name: 'Ghi chú mới', exact: true })).toHaveCount(1);
        results.push({ name: 'guest-notes-create-edit-sync-reload', status: 'PASS' });
        console.log('PASS two-tab notes and reload');
        await a.getByRole('textbox', { name: 'Công việc mới', exact: true }).fill('Cross-tab task fixture');
        await a.getByTestId('add-task-btn').click();
        await expect(b.getByRole('checkbox', { name: 'Đánh dấu hoàn thành: Cross-tab task fixture' })).toBeVisible();
        results.push({ name: 'guest-task-create-cross-tab', status: 'PASS' });
        await a.goto(base + '/billing');
        // Fixture identity only; every API and external resource remains intercepted.
        await a.evaluate(() => window.useAuthStore.setState({ isAuthenticated: true, user: {
          id: 'fixture-founder', email: 'namho03052k9@gmail.com', displayName: 'Founder fixture', plan: 'pro_lifetime', role: 'founder'
        } }));
        await a.getByTestId('header-ai-btn').click();
        await expect(a.getByText(/Hiện có:/)).toContainText('∞');
        await a.screenshot({ timeout: 60000, animations: 'disabled', path: `${output}/founder-credits-1440.png`, fullPage: true });
        await a.setViewportSize({ width: 390, height: 844 });
        await expect(a.getByRole('button', { name: 'Đóng nạp AI credits' })).toBeVisible();
        const closeBounds = await a.getByRole('button', { name: 'Đóng nạp AI credits' }).boundingBox();
        expect(closeBounds.width).toBeGreaterThanOrEqual(44);
        expect(closeBounds.height).toBeGreaterThanOrEqual(44);
        await expect(a.getByRole('spinbutton', { name: 'Số AI credits cần nạp' })).toBeVisible();
        await expect(a.getByRole('slider', { name: 'Điều chỉnh số AI credits' })).toBeVisible();
        await a.screenshot({ timeout: 60000, animations: 'disabled', path: `${output}/founder-credits-390.png`, fullPage: true });
        await a.getByRole('button', { name: 'Đóng nạp AI credits' }).click();
        await expect(a.getByTestId('ai-credits-topup-modal')).toHaveCount(0);
        results.push({ name: 'founder-credits-display-and-close-fixture', status: 'PASS' });
      } else {
        await a.goto(base + '/app');
        await a.screenshot({ timeout: 60000, animations: 'disabled', path: `${output}/portal-${width}.png`, fullPage: true });
        expect(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        results.push({ name: 'mobile-portal-no-horizontal-overflow', status: 'PASS' });
      }
      expect(errors).toEqual([]);
      await context.close();
    }
  } catch (error) {
    results.push({ status: 'FAIL', error: error.message });
    let index = 0;
    for (const context of browser.contexts()) for (const page of context.pages()) {
      await page.screenshot({ timeout: 60000, animations: 'disabled', path: `${output}/failure-${index++}.png`, fullPage: true }).catch(() => {});
    }
    process.exitCode = 1;
  } finally {
    fs.writeFileSync(`${output}/results.json`, JSON.stringify(results, null, 2));
    console.log(JSON.stringify(results, null, 2));
    await browser.close();
    if (server) await new Promise(resolve => server.httpServer.close(resolve));
  }
})();
