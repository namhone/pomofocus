import '../styles/satellitePages.css';
import React, { useEffect, useState, useMemo } from 'react';
import { db } from '../db';
import { getVietnamTodayDateKey } from '../utils/timezone';
import { useRouter } from '../services/router';
import { FocusSessionRecord } from '../types/timer';
import { MobileSubViewLayout } from './mobile/MobileSubViewLayout';
import { supabase } from '../lib/supabase';
import { useAuthStore } from '../stores/useAuthStore';
import {
  BarChart3,
  Flame,
  Clock,
  CheckCircle2,
  Calendar,
  Play,
  ListTodo,
  TrendingUp,
  Layout
} from 'lucide-react';

export interface ChartBarItem {
  label: string;
  minutes: number;
  sessions: number;
  isToday: boolean;
  dateKey?: string;
  endDateKey?: string;
}

export function computeTrendChartData(
  allSessions: FocusSessionRecord[],
  filter: '7days' | 'week' | 'month',
  referenceDate: Date = new Date()
): ChartBarItem[] {
  const sessionMap = new Map<string, { minutes: number; sessions: number }>();
  for (const session of allSessions) {
    if (session.phase === 'pomodoro') {
      const prev = sessionMap.get(session.dateString) || { minutes: 0, sessions: 0 };
      sessionMap.set(session.dateString, {
        minutes: prev.minutes + (session.durationMinutes || 25),
        sessions: prev.sessions + 1
      });
    }
  }

  const todayStr = getVietnamTodayDateKey(referenceDate);
  // Calendar arithmetic follows the same Vietnam date as the stored records.
  const calendarDate = new Date(`${todayStr}T00:00:00Z`);

  if (filter === '7days') {
    const dayNames = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const items: ChartBarItem[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(calendarDate);
      d.setUTCDate(calendarDate.getUTCDate() - i);
      const dateKey = d.toISOString().slice(0, 10);
      const data = sessionMap.get(dateKey) || { minutes: 0, sessions: 0 };
      const isToday = dateKey === todayStr;
      items.push({
        label: dayNames[d.getUTCDay()],
        minutes: data.minutes,
        sessions: data.sessions,
        isToday,
        dateKey
      });
    }
    return items;
  }

  if (filter === 'week') {
    const dayNamesWeek = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
    const current = new Date(calendarDate);
    const day = current.getUTCDay();
    const diff = current.getUTCDate() - day + (day === 0 ? -6 : 1); // Monday is start
    const monday = new Date(current.setUTCDate(diff));

    const items: ChartBarItem[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setUTCDate(monday.getUTCDate() + i);
      const dateKey = d.toISOString().slice(0, 10);
      const data = sessionMap.get(dateKey) || { minutes: 0, sessions: 0 };
      const isToday = dateKey === todayStr;
      items.push({
        label: dayNamesWeek[i],
        minutes: data.minutes,
        sessions: data.sessions,
        isToday,
        dateKey
      });
    }
    return items;
  }

  // filter === 'month'
  const year = calendarDate.getUTCFullYear();
  const month = calendarDate.getUTCMonth();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const currentDay = calendarDate.getUTCDate();

  const weeks = [
    { label: 'Tuần 1', start: 1, end: 7 },
    { label: 'Tuần 2', start: 8, end: 14 },
    { label: 'Tuần 3', start: 15, end: 21 },
    { label: 'Tuần 4', start: 22, end: 28 }
  ];
  if (daysInMonth > 28) {
    weeks.push({ label: 'Tuần 5', start: 29, end: daysInMonth });
  }

  return weeks.map((w) => {
    let minutes = 0;
    let sessions = 0;
    for (let day = w.start; day <= w.end; day++) {
      const dateKey = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
      const data = sessionMap.get(dateKey);
      if (data) {
        minutes += data.minutes;
        sessions += data.sessions;
      }
    }
    const isCurrentWeek = currentDay >= w.start && currentDay <= w.end;
    return {
      label: w.label,
      minutes,
      sessions,
      isToday: isCurrentWeek,
      dateKey: new Date(Date.UTC(year, month, w.start)).toISOString().slice(0, 10),
      endDateKey: new Date(Date.UTC(year, month, w.end)).toISOString().slice(0, 10)
    };
  });
}

export function computeVietnamStreakDays(
  uniqueDates: Set<string>,
  referenceDate: Date = new Date()
): number {
  const todayKey = getVietnamTodayDateKey(referenceDate);
  const cursor = new Date(`${todayKey}T00:00:00Z`);
  let streak = 0;

  for (let i = 0; i < 365; i++) {
    const dateKey = cursor.toISOString().slice(0, 10);
    if (uniqueDates.has(dateKey)) {
      streak++;
      cursor.setUTCDate(cursor.getUTCDate() - 1);
    } else {
      if (i === 0) {
        cursor.setUTCDate(cursor.getUTCDate() - 1);
        const yesterdayKey = cursor.toISOString().slice(0, 10);
        if (uniqueDates.has(yesterdayKey)) {
          streak++;
          cursor.setUTCDate(cursor.getUTCDate() - 1);
          continue;
        }
      }
      break;
    }
  }
  return streak;
}

interface DashboardStats {
  totalFocusMinutes: number;
  sessionsToday: number;
  sessionsThisWeek: number;
  totalSessions: number;
  completedTasks: number;
  pendingTasks: number;
  currentStreakDays: number;
  recentSessions: FocusSessionRecord[];
  taskTitleById: Record<string, string>;
}

export const DashboardView: React.FC = () => {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [allSessions, setAllSessions] = useState<FocusSessionRecord[]>([]);
  const [activeFilter, setActiveFilter] = useState<'7days' | 'week' | 'month'>('7days');
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let isMounted = true;

    async function loadStats() {
      try {
        // Hydrate focus_sessions từ Supabase Cloud khi đã đăng nhập
        if (isAuthenticated && user?.id && user.id !== 'guest') {
          try {
            const { data: cloudSessions, error } = await supabase
              .from('focus_sessions')
              .select('*')
              .eq('user_id', user.id)
              .order('completed_at', { ascending: false })
              .limit(500);
            if (!error && Array.isArray(cloudSessions) && cloudSessions.length > 0) {
              for (const row of cloudSessions) {
                if (!row?.id) continue;
                const completedAtMs =
                  typeof row.completed_at === 'number'
                    ? row.completed_at
                    : Date.parse(row.completed_at || row.created_at || '') || Date.now();
                const dateString =
                  row.date_string || getVietnamTodayDateKey(new Date(completedAtMs));
                const existing = await db.focus_sessions.get(row.id);
                if (!existing) {
                  await db.focus_sessions.put({
                    id: row.id,
                    userId: user.id,
                    taskId: row.task_id || null,
                    taskTitle: row.task_title || null,
                    phase: row.phase || 'pomodoro',
                    durationMinutes: Number(row.duration_minutes || 25),
                    completedAt: completedAtMs,
                    dateString,
                    synced: true,
                  });
                }
              }
            }
          } catch (cloudErr) {
            console.warn('[DashboardView] Cloud focus_sessions hydrate notice:', cloudErr);
          }
        }

        const [sessionsData, allTasks] = await Promise.all([
          db.focus_sessions.toArray(),
          db.tasks.toArray()
        ]);

        if (!isMounted) return;

        setAllSessions(sessionsData);

        const todayStr = getVietnamTodayDateKey();
        const oneWeekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;

        let totalMinutes = 0;
        let todayCount = 0;
        let weekCount = 0;
        const uniqueDates = new Set<string>();

        for (const session of sessionsData) {
          if (session.phase === 'pomodoro' || session.phase === 'work') {
            totalMinutes += session.durationMinutes || 25;
            const sessionDateKey =
              session.dateString || getVietnamTodayDateKey(new Date(session.completedAt));
            uniqueDates.add(sessionDateKey);
            if (sessionDateKey === todayStr) {
              todayCount++;
            }
            if (session.completedAt >= oneWeekAgo) {
              weekCount++;
            }
          }
        }

        const streak = computeVietnamStreakDays(uniqueDates);

        const completedTasks = allTasks.filter((t) => t.status === 'completed').length;
        const pendingTasks = allTasks.filter((t) => t.status !== 'completed').length;
        const taskTitleById: Record<string, string> = {};
        for (const t of allTasks) {
          if (t.id && t.title) taskTitleById[t.id] = t.title;
        }

        const recentSessions = [...sessionsData]
          .sort((a, b) => b.completedAt - a.completedAt)
          .slice(0, 8);

        setStats({
          totalFocusMinutes: totalMinutes,
          sessionsToday: todayCount,
          sessionsThisWeek: weekCount,
          totalSessions: sessionsData.length,
          completedTasks,
          pendingTasks,
          currentStreakDays: streak,
          recentSessions,
          taskTitleById
        });
      } catch (err) {
        if (isMounted) setLoadError(true);
        console.warn('Lỗi đọc dữ liệu thống kê từ bộ nhớ trên thiết bị:', err);
      }
    }

    loadStats();
    return () => {
      isMounted = false;
    };
  }, [isAuthenticated, user?.id]);

  const chartData = useMemo(() => {
    return computeTrendChartData(allSessions, activeFilter);
  }, [allSessions, activeFilter]);

  const maxMinutes = useMemo(() => {
    return Math.max(...chartData.map((d) => d.minutes), 60);
  }, [chartData]);

  const selectedMinutes = chartData.reduce((total, item) => total + item.minutes, 0);
  const selectedSessions = chartData.reduce((total, item) => total + item.sessions, 0);
  const formatDate = (dateKey?: string) => dateKey?.split('-').reverse().join('/') ?? '';
  const lastBar = chartData[chartData.length - 1];
  const selectedRange = `${formatDate(chartData[0]?.dateKey)} – ${formatDate(lastBar?.endDateKey ?? lastBar?.dateKey)}`;

  const formatHoursValue = (minutes: number) => (minutes / 60).toFixed(1);

  return (
    <MobileSubViewLayout
      title="Thống kê năng suất"
      subtitle="Lịch sử phiên & chuỗi ngày học"
      onBack={() => router.navigate('/app')}
      className="selection:bg-white selection:text-black"
      contentClassName="pb-28"
    >
      <div
        data-testid="dashboard-view"
        className="satellite-content w-full max-w-4xl mx-auto p-4 sm:p-8 md:p-12 space-y-8"
      >
        {/* Title */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <BarChart3 size={24} className="text-white shrink-0" />
              <h1 className="text-3xl font-bold text-[#ECEFF4] tracking-tight">
                Thống kê năng suất học tập
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-[#A1A9B8]">
              Tổng quan thời gian tập trung và chuỗi ngày rèn luyện thói quen Pomodoro của bạn.
            </p>
          </div>

          <button
            type="button"
            onClick={() => router.navigate('/app')}
            className="self-start sm:self-auto min-h-[44px] px-4 py-2 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-bold text-xs transition flex items-center gap-1.5 cursor-pointer shadow whitespace-nowrap"
          >
            <Layout size={13} />
            <span>Mở không gian học</span>
          </button>
        </div>

        {/* 4 Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 text-xs">
          <div className="p-4 sm:p-5 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px]">Tổng giờ tập trung</span>
              <Clock size={16} className="text-zinc-300 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-white font-mono flex items-baseline gap-1 whitespace-nowrap" data-testid="metric-total-minutes">
              <span>{stats ? formatHoursValue(stats.totalFocusMinutes) : '...'}</span>
              {stats && <span className="text-xs font-normal text-zinc-400">giờ</span>}
            </div>
            <div className="text-[10px] text-zinc-400">
              {stats ? `${stats.totalFocusMinutes} phút · Toàn bộ lịch sử` : 'Toàn bộ lịch sử'}
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px]">Chuỗi ngày (streak)</span>
              <Flame size={16} className="text-zinc-300 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-zinc-300 font-mono flex items-baseline gap-1" data-testid="metric-streak-days">
              <span>{stats?.currentStreakDays ?? 0}</span>
              <span className="text-xs font-normal text-zinc-400">ngày</span>
            </div>
            <div className="text-[10px] text-zinc-400">Duy trì học mỗi ngày</div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px]">Số hiệp hôm nay</span>
              <TrendingUp size={16} className="text-zinc-300 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-white font-mono" data-testid="metric-sessions-today">
              {stats?.sessionsToday ?? 0}
            </div>
            <div className="text-[10px] text-zinc-400">Tuần này: {stats?.sessionsThisWeek ?? 0} hiệp</div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-2">
            <div className="flex items-center justify-between text-zinc-400">
              <span className="text-[11px]">Nhiệm vụ đã xong</span>
              <CheckCircle2 size={16} className="text-zinc-300 shrink-0" />
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-white font-mono" data-testid="metric-tasks-completed">
              {stats?.completedTasks ?? 0}
            </div>
            <div className="text-[10px] text-zinc-400">Còn lại: {stats?.pendingTasks ?? 0} việc</div>
          </div>
        </div>

        {/* Khung Biểu đồ Xu hướng Tập trung (Zero-Dependency SVG/Flexbox Bar Chart) */}
        <div
          data-testid="focus-trend-chart"
          className="bg-[#101319] border border-white/[0.08] rounded-2xl p-4 sm:p-7 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm sm:text-base font-semibold text-zinc-100 flex items-center gap-2">
                <TrendingUp size={16} className="text-zinc-300 shrink-0" />
                <span>Xu hướng tập trung</span>
              </h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                {activeFilter === 'month'
                  ? 'Tổng số phút học tập theo từng tuần trong tháng'
                  : 'Tổng số phút học tập theo từng ngày'}
              </p>
            </div>

            {/* Thanh bộ lọc thời gian */}
            <div role="group" aria-label="Khoảng thời gian thống kê" className="flex flex-wrap items-center gap-1 bg-zinc-900/80 p-1 rounded-xl border border-zinc-800 self-start sm:self-auto">
              {(['7days', 'week', 'month'] as const).map((filter) => (
                <button
                  key={filter}
                  type="button"
                  data-testid={`filter-trend-${filter}`}
                  onClick={() => setActiveFilter(filter)}
                  onKeyDown={(event) => {
                    // Preserve native Space activation instead of the workspace shortcut.
                    if (event.code === 'Space') event.stopPropagation();
                  }}
                  aria-pressed={activeFilter === filter}
                  className={`min-h-11 px-3 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                    activeFilter === filter
                      ? 'bg-zinc-700/20 text-zinc-300 border border-zinc-500/30 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {filter === '7days' ? '7 ngày qua' : filter === 'week' ? 'Tuần này' : 'Tháng này'}
                </button>
              ))}
            </div>
          </div>

          <div role="status" aria-atomic="true" className="space-y-3">
            <p className="text-xs text-zinc-400">{selectedRange} · Giờ Việt Nam</p>
            {loadError ? (
              <p className="text-sm text-zinc-300">Chưa tải được thống kê. Hãy tải lại trang để thử lại.</p>
            ) : !stats ? (
              <p className="text-sm text-zinc-300">Đang tải thống kê…</p>
            ) : (
              <>
                <dl className="grid grid-cols-2 gap-4">
                  <div className="min-w-0">
                    <dt className="text-xs text-zinc-400">Phút tập trung</dt>
                    <dd data-testid="selected-focus-minutes" className="mt-1 text-3xl font-semibold text-white tabular-nums break-words">{selectedMinutes.toLocaleString('vi-VN')}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-xs text-zinc-400">Phiên tập trung</dt>
                    <dd data-testid="selected-focus-sessions" className="mt-1 text-3xl font-semibold text-white tabular-nums break-words">{selectedSessions.toLocaleString('vi-VN')}</dd>
                  </div>
                </dl>
                {selectedSessions === 0 && <p className="text-sm text-zinc-300">Chưa có phiên tập trung trong khoảng thời gian này. Hoàn thành một phiên Pomodoro để bắt đầu theo dõi.</p>}
              </>
            )}
          </div>

          {stats && selectedSessions > 0 && <ol aria-label="Chi tiết thời gian tập trung" className="h-56 w-full flex items-end justify-between gap-2 pt-6 pb-2 px-2">
            {chartData.map((item, index) => {
              const heightPercent = (item.minutes / maxMinutes) * 100;
              return (
                <li key={index} tabIndex={0} aria-label={`${item.label}, ${formatDate(item.dateKey)}${item.endDateKey ? ` đến ${formatDate(item.endDateKey)}` : ''}: ${item.minutes} phút, ${item.sessions} phiên tập trung`} className="min-w-0 flex-1 flex flex-col items-center gap-2 h-full justify-end group relative rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                  {/* Tooltip khi hover */}
                  <div aria-hidden="true" className={`absolute -top-10 ${index === 0 ? 'left-0' : index === chartData.length - 1 ? 'right-0' : ''} opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 motion-safe:transition-opacity pointer-events-none bg-zinc-950 border border-zinc-700 text-xs px-2.5 py-1 rounded-lg shadow-xl z-10 whitespace-nowrap`}>
                    <span className="font-semibold text-zinc-300">{item.minutes} phút</span>
                    <span className="text-zinc-400 ml-1.5 font-mono">({item.sessions} hiệp)</span>
                  </div>

                  {/* Cột biểu đồ */}
                  <div aria-hidden="true" className="w-full max-w-[36px] bg-zinc-800/50 rounded-t-lg h-full flex items-end overflow-hidden p-0.5">
                    <div
                      style={{ height: `${heightPercent}%` }}
                      className={`w-full rounded-t-md motion-safe:transition-all motion-safe:duration-500 ${
                        item.isToday
                          ? 'bg-zinc-300'
                          : 'bg-gradient-to-t from-zinc-700 to-zinc-500 group-hover:from-zinc-500 group-hover:to-zinc-300'
                      }`}
                    />
                  </div>

                  {/* Nhãn thứ / ngày */}
                  <span
                    aria-hidden="true"
                    className={`text-[11px] font-medium ${
                      item.isToday ? 'text-zinc-300 font-bold' : 'text-zinc-400'
                    }`}
                  >
                    {item.label}
                  </span>
                </li>
              );
            })}
          </ol>}
        </div>

        {/* Recent Sessions Table */}
        <div className="p-5 sm:p-7 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Calendar size={16} className="text-zinc-400 shrink-0" />
              <span>Nhật ký các phiên tập trung gần nhất</span>
            </h2>
            <span className="text-[11px] font-mono text-zinc-400">
              Tổng {stats?.totalSessions ?? 0} phiên
            </span>
          </div>

          {stats && stats.recentSessions.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-800 text-zinc-400 text-[11px]">
                    <th className="pb-2.5 font-medium">Thời gian</th>
                    <th className="pb-2.5 font-medium">Loại</th>
                    <th className="pb-2.5 font-medium">Thời lượng</th>
                    <th className="pb-2.5 font-medium">Nhiệm vụ liên kết</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60 font-mono text-[11px]">
                  {stats.recentSessions.map((s) => (
                    <tr key={s.id} className="hover:bg-zinc-800/30 transition">
                      <td className="py-2.5 text-zinc-400 whitespace-nowrap">
                        {new Date(s.completedAt).toLocaleString('vi-VN', {
                          hour: '2-digit',
                          minute: '2-digit',
                          day: '2-digit',
                          month: '2-digit'
                        })}
                      </td>
                      <td className="py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-sans font-medium whitespace-nowrap ${
                            s.phase === 'pomodoro'
                              ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                              : 'bg-zinc-700/20 text-zinc-300 border border-zinc-500/30'
                          }`}
                        >
                          {s.phase === 'pomodoro' ? 'Tập trung' : 'Nghỉ ngơi'}
                        </span>
                      </td>
                      <td className="py-2.5 text-zinc-300 whitespace-nowrap">
                        {s.durationMinutes} phút
                      </td>
                      <td className="py-2.5 text-zinc-400">
                        {s.taskTitle || (s.taskId && stats.taskTitleById[s.taskId]) || s.taskId ? (
                          <span className="text-zinc-300 flex items-center gap-1 font-sans">
                            <ListTodo size={12} className="text-zinc-400 shrink-0" />
                            <span className="truncate max-w-[200px]">
                              {s.taskTitle || (s.taskId ? stats.taskTitleById[s.taskId] : '') || `Nhiệm vụ #${s.taskId!.slice(-4)}`}
                            </span>
                          </span>
                        ) : (
                          <span className="text-zinc-400 font-sans italic">Tự do</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-12 text-center space-y-3">
              <Clock size={32} className="mx-auto text-zinc-400" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-zinc-300">Chưa có phiên tập trung nào</p>
                <p className="text-xs text-zinc-400">
                  Hãy bắt đầu phiên Pomodoro đầu tiên để lưu nhật ký và theo dõi tiến độ.
                </p>
              </div>
              <button
                type="button"
                onClick={() => router.navigate('/app')}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2 rounded-xl bg-[#60A5FA] text-[#0B1120] font-bold text-xs hover:bg-[#93C5FD] transition cursor-pointer"
              >
                <Play size={12} fill="currentColor" />
                <span>Bắt đầu ngay</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </MobileSubViewLayout>
  );
};
