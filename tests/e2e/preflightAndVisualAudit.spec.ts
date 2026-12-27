import { test, expect, devices, type Page, type Locator } from '@playwright/test';
import * as fs from 'node:fs';
import * as path from 'node:path';

const SCREENSHOT_DIR =
  'C:/Users/Nam/.gemini/antigravity/brain/2fa97446-080b-4fc7-9a42-79a41858e0a4/scratch/preflight_screenshots';

interface MockUserConfig {
  id: string;
  email: string;
  displayName: string;
  role: 'user' | 'admin' | 'founder';
  appRole: 'user' | 'admin' | 'founder';
  plan: string;
  isLifetime?: boolean;
  credits: number;
}

const FOUNDER_USER: MockUserConfig = {
  id: 'founder-preflight-uid',
  email: 'namho03052k9@gmail.com',
  displayName: 'Nam Founder',
  role: 'founder',
  appRole: 'founder',
  plan: 'lifetime',
  isLifetime: true,
  credits: 1000,
};

const STANDARD_USER: MockUserConfig = {
  id: 'student-preflight-uid',
  email: 'student.preflight@example.com',
  displayName: 'Học Viên Standard',
  role: 'user',
  appRole: 'user',
  plan: 'free',
  isLifetime: false,
  credits: 50,
};

function makeMockJwt(user: MockUserConfig): string {
  const b64url = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf-8').toString('base64url');
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url({
    sub: user.id,
    email: user.email,
    app_metadata: { role: user.appRole },
    exp: Math.floor(Date.now() / 1000) + 86400,
  })}.mock-signature`;
}

async function setupHermeticContext(
  page: Page,
  options: {
    user?: MockUserConfig | null;
    leaveCookieBannerOpen?: boolean;
  } = {}
) {
  const user = options.user ?? null;

  await page.addInitScript(
    ({ seededUser, leaveBanner, jwt }) => {
      localStorage.clear();
      sessionStorage.clear();

      if (!leaveBanner) {
        localStorage.setItem('pomofocus_consent_v1', 'accepted');
      }

      if (seededUser && jwt) {
        const sbSession = {
          access_token: jwt,
          refresh_token: 'mock-refresh-token',
          expires_at: Math.floor(Date.now() / 1000) + 86400,
          user: {
            id: seededUser.id,
            email: seededUser.email,
            email_confirmed_at: '2026-01-01T00:00:00.000Z',
            app_metadata: { role: seededUser.appRole },
            user_metadata: { full_name: seededUser.displayName },
          },
        };
        const appProfile = {
          id: seededUser.id,
          email: seededUser.email,
          displayName: seededUser.displayName,
          plan: seededUser.isLifetime ? 'pro_lifetime' : seededUser.plan,
          role: seededUser.role,
          isLifetime: Boolean(seededUser.isLifetime),
          credits: seededUser.credits,
          createdAt: Date.now(),
          app_metadata: { role: seededUser.appRole },
          user_metadata: { full_name: seededUser.displayName },
        };
        localStorage.setItem('sb_auth_session', JSON.stringify(sbSession));
        localStorage.setItem('pomodoro_study_auth_session', JSON.stringify(appProfile));
      }
    },
    {
      seededUser: user,
      leaveBanner: Boolean(options.leaveCookieBannerOpen),
      jwt: user ? makeMockJwt(user) : null,
    }
  );

  await page.route('**/*', async (route) => {
    const reqUrl = new URL(route.request().url());
    const pathname = reqUrl.pathname;

    // 1. Mock Supabase Auth & PostgREST
    if (reqUrl.hostname.endsWith('supabase.co') || pathname.startsWith('/auth/v1/') || pathname.startsWith('/rest/v1/')) {
      if (pathname.endsWith('/auth/v1/user')) {
        if (!user) {
          return route.fulfill({ status: 401, json: { message: 'Unauthorized' } });
        }
        return route.fulfill({
          status: 200,
          json: {
            id: user.id,
            email: user.email,
            email_confirmed_at: '2026-01-01T00:00:00.000Z',
            app_metadata: { role: user.appRole },
            user_metadata: { full_name: user.displayName },
          },
        });
      }

      if (pathname.includes('/rest/v1/profiles')) {
        if (!user) return route.fulfill({ status: 200, json: [] });
        return route.fulfill({
          status: 200,
          json: [
            {
              id: user.id,
              email: user.email,
              full_name: user.displayName,
              handle: `@${user.email.split('@')[0]}`,
              role: user.role,
              is_owner: user.appRole === 'founder',
              is_lifetime: Boolean(user.isLifetime),
              plan: user.plan,
              plan_expires_at: null,
              ai_credits_balance: user.credits,
              free_credits: user.credits,
              purchased_credits: 0,
              two_factor_enabled: false,
              is_2fa_enabled: false,
            },
          ],
        });
      }

      if (pathname.includes('/rest/v1/rpc/')) {
        return route.fulfill({ status: 200, json: { success: true } });
      }

      return route.fulfill({ status: 200, json: [] });
    }

    // 2. Mock local /api/* endpoints
    if (pathname.startsWith('/api/admin')) {
      const isPrivileged = Boolean(user && (user.appRole === 'admin' || user.appRole === 'founder'));
      if (!isPrivileged) {
        return route.fulfill({ status: 403, json: { success: false, error: 'Forbidden' } });
      }
      const tab = reqUrl.searchParams.get('tab') || 'overview';
      if (tab === 'overview') {
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            overview: {
              profilesCount: { total: 42, free: 30, pro: 9, lifetime: 3 },
              ordersToday: { completed: 4, pending: 1, expired: 2 },
              unmatchedCount: 1,
              activeRoomsCount: 2,
              health: {
                supabaseUrl: true,
                serviceRoleKey: true,
                sepayKey: true,
                resendKey: true,
                geminiKey: true,
              },
            },
          },
        });
      }
      if (tab === 'users') {
        return route.fulfill({
          status: 200,
          json: {
            success: true,
            users: [
              {
                id: FOUNDER_USER.id,
                email: FOUNDER_USER.email,
                full_name: FOUNDER_USER.displayName,
                role: 'founder',
                plan: 'lifetime',
                plan_expires_at: null,
                ai_credits_balance: 1000,
                free_credits: 1000,
                purchased_credits: 0,
                two_factor_enabled: false,
                is_google_linked: true,
                created_at: '2026-12-01T00:00:00.000Z',
              },
            ],
          },
        });
      }
      if (tab === 'payments') {
        return route.fulfill({ status: 200, json: { success: true, orders: [], transactions: [] } });
      }
      if (tab === 'rooms') {
        return route.fulfill({ status: 200, json: { success: true, rooms: [], publicPodsCount: 10 } });
      }
      if (tab === 'audit_logs') {
        return route.fulfill({ status: 200, json: { success: true, logs: [] } });
      }
      return route.fulfill({ status: 200, json: { success: true } });
    }

    if (pathname.startsWith('/api/coupons')) {
      return route.fulfill({ status: 200, json: { success: true, coupons: [] } });
    }

    if (pathname.startsWith('/api/rooms')) {
      return route.fulfill({ status: 200, json: { success: true, rooms: [] } });
    }

    if (pathname.startsWith('/api/')) {
      return route.fulfill({ status: 200, json: { success: true } });
    }

    // 3. Only allow local Vite dev/preview traffic
    return ['127.0.0.1', 'localhost'].includes(reqUrl.hostname) ? route.continue() : route.abort();
  });

  await page.routeWebSocket('**/realtime/v1/**', (ws) => ws.close());
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return overlapX > 1 && overlapY > 1;
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `Horizontal overflow on ${label}: scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`
  ).toBeLessThanOrEqual(overflow.innerWidth);
}

async function assertElementNotOccluded(page: Page, locator: Locator, label: string) {
  const box = await locator.boundingBox();
  expect(box, `Missing boundingBox for ${label}`).not.toBeNull();
  const cx = box!.x + box!.width / 2;
  const cy = box!.y + box!.height / 2;
  const hitSelf = await locator.evaluate(
    (el, pt) => {
      const topEl = document.elementFromPoint(pt.x, pt.y);
      return Boolean(topEl && (topEl === el || el.contains(topEl) || topEl.contains(el)));
    },
    { x: cx, y: cy }
  );
  expect(hitSelf, `${label} at (${cx}, ${cy}) is occluded by another layer`).toBe(true);
}

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

// ============================================================================
// DESKTOP 1440×900 PRE-FLIGHT & VISUAL AUDIT
// ============================================================================
test.describe('Pre-Flight UI Audit — Desktop 1440x900', () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name === 'pixel-7', 'Desktop 1440x900 tests run on desktop project');
  });

  test('Desktop /app: Step 1 (Z-Index & Collision) & Step 3 (State Singularity & Dynamic Flow)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupHermeticContext(page, { user: FOUNDER_USER, leaveCookieBannerOpen: true });

    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('workspace-root')).toBeVisible();

    const capsule = page.getByTestId('floating-header-capsule');
    const fullHeader = page.getByTestId('platform-unified-header');
    const dockbar = page.getByTestId('dockbar');
    const cookieBanner = page.getByTestId('cookie-consent-banner');

    // Wait for CookieConsentBanner (800ms delay)
    await expect(capsule).toBeVisible();
    await expect(dockbar).toBeVisible();
    await expect(cookieBanner).toBeVisible({ timeout: 5000 });

    // Step 3 (Collapsed state singularity): only capsule visible, full header hidden
    await expect(fullHeader).toHaveAttribute('aria-hidden', 'true');
    const collapsedPaddingTop = await page
      .locator('main')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
    expect(collapsedPaddingTop).toBeLessThanOrEqual(20); // pt-3 (12px)

    // Step 1 (Collapsed collision check): capsule, dockbar, cookieBanner do not collide
    const capsuleBox = (await capsule.boundingBox())!;
    const dockBox = (await dockbar.boundingBox())!;
    const cookieBox = (await cookieBanner.boundingBox())!;
    expect(boxesOverlap(capsuleBox, dockBox)).toBe(false);
    expect(boxesOverlap(capsuleBox, cookieBox)).toBe(false);
    expect(boxesOverlap(dockBox, cookieBox)).toBe(false);

    // Step 3 (Toggle isHeaderExpanded -> true): singularity flips to full header & dynamic pt-14/16
    await page.getByTestId('capsule-expand-btn').click();
    await expect(fullHeader).toBeVisible();
    await expect(fullHeader).toHaveAttribute('aria-hidden', 'false');
    await expect(capsule).toBeHidden();

    const expandedPaddingTop = await page
      .locator('main')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
    expect(expandedPaddingTop).toBeGreaterThanOrEqual(56); // pt-14 sm:pt-16

    // Open desktop widgets must stay below expanded header (y >= 64)
    const widgetBoxes = await page.locator('[data-testid^="widget-container-"]').evaluateAll((els) =>
      els
        .filter((el) => {
          const cs = getComputedStyle(el);
          return cs.display !== 'none' && cs.visibility !== 'hidden' && el.getBoundingClientRect().height > 0;
        })
        .map((el) => ({
          id: el.getAttribute('data-testid'),
          rect: el.getBoundingClientRect(),
        }))
    );
    expect(widgetBoxes.length).toBeGreaterThan(0);
    for (const w of widgetBoxes) {
      expect(w.rect.y, `${w.id} overlaps expanded header`).toBeGreaterThanOrEqual(64);
    }

    // Step 1 (Open AI Companion with expanded header & cookie banner): AI input clickable & unoccluded
    await page.getByTestId('dock-btn-ai').click();
    const aiDrawer = page.getByTestId('ai-companion-drawer');
    const aiInput = page.getByTestId('ai-prompt-input');
    await expect(aiDrawer).toBeVisible();
    await expect(aiInput).toBeVisible();

    const headerBox = (await fullHeader.boundingBox())!;
    await expect
      .poll(async () => (await aiDrawer.boundingBox())?.y ?? 0, {
        message: 'ai-companion-drawer y should clear expanded fullHeader height after transition settles',
        timeout: 2000,
      })
      .toBeGreaterThanOrEqual(headerBox.height - 1);
    await assertElementNotOccluded(page, aiInput, 'ai-prompt-input');

    await aiInput.click();
    await aiInput.fill('Kiểm tra Z-Index Pre-Flight');
    await expect(aiInput).toHaveValue('Kiểm tra Z-Index Pre-Flight');

    // Collapse header back & close cookie banner for crisp workspace screenshot or capture with full state
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'preflight_desktop_app.png'),
      fullPage: false,
    });

    // Verify collapse toggle restores singularity cleanly
    await page.locator('[data-testid*="ai-close-drawer-btn"], [aria-label="Đóng cửa sổ"]').first().click();
    await page.getByTestId('header-collapse-btn').click();
    await expect(capsule).toBeVisible();
    await expect(fullHeader).toHaveAttribute('aria-hidden', 'true');
  });

  test('Desktop /billing: 6-row comparison matrix (✓ / —, zero ❌), no AdminCouponManager, no prod sandbox', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await setupHermeticContext(page, { user: STANDARD_USER });

    await page.goto('/billing', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('billing-view')).toBeVisible();

    // No AdminCouponManager leaked on /billing
    await expect(page.getByTestId('admin-coupon-manager')).toHaveCount(0);

    // No prod sandbox button when running against production preview build
    const isViteDev = await page.evaluate(() => Boolean(document.querySelector('script[src*="/@vite/client"]')));
    if (!isViteDev) {
      await expect(page.getByTestId('btn-activate-pro-sandbox')).toHaveCount(0);
    }

    // Expand streamlined 6-row comparison matrix
    const toggleBtn = page.getByTestId('toggle-comparison-table-btn');
    await expect(toggleBtn).toBeVisible();
    await toggleBtn.click();

    const rows = page.getByTestId('billing-comparison-section').locator('tbody tr');
    await expect(rows).toHaveCount(6);

    // Verify zero ❌ across the entire /billing view and presence of ✓ (SVG) & —
    const billingText = await page.getByTestId('billing-view').innerText();
    expect(billingText).not.toContain('❌');
    expect(billingText).toContain('—');
    const checkIconsCount = await page.getByTestId('billing-comparison-section').locator('tbody svg').count();
    expect(checkIconsCount).toBeGreaterThan(0);

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'preflight_desktop_billing.png'),
      fullPage: false,
    });
  });

  test('Desktop /admin & Step 5 (Founder VIP): 403 guard for non-admin, 6-tab Admin Console & 0 upgrade banners for Founder', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // A. Non-admin user gets 403 guard on /admin
    await setupHermeticContext(page, { user: STANDARD_USER });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByTestId('admin-forbidden-card').or(page.getByText(/403|Không có quyền/i)).first()
    ).toBeVisible({
      timeout: 5000,
    });
    await expect(page.locator('[data-testid="admin-console-tabs"], [role="tablist"]')).toHaveCount(0);

    // B. Founder (namho03052k9@gmail.com with app_metadata: { role: 'founder' }) sees 6-tab Admin Console
    await setupHermeticContext(page, { user: FOUNDER_USER });
    await page.goto('/admin', { waitUntil: 'domcontentloaded' });
    const tabs = page.locator('[data-testid^="admin-tab-"], [role="tab"]');
    await expect(tabs).toHaveCount(6, { timeout: 5000 });

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'preflight_desktop_admin.png'),
      fullPage: false,
    });

    // C. Step 5 — Founder on /app sees Credits ∞ and 0 upgrade banners in SpacesWidget
    await page.goto('/app', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('workspace-root')).toBeVisible();
    await expect(page.getByTestId('capsule-credits-btn')).toContainText('∞');

    await page.getByTestId('dock-btn-spaces').click();
    const spacesWidget = page.getByTestId('spaces-widget');
    await expect(spacesWidget).toBeVisible();
    await expect(page.getByTestId('spaces-pro-upgrade-btn')).toHaveCount(0);
    await expect(page.getByTestId('spaces-pro-item')).toHaveCount(0);
  });
});

// ============================================================================
// MOBILE 390×844 PRE-FLIGHT & VISUAL AUDIT (STEP 2: SAFE AREA & FLOW)
// ============================================================================
test.describe('Pre-Flight UI Audit — Mobile 390x844', () => {
  test.use({
    viewport: { width: 390, height: 844 },
    userAgent: devices['Pixel 7'].userAgent,
    isMobile: true,
    hasTouch: true,
  });

  test('Mobile 390x844: MobileWebPortal renders cleanly with >=44px targets & 0 overflow', async ({ page }) => {
    await setupHermeticContext(page, { user: null });
    await page.goto('/app', { waitUntil: 'domcontentloaded' });

    const portal = page.getByTestId('mobile-web-portal');
    await expect(portal).toBeVisible();
    await assertNoHorizontalOverflow(page, 'MobileWebPortal (/app)');

    // Verify all portal primary nav links meet >=44x44px touch target invariant
    const portalLinks = portal.locator('nav a, nav button');
    const linkCount = await portalLinks.count();
    expect(linkCount).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < linkCount; i++) {
      const box = await portalLinks.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height, `Portal action ${i} height < 44px`).toBeGreaterThanOrEqual(44);
      expect(box!.width, `Portal action ${i} width < 44px`).toBeGreaterThanOrEqual(44);
    }

    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, 'preflight_mobile_portal.png'),
      fullPage: false,
    });
  });

  const MOBILE_AUDIT_ROUTES = ['/app?desktop=1', '/billing', '/settings', '/calendar', '/admin'] as const;

  for (const route of MOBILE_AUDIT_ROUTES) {
    test(`Mobile 390x844 ${route}: 0 horizontal overflow, safe clearance, >=44px touch targets, no cropped badges`, async ({
      page,
    }) => {
      await setupHermeticContext(page, { user: FOUNDER_USER });
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(300);

      await assertNoHorizontalOverflow(page, `Mobile ${route}`);

      // Verify /app?desktop=1 preserves pb-28 bottom clearance for DockBar
      if (route === '/app?desktop=1') {
        const pb = await page
          .locator('main')
          .first()
          .evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
        expect(pb).toBeGreaterThanOrEqual(96);
      }

      // Verify visible primary interactive controls on mobile subviews meet >=44px tap targets
      if (route !== '/app?desktop=1') {
        const smallTargets = await page.evaluate(() => {
          const issues: Array<{ text: string; w: number; h: number }> = [];
          const candidates = document.querySelectorAll(
            'header[data-testid="mobile-subview-topbar"] button, [data-testid="billing-view"] button, [data-testid="admin-console-view"] button'
          );
          for (const el of candidates) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || cs.pointerEvents === 'none') continue;
            if (el.classList.contains('sr-only')) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.height < 44 || rect.width < 44) {
              issues.push({
                text: (el.textContent || el.getAttribute('aria-label') || el.getAttribute('data-testid') || '').trim(),
                w: Math.round(rect.width),
                h: Math.round(rect.height),
              });
            }
          }
          return issues;
        });
        expect(smallTargets, `Sub-44px mobile touch targets on ${route}: ${JSON.stringify(smallTargets)}`).toEqual([]);
      }

      // Verify visible pill/badge elements are not horizontally clipped inside their own box
      const croppedBadges = await page.evaluate(() => {
        const cropped: string[] = [];
        const badges = document.querySelectorAll(
          '[data-testid*="badge"], [data-testid*="credits"]'
        );
        for (const el of badges) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.right > window.innerWidth + 1 || rect.left < -1) {
            cropped.push(el.getAttribute('data-testid') || el.textContent || 'badge');
          }
        }
        return cropped;
      });
      expect(croppedBadges, `Cropped badges on ${route}`).toEqual([]);

      if (route === '/billing') {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, 'preflight_mobile_billing.png'),
          fullPage: false,
        });
      }
    });
  }
});
