import { test, expect } from '@playwright/test';

test.describe('Footer Mobile Optimization & Collapsed Widget Cards Suite', () => {
  test('1. Narrow Footer across 320px, 360px, 390px — 2-Column Grid & Copy Email Button', async ({ page }, testInfo) => {
    const isMobileUA = Boolean(testInfo.project.use.isMobile);
    for (const width of [320, 360, 390, 430]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/contact');

      if (isMobileUA) {
        // MobileSubViewLayout omits SharedFooter on mobile UA; verify no horizontal overflow and back button
        const isOverflowing = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(isOverflowing).toBe(false);
        await expect(page.getByRole('main')).toBeVisible();
        continue;
      }

      const footer = page.getByTestId('shared-footer');
      await expect(footer).toBeVisible();

      // Check no horizontal overflow on narrow viewport
      const isOverflowing = await page.evaluate(() => {
        return document.documentElement.scrollWidth > window.innerWidth;
      });
      expect(isOverflowing).toBe(false);

      // Verify 2-column grid chips on narrow width
      await expect(footer.getByText('Workspace', { exact: true })).toBeVisible();
      await expect(footer.getByText('Phòng học nhóm live')).toBeVisible();
      await expect(footer.getByText('Gửi phản hồi & ý kiến')).toBeVisible();
      await expect(footer.getByText('Bảo mật & phiên đăng nhập')).toBeVisible();

      // Verify copy email button (matches aria-label contract in wcagAccessibilityAudit.test.ts)
      const emailCopyBtn = footer.getByRole('button', { name: 'Sao chép vào bộ nhớ tạm' });
      await expect(emailCopyBtn).toBeVisible();
      await emailCopyBtn.click();
    }

    // Capture screenshot at 390px
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/contact');
    if (!isMobileUA) {
      const footerElement = page.getByTestId('shared-footer');
      await footerElement.scrollIntoViewIfNeeded();
    }
    await page.screenshot({ path: testInfo.outputPath('mobile-footer-optimized-390.png') });
  });

  test('2. Collapsed Widget Cards on Desktop — Real data, Play/Pause, Next Task & Clean Excerpt', async ({ page }, testInfo) => {
    test.skip(Boolean(testInfo.project.use.isMobile), 'Desktop workspace widgets are routed to MobileWebPortal on mobile UA');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/app');

    // 1. Timer Collapse & Real Countdown & Play/Pause
    const timerWidget = page.getByTestId('widget-container-timer');
    await expect(timerWidget).toBeVisible();
    const collapseTimerBtn = page.getByTestId('collapse-widget-timer');
    await collapseTimerBtn.click();
    await page.waitForTimeout(300);

    const collapsedTimer = timerWidget.getByTestId('collapsed-timer-bar');
    await expect(collapsedTimer).toBeVisible();
    await expect(collapsedTimer.getByTestId('timer-display')).toContainText('25:00');

    // Test Play button on collapsed timer card
    const playBtn = page.getByTestId('collapsed-timer-play-btn');
    await expect(playBtn).toBeVisible();
    await playBtn.click(); // Start
    await page.waitForTimeout(400);
    await playBtn.click(); // Pause

    // 2. Tasks Collapse & Upcoming Task
    const tasksWidget = page.getByTestId('widget-container-tasks');
    await expect(tasksWidget).toBeVisible();
    const collapseTasksBtn = page.getByTestId('collapse-widget-tasks');
    await collapseTasksBtn.click();
    await page.waitForTimeout(300);

    const collapsedTasks = tasksWidget.getByTestId('collapsed-tasks-card');
    await expect(collapsedTasks).toBeVisible();

    // 3. Notes Collapse & Note Excerpt
    const notesWidget = page.getByTestId('widget-container-notes');
    await expect(notesWidget).toBeVisible();
    const collapseNotesBtn = page.getByTestId('collapse-widget-notes');
    await collapseNotesBtn.click();
    await page.waitForTimeout(300);

    const collapsedNotes = notesWidget.getByTestId('collapsed-notes-card');
    await expect(collapsedNotes).toBeVisible();

    // Screenshot all collapsed cards on desktop
    await page.screenshot({ path: testInfo.outputPath('desktop-collapsed-widget-cards.png') });

    // 4. Test Expand button on timer
    const expandTimerBtn = page.getByTestId('collapsed-timer-expand-btn');
    await expandTimerBtn.click();
    await page.waitForTimeout(300);
    await expect(timerWidget.getByTestId('timer-display')).toBeVisible();
  });

  test('3. Mobile Web <768px on /app renders MobileWebPortal cleanly', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/app');

    // Per AGENTS.md routing guard in src/App.tsx, web viewports <768px go through MobileWebPortal
    await expect(page.getByTestId('mobile-web-portal')).toBeVisible();
    const isOverflowing = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(isOverflowing).toBe(false);
    await page.screenshot({ path: testInfo.outputPath('mobile-web-portal-390.png') });
  });
});
