import { test, expect, devices } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pomofocus_consent_v1', 'accepted'));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: [] });
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
  await page.routeWebSocket('**/realtime/v1/**', socket => socket.close());
});

for (const width of [1440, 390]) {
  test.describe(`${width}px experience`, () => {
  if (width === 390) test.use({ userAgent: devices['Pixel 7'].userAgent, isMobile: true, hasTouch: true });
  test(`Help entry and quick start at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto('/help', { waitUntil: 'domcontentloaded' });
    const guide = page.getByRole('region', { name: 'Bắt đầu trong 1 phút' });
    await expect(guide).toBeVisible();
    await expect(guide.getByRole('listitem')).toHaveCount(4);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const link of await guide.getByRole('link').all()) {
      const box = await link.boundingBox();
      expect(box && box.width >= 44 && box.height >= 44).toBeTruthy();
    }
    const scan = await new AxeBuilder({ page }).include('[aria-labelledby="help-quick-start-title"]').analyze();
    expect(scan.violations).toEqual([]);
    await page.screenshot({ path: info.outputPath(`help-${width}.png`), fullPage: true });
    const workspace = guide.getByRole('link', { name: 'Mở Workspace' });
    await workspace.focus();
    await page.keyboard.press('Tab');
    await expect(guide.getByRole('link', { name: 'Tải ứng dụng Android' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(workspace).toBeFocused();
    await expect(workspace).toHaveCSS('outline-style', 'solid');
    await page.screenshot({ path: info.outputPath(`help-${width}-keyboard.png`), fullPage: true });
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/app$/);
    if (width === 390) {
      await expect(page.getByTestId('mobile-web-portal')).toBeVisible();
    } else {
      await expect(page.getByTestId('workspace-root')).toBeVisible();
      await page.getByTestId('timer-start-btn').click();
      await expect(page.getByTestId('timer-pause-btn')).toBeVisible();
      await page.getByTestId('timer-pause-btn').click();
      const tasks = page.getByTestId('tasks-widget');
      if (!(await tasks.isVisible())) await page.getByTestId('dock-btn-tasks').click();
      await expect(tasks).toBeVisible();
      await expect(page.getByTestId('dock-btn-sounds')).toBeVisible();
      const audio = page.getByTestId('audio-widget-root');
      if (!(await audio.isVisible())) await page.getByTestId('dock-btn-sounds').click();
      await expect(audio).toBeVisible();
      await expect(audio.getByRole('slider').first()).toBeVisible();
      await audio.getByTestId('tab-ambient').click();
      await expect(audio.locator('[data-testid^="ambient-track-"]').first()).toBeVisible();
    }
    await page.goto('/help', { waitUntil: 'domcontentloaded' });
    await page.getByRole('region', { name: 'Bắt đầu trong 1 phút' }).getByRole('link', { name: 'Tải ứng dụng Android' }).click();
    await expect(page).toHaveURL(/\/download$/);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
  });
  });
}
