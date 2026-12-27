import { describe, it, expect } from 'vitest';
import {
  DEBUG_TESTER_EMAIL,
  isDebugTester,
  isAdminUser,
  isOwnerEmail,
  hasVipAccess,
  resolveLoginIdentifier,
} from '@/config/roles';
import { getSubscriptionBadge } from '@/utils/userBadge';
import fs from 'node:fs';
import path from 'node:path';

describe('Debug Tester Account Role & Trust Boundary', () => {
  it('resolves bare "debug" login identifier to the internal tester email', () => {
    expect(resolveLoginIdentifier('debug')).toBe(DEBUG_TESTER_EMAIL);
    expect(resolveLoginIdentifier('  DEBUG  ')).toBe(DEBUG_TESTER_EMAIL);
    expect(resolveLoginIdentifier('user@gmail.com')).toBe('user@gmail.com');
  });

  it('grants full feature access with Debug badge (NOT Pro/Founder) and NO /admin access', () => {
    const debugUser = {
      email: DEBUG_TESTER_EMAIL,
      plan: 'free',
      role: 'user',
    };

    expect(isDebugTester(debugUser.email)).toBe(true);
    expect(isOwnerEmail(debugUser.email)).toBe(false);
    expect(isAdminUser(debugUser)).toBe(false);
    expect(hasVipAccess(debugUser)).toBe(true);

    const badge = getSubscriptionBadge(debugUser);
    expect(badge.tier).toBe('debug');
    expect(badge.label).toBe('Debug');
  });

  it('does not hardcode passwords in roles.ts or authService.ts', () => {
    const rolesSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/config/roles.ts'), 'utf-8');
    const authSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/services/authService.ts'), 'utf-8');
    expect(rolesSrc).not.toContain('admin0305');
    expect(authSrc).not.toContain('admin0305');
  });
});
