/**
 * Subscription Badge & Entitlement Utility
 * Centralizes badge styling, tier categorization, and credits formatting
 * across Desktop and Mobile views (PlatformHeader, Dropdown, ProfileView, MobileAuthBottomSheet).
 * 
 * Rules:
 * 1. Founder VIP whitelist (OWNER_EMAILS) -> 'Founder VIP' badge (gold/amber styling), 100% unlocked features.
 * 2. Pro Plan -> 'Pro' badge (emerald styling).
 * 3. Free Plan -> 'Free' badge (zinc styling).
 */

import { OWNER_EMAILS, isOwnerEmail, isDebugTester, hasVipAccess } from '../config/roles';
export { OWNER_EMAILS, isOwnerEmail, isDebugTester, hasVipAccess };

export type SubscriptionTier = 'founder' | 'pro' | 'debug' | 'free';

export interface SubscriptionBadge {
  tier: SubscriptionTier;
  label: string;
  colorClass: string;
  badgeClass: string;
  icon: 'crown' | 'star' | 'user';
}

/**
 * Centralized function to obtain the standardized subscription badge for a user.
 * Guarantees state singularity across Header, Dropdown, ProfileView, and Mobile views.
 */
export function getSubscriptionBadge(user?: {
  email?: string | null;
  plan?: string | null;
  role?: string | null;
  isLifetime?: boolean;
  badge?: string | null;
  isOwner?: boolean;
} | null): SubscriptionBadge {
  if (!user) {
    return {
      tier: 'free',
      label: 'Free',
      colorClass: 'text-zinc-400 border-zinc-700/60 bg-zinc-800/60',
      badgeClass: 'px-2 py-0.5 rounded text-[10px] font-mono tracking-wider border border-zinc-800 bg-zinc-900/60 text-zinc-400',
      icon: 'user'
    };
  }

  const isOwner = Boolean(
    isOwnerEmail(user.email) ||
    user.role === 'founder' ||
    user.isOwner === true
  );

  if (isOwner) {
    return {
      tier: 'founder',
      label: 'Founder VIP',
      colorClass: 'text-zinc-300 border-zinc-400/40 bg-zinc-400/20',
      badgeClass: 'px-2 py-0.5 rounded text-[10px] font-mono tracking-wider border border-zinc-400/40 bg-zinc-400/20 text-zinc-300 shadow-sm',
      icon: 'crown'
    };
  }

  if (isDebugTester(user.email)) {
    return {
      tier: 'debug',
      label: 'Debug',
      colorClass: 'text-amber-200 border-amber-400/40 bg-amber-500/15',
      badgeClass: 'px-2 py-0.5 rounded text-[10px] font-mono tracking-wider border border-amber-400/40 bg-amber-500/15 text-amber-200',
      icon: 'star'
    };
  }

  if (hasVipAccess(user)) {
    return {
      tier: 'pro',
      label: 'Pro',
      colorClass: 'text-zinc-300 border-zinc-500/30 bg-zinc-500/20',
      badgeClass: 'px-2 py-0.5 rounded text-[10px] font-mono tracking-wider border border-zinc-500/30 bg-zinc-500/20 text-zinc-300',
      icon: 'star'
    };
  }

  return {
    tier: 'free',
    label: 'Free',
    colorClass: 'text-zinc-400 border-zinc-700/60 bg-zinc-800/60',
    badgeClass: 'px-2 py-0.5 rounded text-[10px] font-mono tracking-wider border border-zinc-800 bg-zinc-900/60 text-zinc-400',
    icon: 'user'
  };
}

/**
 * Formats AI credit balance and label according to user subscription status.
 */
export function formatUserCredits(
  credits: number | undefined | null,
  user?: { email?: string | null; role?: string | null; isLifetime?: boolean; isOwner?: boolean } | null
): { label: string; isUnlimited: boolean; balance: number } {
  const isFounder = Boolean(
    user && (isOwnerEmail(user.email) || user.role === 'founder' || user.isOwner === true)
  );
  if (isFounder) {
    return {
      label: 'Credits ∞',
      isUnlimited: true,
      balance: Infinity
    };
  }

  const validBalance = typeof credits === 'number' && Number.isFinite(credits) && !Number.isNaN(credits)
    ? Math.max(0, credits)
    : 50;

  return {
    label: `${validBalance.toLocaleString('vi-VN')} Credits`,
    isUnlimited: false,
    balance: validBalance
  };
}
