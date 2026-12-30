import { ProfileService } from './profileService';
import { useLayoutStore } from '../stores/useLayoutStore';
import { useTimerStore } from '../stores/useTimerStore';
import { useAudioStore } from '../stores/useAudioStore';
import { useBackgroundStore } from '../stores/useBackgroundStore';
import { useAuthStore } from '../stores/useAuthStore';
import { DockPosition, DockSize, GlassSettings, ThemeAccent, WidgetId, WidgetState, WorkspaceDensity } from '../types/layout';
import { AmbientEffectType, VideoQualityMode } from '../types/background';

export interface SavedWidgetLayoutSnapshot {
  x: number;
  y: number;
  width: number;
  height: number;
  isOpen: boolean;
  isCollapsed?: boolean;
  zIndex?: number;
}

export interface SavedWorkspaceLayout {
  widgets: Partial<Record<WidgetId, SavedWidgetLayoutSnapshot>>;
  isHeaderExpanded?: boolean;
  isEcoMode?: boolean;
  dockAutoHide?: boolean;
  density?: WorkspaceDensity;
  glassSettings?: GlassSettings;
}

export interface SavedBackgroundSettings {
  activePresetId: string;
  blurLevel: number;
  brightnessLevel: number;
  overlayOpacity: number;
  ambientEffect: AmbientEffectType;
  videoQuality: VideoQualityMode;
}

export interface UserCustomSettings {
  dock_position?: DockPosition;
  dock_size?: DockSize;
  theme?: ThemeAccent;
  volume?: number;
  hideEmailInRoom?: boolean;
  incognitoJoinRoom?: boolean;
  pomodoro_custom_times?: {
    pomodoroMinutes: number;
    shortBreakMinutes: number;
    longBreakMinutes: number;
    roundsBeforeLongBreak: number;
    autoTransition?: boolean;
  };
  selected_chime?: string;
  workspace_layout?: SavedWorkspaceLayout;
  background?: SavedBackgroundSettings;
  updated_at?: number;
  last_modified?: number;
}

export const USER_SETTINGS_KEY_PREFIX = 'pomofocus_user_settings_';
export const USER_SETTINGS_TS_PREFIX = 'pomofocus_user_settings_ts_';

let saveDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSavePayload: { userId: string; settings: UserCustomSettings } | null = null;

function getTimestampKey(userId: string): string {
  return `${USER_SETTINGS_TS_PREFIX}${userId || 'guest'}`;
}

function readTimestamp(userId: string): number {
  if (typeof window === 'undefined' || !window.localStorage) return 0;
  try {
    const raw = localStorage.getItem(getTimestampKey(userId));
    if (raw) {
      const parsed = parseInt(raw, 10);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }
  } catch {}
  return 0;
}

function writeTimestamp(userId: string, ts: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(getTimestampKey(userId), String(ts));
  } catch {}
}

export function buildWorkspaceLayoutSnapshot(): SavedWorkspaceLayout {
  const layout = useLayoutStore.getState();
  const widgets: Partial<Record<WidgetId, SavedWidgetLayoutSnapshot>> = {};
  for (const [id, w] of Object.entries(layout.widgets || {})) {
    if (!w) continue;
    widgets[id as WidgetId] = {
      x: Math.round(w.x),
      y: Math.round(w.y),
      width: Math.round(w.width),
      height: Math.round(w.height),
      isOpen: Boolean(w.isOpen),
      isCollapsed: Boolean(w.isCollapsed),
      zIndex: w.zIndex,
    };
  }
  return {
    widgets,
    isHeaderExpanded: Boolean(layout.isHeaderExpanded),
    isEcoMode: Boolean(layout.isEcoMode),
    dockAutoHide: Boolean(layout.dockAutoHide),
    density: layout.density,
    glassSettings: layout.glassSettings,
  };
}

export function buildBackgroundSnapshot(): SavedBackgroundSettings {
  const bg = useBackgroundStore.getState();
  return {
    activePresetId: bg.activePresetId === 'custom' ? 'deep-space' : bg.activePresetId,
    blurLevel: bg.blurLevel,
    brightnessLevel: bg.brightnessLevel,
    overlayOpacity: bg.overlayOpacity,
    ambientEffect: bg.ambientEffect,
    videoQuality: bg.videoQuality,
  };
}

export const userSettingsService = {
  /**
   * Thu thập cài đặt, bố cục widget /app và nền hiện tại của người dùng.
   */
  collectCurrent(userId = 'guest'): UserCustomSettings {
    const layout = useLayoutStore.getState();
    const timer = useTimerStore.getState().settings;
    const audio = useAudioStore.getState();
    const currentUser = (() => {
      try {
        return useAuthStore.getState().user;
      } catch {
        return null;
      }
    })();
    const lastModified = readTimestamp(userId) || Date.now();

    return {
      dock_position: layout.dockPosition,
      dock_size: layout.dockSize,
      theme: layout.themeAccent,
      volume: audio.settings?.masterVolume ?? 80,
      ...(currentUser && currentUser.id === userId
        ? {
            hideEmailInRoom: Boolean(currentUser.hideEmailInRoom),
            incognitoJoinRoom: Boolean(currentUser.incognitoJoinRoom),
          }
        : {}),
      pomodoro_custom_times: {
        pomodoroMinutes: timer.pomodoroMinutes,
        shortBreakMinutes: timer.shortBreakMinutes,
        longBreakMinutes: timer.longBreakMinutes,
        roundsBeforeLongBreak: timer.roundsBeforeLongBreak,
        autoTransition: Boolean(timer.autoTransition),
      },
      selected_chime: audio.settings?.selectedChime,
      workspace_layout: buildWorkspaceLayoutSnapshot(),
      background: buildBackgroundSnapshot(),
      updated_at: lastModified,
      last_modified: lastModified,
    };
  },

  /**
   * Áp dụng toàn bộ cài đặt, bố cục sắp xếp /app và nền đã lưu vào các store.
   */
  applySettings(settings: UserCustomSettings | null | undefined, userId?: string): void {
    if (!settings || typeof settings !== 'object') return;

    // 1. Cài đặt Dock & Theme
    const layout = useLayoutStore.getState();
    if (settings.dock_position && settings.dock_position !== layout.dockPosition) {
      layout.setDockPosition(settings.dock_position);
    }
    if (settings.dock_size && settings.dock_size !== layout.dockSize) {
      layout.setDockSize(settings.dock_size);
    }
    if (settings.theme && settings.theme !== layout.themeAccent) {
      layout.setThemeAccent(settings.theme);
    }

    // 2. Bố cục sắp xếp trang /app (vị trí, kích thước, trạng thái mở/thu gọn từng widget)
    if (settings.workspace_layout && typeof settings.workspace_layout === 'object') {
      const ws = settings.workspace_layout;
      const currentWidgets = { ...useLayoutStore.getState().widgets };
      let widgetChanged = false;
      if (ws.widgets && typeof ws.widgets === 'object') {
        for (const [id, snap] of Object.entries(ws.widgets)) {
          const existing = currentWidgets[id as WidgetId];
          if (!existing || !snap) continue;
          currentWidgets[id as WidgetId] = {
            ...existing,
            x: typeof snap.x === 'number' ? snap.x : existing.x,
            y: typeof snap.y === 'number' ? snap.y : existing.y,
            width: typeof snap.width === 'number' ? snap.width : existing.width,
            height: typeof snap.height === 'number' ? snap.height : existing.height,
            isOpen: typeof snap.isOpen === 'boolean' ? snap.isOpen : existing.isOpen,
            isCollapsed: typeof snap.isCollapsed === 'boolean' ? snap.isCollapsed : existing.isCollapsed,
            zIndex: typeof snap.zIndex === 'number' ? snap.zIndex : existing.zIndex,
          } as WidgetState;
          widgetChanged = true;
        }
      }
      const patch: Partial<ReturnType<typeof useLayoutStore.getState>> = {};
      if (widgetChanged) patch.widgets = currentWidgets;
      if (typeof ws.isHeaderExpanded === 'boolean') patch.isHeaderExpanded = ws.isHeaderExpanded;
      if (typeof ws.isEcoMode === 'boolean') patch.isEcoMode = ws.isEcoMode;
      if (typeof ws.dockAutoHide === 'boolean') patch.dockAutoHide = ws.dockAutoHide;
      if (ws.density) patch.density = ws.density;
      if (ws.glassSettings) patch.glassSettings = ws.glassSettings;
      if (Object.keys(patch).length > 0) {
        useLayoutStore.setState(patch);
      }
    }

    // 3. Hình nền & chất lượng video
    if (settings.background && typeof settings.background === 'object') {
      const bg = useBackgroundStore.getState();
      if (settings.background.activePresetId) bg.selectPreset(settings.background.activePresetId);
      if (typeof settings.background.blurLevel === 'number') bg.setBlur(settings.background.blurLevel);
      if (typeof settings.background.brightnessLevel === 'number') bg.setBrightness(settings.background.brightnessLevel);
      if (typeof settings.background.overlayOpacity === 'number') bg.setOverlayOpacity(settings.background.overlayOpacity);
      if (settings.background.ambientEffect) bg.setAmbientEffect(settings.background.ambientEffect);
      if (settings.background.videoQuality) bg.setVideoQuality(settings.background.videoQuality);
    }

    // 4. Cài đặt thời gian đồng hồ Pomodoro
    if (settings.pomodoro_custom_times) {
      useTimerStore.getState().updateSettings({
        pomodoroMinutes: settings.pomodoro_custom_times.pomodoroMinutes,
        shortBreakMinutes: settings.pomodoro_custom_times.shortBreakMinutes,
        longBreakMinutes: settings.pomodoro_custom_times.longBreakMinutes,
        roundsBeforeLongBreak: settings.pomodoro_custom_times.roundsBeforeLongBreak,
        ...(typeof settings.pomodoro_custom_times.autoTransition === 'boolean'
          ? { autoTransition: settings.pomodoro_custom_times.autoTransition }
          : {}),
      });
    }

    // 5. Âm lượng tổng & chuông báo
    if (typeof settings.volume === 'number') {
      try {
        useAudioStore.getState().setMasterVolume(settings.volume);
      } catch {}
    }
    if (settings.selected_chime) {
      try {
        useAudioStore.getState().setSelectedChime(settings.selected_chime as any);
      } catch {}
    }

    // 6. Bảo toàn & khôi phục cài đặt quyền riêng tư Meet từ Cloud (hideEmailInRoom, incognitoJoinRoom)
    if (
      typeof settings.hideEmailInRoom === 'boolean' ||
      typeof settings.incognitoJoinRoom === 'boolean'
    ) {
      try {
        useAuthStore.setState((state) => {
          if (!state.user || (userId && state.user.id !== userId)) return state;
          return {
            user: {
              ...state.user,
              ...(typeof settings.hideEmailInRoom === 'boolean' ? { hideEmailInRoom: settings.hideEmailInRoom } : {}),
              ...(typeof settings.incognitoJoinRoom === 'boolean' ? { incognitoJoinRoom: settings.incognitoJoinRoom } : {}),
            },
          };
        });
      } catch {}
    }

    const ts = settings.updated_at || settings.last_modified;
    if (ts && userId) {
      writeTimestamp(userId, ts);
    }
  },

  /**
   * Lưu cài đặt + bố cục + nền theo đúng userId lên Supabase Cloud (profiles.settings).
   * Trả về boolean thực tế khi immediate=true; mặc định debounce 450ms kèm giữ pending payload để flush khi rời trang.
   */
  async saveSettings(
    userId: string,
    partial?: Partial<UserCustomSettings>,
    options?: { immediate?: boolean }
  ): Promise<boolean> {
    if (!userId || userId === 'guest') return false;

    const now = Date.now();
    writeTimestamp(userId, now);

    const current = this.collectCurrent(userId);
    const merged: UserCustomSettings = {
      ...current,
      ...(partial || {}),
      updated_at: now,
      last_modified: now,
    };

    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        localStorage.setItem(`${USER_SETTINGS_KEY_PREFIX}${userId}`, JSON.stringify(merged));
      } catch {}
    }

    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }

    const persistNow = async (): Promise<boolean> => {
      pendingSavePayload = null;
      try {
        const ok = await ProfileService.updateFields(userId, {
          settings: merged as Record<string, any>,
        });
        if (!ok) {
          console.warn('[userSettingsService] Supabase từ chối lưu settings:', ProfileService.lastUpdateError);
        }
        return ok;
      } catch (err) {
        console.warn('[userSettingsService] Lỗi lưu settings lên Supabase Cloud:', err);
        return false;
      }
    };

    if (options?.immediate) {
      return await persistNow();
    }

    pendingSavePayload = { userId, settings: merged };
    saveDebounceTimer = setTimeout(() => {
      void persistNow();
    }, 450);
    return true;
  },

  /**
   * Đẩy ngay bản lưu đang chờ debounce lên Supabase Cloud (dùng khi rời trang / trước reload).
   */
  async flushPendingSave(): Promise<boolean> {
    if (!pendingSavePayload) return true;
    const { userId, settings } = pendingSavePayload;
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    pendingSavePayload = null;
    try {
      return await ProfileService.updateFields(userId, {
        settings: settings as Record<string, any>,
      });
    } catch {
      return false;
    }
  },

  loadLocalSettings(userId: string): UserCustomSettings | null {
    if (!userId || typeof window === 'undefined' || !window.localStorage) return null;
    try {
      const raw = localStorage.getItem(`${USER_SETTINGS_KEY_PREFIX}${userId}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  /**
   * Hợp nhất cài đặt theo đúng userId (KHÔNG dùng timestamp toàn cục của tài khoản khác).
   */
  async mergeSettingsOnLogin(
    userId: string,
    cloudSettings?: UserCustomSettings | null,
    cloudUpdatedAtIso?: string
  ): Promise<void> {
    if (!userId) return;

    // Chỉ đọc timestamp của chính userId này — tránh rò rỉ cài đặt từ tài khoản A sang tài khoản B!
    const localTimestamp = readTimestamp(userId);

    let cloudTimestamp = 0;
    if (cloudSettings) {
      cloudTimestamp = cloudSettings.updated_at || cloudSettings.last_modified || 0;
    }
    if (!cloudTimestamp && cloudUpdatedAtIso) {
      const parsed = new Date(cloudUpdatedAtIso).getTime();
      if (!Number.isNaN(parsed)) {
        cloudTimestamp = parsed;
      }
    }

    // Nếu Cloud chưa có settings: khôi phục cache riêng của userId này (nếu có) rồi đẩy lên Cloud
    if (!cloudSettings) {
      const localOwn = this.loadLocalSettings(userId);
      if (localOwn) {
        this.applySettings(localOwn, userId);
        await this.saveSettings(userId, localOwn);
      } else {
        await this.saveSettings(userId);
      }
      return;
    }

    if (localTimestamp > 0 && localTimestamp > cloudTimestamp) {
      const localOwn = this.loadLocalSettings(userId);
      if (localOwn) {
        this.applySettings(localOwn, userId);
        await this.saveSettings(userId, localOwn);
        return;
      }
      await this.saveSettings(userId);
    } else {
      this.applySettings(cloudSettings, userId);
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          localStorage.setItem(`${USER_SETTINGS_KEY_PREFIX}${userId}`, JSON.stringify(cloudSettings));
        } catch {}
      }
      if (cloudTimestamp > 0) {
        writeTimestamp(userId, cloudTimestamp);
      }
    }
  },

  /**
   * Hủy timer lưu chờ và đặt lại các store về mặc định khi đăng xuất
   * để đảm bảo 0 dữ liệu tài khoản A rò sang tài khoản B trên cùng máy.
   */
  resetLocalStateForLogout(): void {
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    pendingSavePayload = null;
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.removeItem('pomofocus_user_settings_last_modified');
      }
    } catch {}
    try {
      useLayoutStore.getState().resetLayout();
    } catch {}
    try {
      useBackgroundStore.getState().resetBackground();
    } catch {}
  },
};
