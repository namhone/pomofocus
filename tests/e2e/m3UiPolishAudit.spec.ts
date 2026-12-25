import { test, expect, devices, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const VIEWPORTS = [
  { name: 'desktop-1440', width: 1440, height: 900, isMobile: false },
  { name: 'laptop-1280', width: 1280, height: 800, isMobile: false },
  { name: 'mobile-390', width: 390, height: 844, isMobile: true },
] as const;

const ROUTES = ['/', '/app', '/calendar', '/billing', '/download', '/help'] as const;

async function setupOfflineIsolation(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem('pomofocus_consent_v1', 'accepted');
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: [] });
    if (url.hostname.endsWith('supabase.co')) return route.fulfill({ json: [] });
    return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
  });
  await page.routeWebSocket('**/realtime/v1/**', (ws) => ws.close());
}

async function assertNoSeriousAxeViolations(page: Page, contextLabel: string) {
  const scan = await new AxeBuilder({ page }).analyze();
  const severe = scan.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  );
  expect(
    severe,
    `Axe critical/serious violations on ${contextLabel}: ${JSON.stringify(
      severe.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
      null,
      2
    )}`
  ).toEqual([]);
}

for (const vp of VIEWPORTS) {
  test.describe(`Mục 3 Responsive & Axe Audit [${vp.name} ${vp.width}x${vp.height}]`, () => {
    if (vp.isMobile) {
      test.use({
        userAgent: devices['Pixel 7'].userAgent,
        isMobile: true,
        hasTouch: true,
      });
    }

    for (const route of ROUTES) {
      test(`${route} has 0 overflow, 0 page errors, and 0 Axe critical/serious violations`, async ({
        page,
      }) => {
        const pageErrors: string[] = [];
        page.on('pageerror', (err) => pageErrors.push(err.message));

        await setupOfflineIsolation(page);
        await page.setViewportSize({ width: vp.width, height: vp.height });
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(300);

        expect(pageErrors, `Page errors on ${route} (${vp.name})`).toEqual([]);

        const hasNoOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        );
        expect(hasNoOverflow, `Horizontal overflow on ${route} (${vp.name})`).toBe(true);

        await assertNoSeriousAxeViolations(page, `${route} (${vp.name})`);

        if (route === '/billing') {
          const toggleBtn = page.getByTestId('toggle-comparison-table-btn');
          if (await toggleBtn.isVisible()) {
            await toggleBtn.click();
            await page.waitForTimeout(200);
            const tableOverflow = await page.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth
            );
            expect(tableOverflow).toBe(true);
            await assertNoSeriousAxeViolations(page, `/billing comparison (${vp.name})`);
          }
        }
      });
    }
  });
}

test.describe('Mục 3 Liquid Glass Boundary, Keyboard Focus, Overlap & Flow Audits', () => {
  test('Liquid Glass boundary on /app (1440x900 & 1280x800): opaque open widgets, blurred floating controls', async ({
    page,
  }) => {
    await setupOfflineIsolation(page);

    for (const size of [
      { width: 1440, height: 900 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(size);
      await page.goto('/app', { waitUntil: 'domcontentloaded' });
      await expect(page.getByTestId('workspace-root')).toBeVisible();

      // Ensure tasks, notes, calendar, and settings widgets are open
      for (const id of ['tasks', 'notes', 'calendar'] as const) {
        const container = page.getByTestId(`widget-container-${id}`);
        if (!(await container.isVisible().catch(() => false))) {
          await page.getByTestId(`dock-btn-${id}`).click();
          await expect(container).toBeVisible();
        }
      }

      const settingsContainer = page.getByTestId('widget-container-settings');
      if (!(await settingsContainer.isVisible().catch(() => false))) {
        await page.getByTestId('dock-btn-presets').click();
        await page.getByTestId('dock-btn-open-settings').click();
        await expect(settingsContainer).toBeVisible();
      }

      // Open widget containers must NOT apply backdropFilter blur
      for (const id of ['tasks', 'notes', 'calendar', 'settings'] as const) {
        const blurVal = await page
          .getByTestId(`widget-container-${id}`)
          .evaluate((el) => {
            const cs = getComputedStyle(el);
            return cs.backdropFilter || (cs as any).webkitBackdropFilter || 'none';
          });
        expect(blurVal, `widget-container-${id} backdropFilter`).toBe('none');
      }

      // Floating DockBar and PlatformHeader capsule MUST retain backdropFilter blur (Eco Mode off)
      const dockBlur = await page.getByTestId('dockbar').evaluate((el) => {
        const cs = getComputedStyle(el);
        return cs.backdropFilter || (cs as any).webkitBackdropFilter || 'none';
      });
      expect(dockBlur).not.toBe('none');

      const headerCapsule = page.getByTestId('floating-header-capsule');
      if (await headerCapsule.isVisible().catch(() => false)) {
        const headerBlur = await headerCapsule.evaluate((el) => {
          const cs = getComputedStyle(el);
          return cs.backdropFilter || (cs as any).webkitBackdropFilter || 'none';
        });
        expect(headerBlur).not.toBe('none');
      }
    }
  });

  test('Keyboard :focus-visible traversal reaches controls with visible outline or ring', async ({
    page,
  }) => {
    await setupOfflineIsolation(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. /help quick-start link focus ring
    await page.goto('/help', { waitUntil: 'domcontentloaded' });
    const guide = page.getByRole('region', { name: 'Bắt đầu trong 1 phút' });
    const workspaceLink = guide.getByRole('link', { name: 'Mở Workspace' });
    await workspaceLink.focus();
    await page.keyboard.press('Tab');
    const downloadLink = guide.getByRole('link', { name: 'Tải ứng dụng Android' });
    await expect(downloadLink).toBeFocused();
    const linkFocusStyle = await downloadLink.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, boxShadow: cs.boxShadow };
    });
    expect(
      (linkFocusStyle.outlineStyle !== 'none' && linkFocusStyle.outlineWidth !== '0px') ||
        linkFocusStyle.boxShadow !== 'none'
    ).toBe(true);

    // 2. /settings numeric input focus ring via real Tab
    await page.goto('/settings', { waitUntil: 'domcontentloaded' });
    const pomoInput = page.getByTestId('input-setting-pomodoro');
    await expect(pomoInput).toBeVisible();
    // Focus preceding element or click-then-Shift+Tab/Tab to trigger :focus-visible
    await pomoInput.focus();
    await page.keyboard.press('Tab');
    const shortInput = page.getByTestId('input-setting-short-break');
    await expect(shortInput).toBeFocused();
    const inputFocusStyle = await shortInput.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { outlineStyle: cs.outlineStyle, outlineWidth: cs.outlineWidth, boxShadow: cs.boxShadow };
    });
    expect(
      (inputFocusStyle.outlineStyle !== 'none' && inputFocusStyle.outlineWidth !== '0px') ||
        inputFocusStyle.boxShadow !== 'none'
    ).toBe(true);

    // 3. /app AI Companion textarea focus-within ring
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('dock-btn-ai').click();
    const aiInput = page.getByTestId('ai-prompt-input');
    await expect(aiInput).toBeVisible();
    await page.getByTestId('ai-attach-file-btn').focus();
    await page.keyboard.press('Tab');
    await expect(aiInput).toBeFocused();
    const formShadow = await aiInput.evaluate((el) => {
      const form = el.closest('form');
      return form ? getComputedStyle(form).boxShadow : 'none';
    });
    expect(formShadow).not.toBe('none');
  });

  test('Overlapping widgets on /app: collapse and close buttons succeed without resize handle interception', async ({
    page,
  }) => {
    await setupOfflineIsolation(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app', { waitUntil: 'domcontentloaded' });

    const timerWidget = page.getByTestId('widget-container-timer');
    const tasksWidget = page.getByTestId('widget-container-tasks');
    await expect(timerWidget).toBeVisible();
    if (!(await tasksWidget.isVisible().catch(() => false))) {
      await page.getByTestId('dock-btn-tasks').click();
    }
    await expect(tasksWidget).toBeVisible();

    // Drag tasks header so it overlaps near timer widget titlebar/corner
    const tasksHeader = tasksWidget.locator('[data-drag-handle="true"]');
    const timerBox = await timerWidget.boundingBox();
    const tasksHeaderBox = await tasksHeader.boundingBox();
    expect(timerBox).not.toBeNull();
    expect(tasksHeaderBox).not.toBeNull();

    await page.mouse.move(
      tasksHeaderBox!.x + tasksHeaderBox!.width / 2,
      tasksHeaderBox!.y + tasksHeaderBox!.height / 2
    );
    await page.mouse.down();
    await page.mouse.move(timerBox!.x + 40, timerBox!.y + 20, { steps: 6 });
    await page.mouse.up();

    // Collapse & expand tasks even while overlapping timer
    const collapseTasks = page.getByTestId('collapse-widget-tasks');
    await collapseTasks.click();
    await expect(page.getByTestId('collapsed-tasks-card')).toBeVisible();

    await page.getByTestId('collapsed-tasks-expand-btn').click();
    await expect(page.getByTestId('tasks-widget')).toBeVisible();

    // Close tasks cleanly without interception
    await page.getByTestId('close-widget-tasks').click();
    await expect(tasksWidget).toHaveCount(0);

    // Timer collapse & expand also works cleanly (4-button clearance)
    await page.getByTestId('collapse-widget-timer').click();
    await expect(page.getByTestId('collapsed-timer-bar')).toBeVisible();
    await page.getByTestId('collapsed-timer-expand-btn').click();
    await expect(page.getByTestId('timer-start-btn')).toBeVisible();
  });

  test('Core flow preservation: timer start/pause/reset and /calendar event persistence across reload', async ({
    page,
  }) => {
    await setupOfflineIsolation(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Timer start -> pause -> reset
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('timer-start-btn').click();
    await expect(page.getByTestId('timer-pause-btn')).toBeVisible();
    await page.waitForTimeout(1100);
    await page.getByTestId('timer-pause-btn').click();
    await expect(page.getByTestId('timer-resume-btn')).toBeVisible();
    await page.getByTestId('timer-reset-btn').click();
    await expect(
      page.getByTestId('widget-container-timer').getByTestId('timer-display')
    ).toContainText('25:00');

    // 2. Calendar block creation & persistence across reload
    await page.goto('/calendar', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('btn-add-schedule').click();
    await page.getByTestId('input-schedule-title').fill('M3 Audit Study Block');
    await page.getByTestId('btn-submit-schedule').click();
    const blockBtn = page.getByRole('button', { name: 'Sửa lịch học M3 Audit Study Block' });
    await expect(blockBtn).toBeVisible();

    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(blockBtn).toBeVisible();
  });
});
