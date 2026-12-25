// Run a local Vite server first, then: node tests/e2e/dashboardSummaryAudit.cjs
// Uses isolated browser data; blocks every external service and local API.
const fs = require('node:fs');
const { chromium, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;
const base = process.env.POMO_STATS_URL || 'http://127.0.0.1:4187';
const output = process.env.POMO_STATS_OUTPUT || 'test-results/dashboard-summary';
fs.mkdirSync(output, { recursive: true });

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const results = [];
  try {
    for (const mode of ['desktop', 'native-narrow', 'mobile-web']) {
      const narrow = mode !== 'desktop';
      const context = await browser.newContext({
        viewport: { width: narrow ? 390 : 1440, height: narrow ? 844 : 900 },
        timezoneId: 'UTC', serviceWorkers: 'block', reducedMotion: 'reduce',
        ...(narrow ? { userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36' } : {})
      });
      await context.addInitScript(native => {
        localStorage.setItem('pomofocus_consent_v1', 'accepted');
        if (native) {
          window.androidBridge = { postMessage: () => {} };
          window.Capacitor = { platform: 'android', isNativePlatform: () => true, getPlatform: () => 'android', isPluginAvailable: () => false, nativePromise: () => Promise.resolve({}), nativeCallback: () => 'fixture', Plugins: {} };
        }
      }, mode === 'native-narrow');
      await context.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === base && !url.pathname.startsWith('/api/')) return route.continue();
        return route.abort();
      });
      await context.routeWebSocket('**/*', socket => socket.close());
      const page = await context.newPage();
      page.setDefaultTimeout(20000);
      page.setDefaultNavigationTimeout(60000);
      console.log(`Checking ${mode}`);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.clock.setFixedTime(new Date('2026-11-04T05:00:00Z'));
      await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
      if (mode === 'mobile-web') {
        await expect(page.getByTestId('dashboard-view')).toHaveCount(0);
        await expect(page.getByRole('main')).toBeVisible();
        results.push({ mode, guard: 'Portal; Dashboard intentionally unavailable on mobile web', errors });
      } else {
        await expect(page.getByTestId('selected-focus-minutes')).toHaveText('0');
        await expect(page.getByRole('status')).toContainText('Chưa có phiên tập trung trong khoảng thời gian này');
        await page.screenshot({ path: `${output}/${mode}-empty.png`, fullPage: true });
        // Seed the already-created local database in this disposable context only.
        await page.evaluate(async () => {
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('PomoFocusLocalDB_v2');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          await new Promise((resolve, reject) => {
            const tx = db.transaction('focus_sessions', 'readwrite');
            for (const [dateString, durationMinutes, phase] of [
              ['2026-10-30', 40, 'pomodoro'], ['2026-11-02', 50, 'pomodoro'],
              ['2026-11-04', 25, 'pomodoro'], ['2026-11-04', 10, 'shortBreak']
            ]) tx.objectStore('focus_sessions').put({ id: `${dateString}-${phase}`, dateString, durationMinutes, phase, completedAt: new Date(`${dateString}T12:00:00+07:00`).getTime() });
            tx.oncomplete = resolve;
            tx.onerror = () => reject(tx.error);
          });
          db.close();
        });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('selected-focus-minutes')).toHaveText('115');
        await expect(page.getByTestId('selected-focus-sessions')).toHaveText('3');
        const week = page.getByRole('button', { name: 'Tuần này', exact: true });
        await page.getByRole('button', { name: '7 ngày qua', exact: true }).focus();
        await page.keyboard.press('Tab');
        await expect(week).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(week).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByTestId('selected-focus-minutes')).toHaveText('75');
        await expect(page.getByTestId('selected-focus-sessions')).toHaveText('2');
        await expect(page.getByRole('status')).toContainText('02/11/2026 – 08/11/2026');
        await page.keyboard.press('Tab');
        await page.keyboard.press('Space');
        await expect(page.getByRole('button', { name: 'Tháng này', exact: true })).toHaveAttribute('aria-pressed', 'true');
        await expect(page.getByRole('status')).toContainText('01/11/2026 – 30/11/2026');
        await page.keyboard.press('Tab');
        const firstBar = page.getByRole('listitem', { name: /Tuần 1, 01\/11\/2026 đến 07\/11\/2026: 75 phút, 2 phiên/ });
        await expect(firstBar).toBeFocused();
        await expect(firstBar.locator('[aria-hidden="true"]').first()).toHaveCSS('opacity', '1');
        const accessibility = await new AxeBuilder({ page }).include('[data-testid="dashboard-view"]').analyze();
        expect(accessibility.violations).toEqual([]);
        const geometry = await page.getByTestId('dashboard-view').evaluate(element => ({
          pageOverflow: document.documentElement.scrollWidth > innerWidth,
          contentOverflow: element.scrollWidth > element.clientWidth,
          filters: [...element.querySelectorAll('[aria-pressed]')].map(button => ({ width: button.getBoundingClientRect().width, height: button.getBoundingClientRect().height }))
        }));
        expect(geometry.pageOverflow).toBe(false);
        expect(geometry.contentOverflow).toBe(false);
        expect(geometry.filters.every(rect => rect.width >= 44 && rect.height >= 44)).toBe(true);
        await page.screenshot({ path: `${output}/${mode}-month.png`, fullPage: true });
        results.push({ mode, geometry, axeViolations: accessibility.violations.length, errors });
      }
      expect(errors).toEqual([]);
      await context.close();
    }
  } finally {
    fs.writeFileSync(`${output}/results.json`, JSON.stringify(results, null, 2));
    await browser.close();
  }
  console.log(JSON.stringify(results, null, 2));
})().catch(error => { console.error(error); process.exitCode = 1; });
