import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAiStore, AI_PLAN_LIMITS } from '../../src/stores/useAiStore';

describe('Free vs Purchased Credits Separation', () => {
  beforeEach(() => {
    useAiStore.setState({
      aiPlan: 'free',
      aiCreditsBalance: 100,
      freeCredits: 50,
      purchasedCredits: 50,
      lastMonthlyReset: 0,
      lastWeeklyReset: 0,
    });
  });

  it('checkMonthlyReset resets freeCredits to 50 while preserving purchasedCredits (total = 100)', () => {
    const now = new Date('2026-11-28T10:00:00Z').getTime();
    const didReset = useAiStore.getState().checkMonthlyReset(now);
    expect(didReset).toBe(true);
    const state = useAiStore.getState();
    expect(state.freeCredits).toBe(AI_PLAN_LIMITS.free);
    expect(state.purchasedCredits).toBe(50);
    expect(state.aiCreditsBalance).toBe(100);
  });

  it('checkMonthlyReset preserves legacy excess balance even if purchasedCredits started at 0', () => {
    useAiStore.setState({
      aiPlan: 'free',
      aiCreditsBalance: 100,
      freeCredits: 50,
      purchasedCredits: 0,
      lastMonthlyReset: 0,
    });
    const now = new Date('2026-11-28T10:00:00Z').getTime();
    useAiStore.getState().checkMonthlyReset(now);
    const state = useAiStore.getState();
    expect(state.purchasedCredits).toBe(50);
    expect(state.aiCreditsBalance).toBe(100);
  });

  it('checkWeeklyReset on lifetime preserves purchasedCredits above 1000', () => {
    useAiStore.setState({
      aiPlan: 'lifetime',
      aiCreditsBalance: 1200,
      freeCredits: 800,
      purchasedCredits: 200,
      lastWeeklyReset: 0,
    });
    const now = new Date('2026-11-28T10:00:00Z').getTime();
    const didReset = useAiStore.getState().checkWeeklyReset(now);
    expect(didReset).toBe(true);
    const state = useAiStore.getState();
    expect(state.freeCredits).toBe(1000);
    expect(state.purchasedCredits).toBe(200);
    expect(state.aiCreditsBalance).toBe(1200);
  });

  it('deductCredits consumes freeCredits first before touching purchasedCredits', () => {
    useAiStore.getState().deductCredits(30);
    let state = useAiStore.getState();
    expect(state.freeCredits).toBe(20);
    expect(state.purchasedCredits).toBe(50);
    expect(state.aiCreditsBalance).toBe(70);

    // Deduct 30 more: remaining 20 free + 10 purchased
    useAiStore.getState().deductCredits(30);
    state = useAiStore.getState();
    expect(state.freeCredits).toBe(0);
    expect(state.purchasedCredits).toBe(40);
    expect(state.aiCreditsBalance).toBe(40);
  });
});
