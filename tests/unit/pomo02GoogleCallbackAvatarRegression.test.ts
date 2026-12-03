import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { db } from '../../src/db';
import { supabase } from '../../src/lib/supabase';
import { authService } from '../../src/services/authService';
import { ProfileService, localProfileCache, type CloudProfile } from '../../src/services/profileService';
import { useAuthStore } from '../../src/stores/useAuthStore';

const MOCK_EMAIL = 'mock-student@example.test';
const MOCK_CUSTOM_AVATAR =
  'https://mock-supabase.example.test/storage/v1/object/public/avatars/u-canonical/custom-1700000000.png';
const MOCK_GOOGLE_PIC_1 = 'https://lh3.googleusercontent.com/a/mock-google-photo-v1=s96-c';
const MOCK_GOOGLE_PIC_2 = 'https://lh3.googleusercontent.com/a/mock-google-photo-v2=s96-c';

function toBase64UrlUnpadded(json: Record<string, unknown>): string {
  const bytes = new TextEncoder().encode(JSON.stringify(json));
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = toBase64UrlUnpadded({ alg: 'HS256', typ: 'JWT' });
  const body = toBase64UrlUnpadded(payload);
  return `${header}.${body}.mock-signature-segment`;
}

function mockProfilesTable(
  profileById: Record<string, CloudProfile | null>,
  profileByEmail: Record<string, CloudProfile | null>,
  upsertCapture?: CloudProfile[]
) {
  const realFrom = supabase.from.bind(supabase);
  return vi.spyOn(supabase, 'from').mockImplementation((table: string) => {
    if (table !== 'profiles') {
      return realFrom(table);
    }

    const buildQuery = (rowsSource: 'profiles') => {
      let filterCol: string | null = null;
      let filterVal: unknown = null;

      const executeSelect = async () => {
        if (filterCol === 'id' || filterCol === 'google_id') {
          const found = profileById[String(filterVal)] || null;
          return { data: found, error: null };
        }
        if (filterCol === 'email') {
          const key = String(filterVal || '').trim().toLowerCase();
          const found = profileByEmail[key] || null;
          return { data: found, error: null };
        }
        return { data: null, error: null };
      };

      const chain: any = {
        select: () => chain,
        eq: (col: string, val: unknown) => {
          filterCol = col;
          filterVal = val;
          return chain;
        },
        maybeSingle: () => executeSelect(),
        single: () => executeSelect(),
        upsert: async (payload: CloudProfile) => {
          upsertCapture?.push(payload);
          const existing =
            (payload.id && profileById[payload.id]) ||
            (payload.email && profileByEmail[String(payload.email).toLowerCase()]) ||
            ({} as CloudProfile);
          const merged: CloudProfile = Object.assign(existing, payload);
          if (merged.id) profileById[merged.id] = merged;
          if (merged.google_id) profileById[merged.google_id] = merged;
          if (merged.email) profileByEmail[merged.email.toLowerCase()] = merged;
          return { data: merged, error: null };
        },
        update: (patch: Partial<CloudProfile>) => {
          const updateChain: any = {
            eq: async (col: string, val: unknown) => {
              const target =
                col === 'id'
                  ? profileById[String(val)]
                  : profileByEmail[String(val || '').toLowerCase()];
              if (target) {
                Object.assign(target, patch);
              }
              return { data: target ? [target] : [], error: null };
            }
          };
          return updateChain;
        }
      };
      return chain;
    };

    return buildQuery('profiles');
  });
}

describe('POMO-02 Google OAuth Callback Custom Avatar Retention Regression (Mocked)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    localProfileCache.clear();
    window.history.replaceState(null, '', '/app');

    try {
      await db.notes.clear();
      await db.tasks.clear();
      await db.projects.clear();
      await db.focus_sessions.clear();
    } catch {}

    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isLoggedIn: false,
      isLoading: false,
      isGoogleLoading: false,
      error: null,
      requires2Fa: false,
      is2faPending: false,
      pending2FaUser: null
    });

    // Block any real network traffic during unit regression tests
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      throw new Error(`Unexpected live network call blocked in mock test: ${url}`);
    }) as any;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.history.replaceState(null, '', '/app');
    vi.restoreAllMocks();
  });

  it('retains custom avatar & unpadded-JWT decoding on Web Google OAuth hash redirect callback', async () => {
    const cloudProfile: CloudProfile = {
      id: 'u-canonical',
      email: MOCK_EMAIL,
      display_name: 'Mock Student',
      avatar_url: MOCK_CUSTOM_AVATAR,
      custom_avatar_url: MOCK_CUSTOM_AVATAR,
      has_custom_avatar: true,
      role: 'user',
      plan: 'free',
      badge: 'Thành viên Free'
    };
    mockProfilesTable({ 'u-canonical': cloudProfile }, { [MOCK_EMAIL]: cloudProfile });

    // Intentionally build payload with unpadded Base64Url length % 4 !== 0
    const googleJwt = makeFakeJwt({
      sub: 'u-canonical',
      email: MOCK_EMAIL,
      exp: Math.floor(Date.now() / 1000) + 3600,
      user_metadata: {
        full_name: 'Mock Student',
        picture: MOCK_GOOGLE_PIC_1,
        avatar_url: MOCK_GOOGLE_PIC_1
      }
    });
    expect(googleJwt.split('.')[1].length % 4).not.toBe(0);

    window.history.replaceState(
      null,
      '',
      `/app#access_token=${encodeURIComponent(googleJwt)}&refresh_token=mock-rt-1&expires_in=3600&token_type=bearer`
    );

    const { data } = await supabase.auth.getSession();
    expect(data.session?.access_token).toBe(googleJwt);
    expect(data.session?.user?.id).toBe('u-canonical');

    await useAuthStore.getState().syncUserFromSupabase(data.session!.user);

    await vi.waitFor(() => {
      expect(useAuthStore.getState().user?.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    });

    const stateUser = useAuthStore.getState().user;
    expect(stateUser?.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(stateUser?.customAvatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(stateUser?.hasCustomAvatar).toBe(true);

    const savedAppSession = JSON.parse(localStorage.getItem('pomodoro_study_auth_session') || '{}');
    expect(savedAppSession.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(savedAppSession.customAvatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(savedAppSession.hasCustomAvatar).toBe(true);

    const savedSbSession = JSON.parse(localStorage.getItem('sb_auth_session') || '{}');
    expect(savedSbSession.access_token).toBe(googleJwt);
    expect(savedSbSession.access_token.split('.')).toHaveLength(3);
  });

  it('keeps custom avatar and 3-part JWT across Google login -> upload/saveSession (8d7b0fe) -> logout -> second Google callback', async () => {
    const cloudProfile: CloudProfile = {
      id: 'u-canonical',
      email: MOCK_EMAIL,
      display_name: 'Mock Student',
      avatar_url: MOCK_GOOGLE_PIC_1,
      custom_avatar_url: null,
      has_custom_avatar: false,
      role: 'user',
      plan: 'free',
      badge: 'Thành viên Free'
    };
    const upserts: CloudProfile[] = [];
    mockProfilesTable({ 'u-canonical': cloudProfile }, { [MOCK_EMAIL]: cloudProfile }, upserts);

    const firstJwt = makeFakeJwt({
      sub: 'u-canonical',
      email: MOCK_EMAIL,
      exp: Math.floor(Date.now() / 1000) + 3600,
      user_metadata: {
        full_name: 'Mock Student',
        picture: MOCK_GOOGLE_PIC_1
      }
    });

    // 1. First Google OAuth callback
    window.history.replaceState(
      null,
      '',
      `/app#access_token=${encodeURIComponent(firstJwt)}&refresh_token=mock-rt-1&expires_in=3600`
    );
    const firstSession = await supabase.auth.getSession();
    await useAuthStore.getState().syncUserFromSupabase(firstSession.data.session!.user);
    await vi.waitFor(() => {
      expect(localProfileCache.size).toBeGreaterThan(0);
    });
    expect(useAuthStore.getState().user?.avatarUrl).toBe(MOCK_GOOGLE_PIC_1);

    // 2. User uploads custom avatar -> updates cloud & calls authService.saveSession (8d7b0fe)
    cloudProfile.avatar_url = MOCK_CUSTOM_AVATAR;
    cloudProfile.custom_avatar_url = MOCK_CUSTOM_AVATAR;
    cloudProfile.has_custom_avatar = true;

    authService.saveSession({
      ...useAuthStore.getState().user!,
      avatarUrl: MOCK_CUSTOM_AVATAR,
      customAvatarUrl: MOCK_CUSTOM_AVATAR,
      hasCustomAvatar: true
    });

    const sbAfterSave = JSON.parse(localStorage.getItem('sb_auth_session') || '{}');
    expect(sbAfterSave.access_token).toBe(firstJwt);
    expect(sbAfterSave.access_token.split('.')).toHaveLength(3);

    // 3. User signs out
    await useAuthStore.getState().logout();
    expect(localStorage.getItem('sb_auth_session')).toBeNull();
    expect(localStorage.getItem('pomodoro_study_auth_session')).toBeNull();
    expect(localProfileCache.size).toBe(0);

    // 4. User signs back in with Google callback carrying newer Google picture
    const secondJwt = makeFakeJwt({
      sub: 'u-canonical',
      email: MOCK_EMAIL,
      exp: Math.floor(Date.now() / 1000) + 7200,
      user_metadata: {
        full_name: 'Mock Student',
        picture: MOCK_GOOGLE_PIC_2,
        avatar_url: MOCK_GOOGLE_PIC_2
      }
    });
    window.history.replaceState(
      null,
      '',
      `/app#access_token=${encodeURIComponent(secondJwt)}&refresh_token=mock-rt-2&expires_in=3600`
    );

    const events: string[] = [];
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      events.push(event);
      if (session?.user) {
        useAuthStore.getState().syncUserFromSupabase(session.user);
      }
    });

    // Wait for async syncUserFromSupabase triggered inside listener
    await vi.waitFor(() => {
      expect(useAuthStore.getState().user?.customAvatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    });
    sub.subscription.unsubscribe();

    expect(events).toContain('SIGNED_IN');
    expect(useAuthStore.getState().user?.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(useAuthStore.getState().user?.avatarUrl).not.toBe(MOCK_GOOGLE_PIC_2);

    const sbAfterRelogin = JSON.parse(localStorage.getItem('sb_auth_session') || '{}');
    expect(sbAfterRelogin.access_token).toBe(secondJwt);
    const appAfterRelogin = JSON.parse(localStorage.getItem('pomodoro_study_auth_session') || '{}');
    expect(appAfterRelogin.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(appAfterRelogin.hasCustomAvatar).toBe(true);
    // Cloud custom avatar was never overwritten by Google photo in upsert
    expect(upserts.every((row) => row.avatar_url !== MOCK_GOOGLE_PIC_2)).toBe(true);
  });

  it('retains custom avatar even when Google Auth sub/id differs from canonical DB profile id on cold login', async () => {
    const cloudProfile: CloudProfile = {
      id: 'u-email-original',
      email: MOCK_EMAIL,
      display_name: 'Mock Student',
      avatar_url: MOCK_CUSTOM_AVATAR,
      custom_avatar_url: MOCK_CUSTOM_AVATAR,
      has_custom_avatar: true,
      role: 'user',
      plan: 'free',
      badge: 'Thành viên Free'
    };
    const upserts: CloudProfile[] = [];
    mockProfilesTable({ 'u-email-original': cloudProfile }, { [MOCK_EMAIL]: cloudProfile }, upserts);

    const googleJwtDifferentSub = makeFakeJwt({
      sub: 'u-google-sub-999',
      email: MOCK_EMAIL,
      exp: Math.floor(Date.now() / 1000) + 3600,
      user_metadata: {
        full_name: 'Mock Student',
        picture: MOCK_GOOGLE_PIC_2
      }
    });

    window.history.replaceState(
      null,
      '',
      `/app#access_token=${encodeURIComponent(googleJwtDifferentSub)}&refresh_token=mock-rt-3`
    );

    const { data } = await supabase.auth.getSession();
    await useAuthStore.getState().syncUserFromSupabase(data.session!.user);

    await vi.waitFor(() => {
      expect(useAuthStore.getState().user?.id).toBe('u-email-original');
    });

    const user = useAuthStore.getState().user;
    expect(user?.id).toBe('u-email-original');
    expect(user?.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(user?.customAvatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(user?.hasCustomAvatar).toBe(true);
    expect(upserts.every((u) => u.avatar_url === MOCK_CUSTOM_AVATAR)).toBe(true);
  });

  it('retains uploaded Storage avatar even if cloud row only has avatar_url populated (legacy custom_avatar_url null)', async () => {
    const cloudProfile: CloudProfile = {
      id: 'u-legacy',
      email: MOCK_EMAIL,
      display_name: 'Legacy User',
      avatar_url: MOCK_CUSTOM_AVATAR,
      custom_avatar_url: null,
      has_custom_avatar: false,
      role: 'user',
      plan: 'free',
      badge: 'Thành viên Free'
    };
    mockProfilesTable({ 'u-legacy': cloudProfile }, { [MOCK_EMAIL]: cloudProfile });

    const googleJwt = makeFakeJwt({
      sub: 'u-legacy',
      email: MOCK_EMAIL,
      exp: Math.floor(Date.now() / 1000) + 3600,
      user_metadata: {
        full_name: 'Legacy User',
        picture: MOCK_GOOGLE_PIC_1
      }
    });

    window.history.replaceState(
      null,
      '',
      `/app#access_token=${encodeURIComponent(googleJwt)}&refresh_token=mock-rt-legacy`
    );

    const { data } = await supabase.auth.getSession();
    await useAuthStore.getState().syncUserFromSupabase(data.session!.user);

    await vi.waitFor(() => {
      expect(useAuthStore.getState().user?.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    });
    expect(useAuthStore.getState().user?.hasCustomAvatar).toBe(true);
  });

  it('retains custom avatar when OAuth hash contains opaque ya29 access_token fetched via mocked userinfo', async () => {
    const cloudProfile: CloudProfile = {
      id: 'u-opaque',
      email: MOCK_EMAIL,
      display_name: 'Mock Student',
      avatar_url: MOCK_CUSTOM_AVATAR,
      custom_avatar_url: MOCK_CUSTOM_AVATAR,
      has_custom_avatar: true,
      role: 'user',
      plan: 'free',
      badge: 'Thành viên Free'
    };
    mockProfilesTable({ 'u-opaque': cloudProfile }, { [MOCK_EMAIL]: cloudProfile });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
        return new Response(
          JSON.stringify({
            sub: 'u-opaque',
            email: MOCK_EMAIL,
            name: 'Mock Student',
            picture: MOCK_GOOGLE_PIC_1
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch URL in opaque token test: ${url}`);
    }) as any;

    window.history.replaceState(
      null,
      '',
      '/app#access_token=ya29.mock_opaque_access_token&expires_in=3600&token_type=bearer'
    );

    const { data } = await supabase.auth.getSession();
    expect(data.session?.user?.email).toBe(MOCK_EMAIL);

    await useAuthStore.getState().syncUserFromSupabase(data.session!.user);
    expect(useAuthStore.getState().user?.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(useAuthStore.getState().user?.hasCustomAvatar).toBe(true);
  });

  it('retains custom avatar on Capacitor native deep-link callback (saveSession + syncUserFromSupabase)', async () => {
    const cloudProfile: CloudProfile = {
      id: 'u-native',
      email: MOCK_EMAIL,
      display_name: 'Native Student',
      avatar_url: MOCK_CUSTOM_AVATAR,
      custom_avatar_url: MOCK_CUSTOM_AVATAR,
      has_custom_avatar: true,
      role: 'user',
      plan: 'free',
      badge: 'Thành viên Free'
    };
    mockProfilesTable({ 'u-native': cloudProfile }, { [MOCK_EMAIL]: cloudProfile });

    const nativeJwt = makeFakeJwt({
      sub: 'u-native',
      email: MOCK_EMAIL,
      exp: Math.floor(Date.now() / 1000) + 3600,
      user_metadata: {
        full_name: 'Native Student',
        picture: MOCK_GOOGLE_PIC_2,
        avatar_url: MOCK_GOOGLE_PIC_2
      }
    });

    // Simulate App.tsx deep link extraction from pomofocus://oauth/callback#access_token=...&refresh_token=...
    const decodedUserPayload = JSON.parse(
      atob(nativeJwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))
    );
    const nativeSessionUser = {
      id: decodedUserPayload.sub,
      email: decodedUserPayload.email,
      user_metadata: decodedUserPayload.user_metadata
    };
    supabase.auth.saveSession({
      access_token: nativeJwt,
      refresh_token: 'mock-native-rt',
      user: nativeSessionUser
    });

    await useAuthStore.getState().syncUserFromSupabase(nativeSessionUser);

    await vi.waitFor(() => {
      expect(useAuthStore.getState().user?.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    });
    expect(useAuthStore.getState().user?.customAvatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(JSON.parse(localStorage.getItem('sb_auth_session') || '{}').access_token).toBe(nativeJwt);
  });

  it('authService.loginWithGoogle preserves custom avatar when Cloud returns custom profile or local session has one', async () => {
    const cloudProfile: CloudProfile = {
      id: 'u-gis',
      email: MOCK_EMAIL,
      display_name: 'GIS User',
      avatar_url: MOCK_CUSTOM_AVATAR,
      custom_avatar_url: MOCK_CUSTOM_AVATAR,
      has_custom_avatar: true,
      role: 'user',
      plan: 'free',
      badge: 'Thành viên Free'
    };
    mockProfilesTable({ 'u-gis': cloudProfile }, { [MOCK_EMAIL]: cloudProfile });

    // Pre-existing 3-part JWT in sb_auth_session should stay intact even if loginWithGoogle runs
    const existingJwt = makeFakeJwt({ sub: 'u-gis', email: MOCK_EMAIL });
    localStorage.setItem(
      'sb_auth_session',
      JSON.stringify({ access_token: existingJwt, refresh_token: 'mock-rt-gis', user: { id: 'u-gis', email: MOCK_EMAIL } })
    );

    const res = await authService.loginWithGoogle({
      sub: 'google-sub-gis',
      email: MOCK_EMAIL,
      name: 'GIS User',
      picture: MOCK_GOOGLE_PIC_2
    });

    expect(res.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(res.customAvatarUrl).toBe(MOCK_CUSTOM_AVATAR);
    expect(res.hasCustomAvatar).toBe(true);
    expect(JSON.parse(localStorage.getItem('sb_auth_session') || '{}').access_token).toBe(existingJwt);

    // Fallback check: even if fetchProfileByEmail returns null, existing local custom avatar is kept
    vi.spyOn(ProfileService, 'fetchProfileByEmail').mockResolvedValueOnce(null);
    vi.spyOn(ProfileService, 'ensureProfileForUser').mockResolvedValueOnce(cloudProfile);

    const resFallback = await authService.loginWithGoogle({
      sub: 'google-sub-gis',
      email: MOCK_EMAIL,
      name: 'GIS User',
      picture: MOCK_GOOGLE_PIC_2
    });
    expect(resFallback.avatarUrl).toBe(MOCK_CUSTOM_AVATAR);
  });

  it('prevents stale in-flight ensureProfileForUser from repopulating localProfileCache after logout', async () => {
    const cloudProfile: CloudProfile = {
      id: 'u-race',
      email: MOCK_EMAIL,
      display_name: 'Race User',
      avatar_url: MOCK_CUSTOM_AVATAR,
      custom_avatar_url: MOCK_CUSTOM_AVATAR,
      has_custom_avatar: true,
      role: 'user',
      plan: 'free'
    };

    let resolveEnsure!: (val: CloudProfile | null) => void;
    vi.spyOn(ProfileService, 'ensureProfileForUser').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveEnsure = resolve;
        })
    );

    const raceJwt = makeFakeJwt({
      sub: 'u-race',
      email: MOCK_EMAIL,
      user_metadata: { full_name: 'Race User', picture: MOCK_GOOGLE_PIC_1 }
    });
    window.history.replaceState(null, '', `/app#access_token=${encodeURIComponent(raceJwt)}&refresh_token=mock-rt-race`);
    const { data } = await supabase.auth.getSession();

    const pendingSync = useAuthStore.getState().syncUserFromSupabase(data.session!.user);
    await useAuthStore.getState().logout();

    // Even if in-flight ensureProfileForUser resolved and wrote to localProfileCache right as it settled,
    // epoch mismatch inside syncUserFromSupabase clears stale cache entries instead of resurrecting pre-logout profile.
    localProfileCache.set('u-race', cloudProfile);
    resolveEnsure(cloudProfile);
    await pendingSync;

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().user).toBeNull();
    expect(localProfileCache.size).toBe(0);
  });
});
