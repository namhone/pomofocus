import '../styles/satellitePages.css';
import { useSatelliteDialog } from '../hooks/useSatelliteDialog';
import React, { useEffect, useState } from 'react';
import { db, PlannerBlockRecord } from '../db';
import { getVietnamTodayDateKey } from '../utils/timezone';
import { generateUUID } from '../utils/uuid';
import { Task } from '../types/tasks';
import { useRouter } from '../services/router';
import { MobileSubViewLayout } from './mobile/MobileSubViewLayout';
import { PlannerCloudService } from '../services/plannerCloudService';
import { useAuthStore } from '../stores/useAuthStore';
import { useTaskStore } from '../stores/useTaskStore';
import { useTimerStore } from '../stores/useTimerStore';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Plus,
  CheckCircle2,
  Circle,
  Clock,
  Link as LinkIcon,
  Play,
  X
} from 'lucide-react';

type CalendarViewMode = 'day' | 'week';

export const DedicatedCalendarView: React.FC = () => {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const currentUserId = user?.id && user.id !== 'guest' ? user.id : null;
  const [viewMode, setViewMode] = useState<CalendarViewMode>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      return 'day';
    }
    return 'week';
  });
  const [currentDate, setCurrentDate] = useState<Date>(new Date());
  const [blocks, setBlocks] = useState<PlannerBlockRecord[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [selectedHour, setSelectedHour] = useState<number>(9);
  const [selectedDateStr, setSelectedDateStr] = useState<string>(
    getVietnamTodayDateKey()
  );
  const [newTitle, setNewTitle] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const dialogRef = useSatelliteDialog(isAddModalOpen, () => setIsAddModalOpen(false));
  const editBlock = (block: PlannerBlockRecord) => {
    setEditingId(block.id); setNewTitle(block.title); setSelectedDateStr(block.dateString);
    setSelectedHour(block.startHour); setSelectedTaskId(block.taskId || '');
    setFormError(''); setIsAddModalOpen(true);
  };

  // Load blocks & tasks via PlannerCloudService
  const reloadData = async () => {
    try {
      const [allBlocks, allTasks] = await Promise.all([
        PlannerCloudService.fetchBlocks(currentUserId),
        db.tasks.toArray()
      ]);
      setBlocks(allBlocks);
      setTasks(allTasks);
    } catch (err) {
      console.warn('Lỗi tải dữ liệu lịch:', err);
    }
  };

  useEffect(() => {
    reloadData();
    const handleSync = () => reloadData();
    window.addEventListener('pomofocus_planner_sync', handleSync);
    const handleResize = () => {
      if (window.innerWidth < 768) {
        setViewMode('day');
      }
    };
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('pomofocus_planner_sync', handleSync);
      window.removeEventListener('resize', handleResize);
    };
  }, [currentUserId]);

  const formatDateYMD = (d: Date) => {
    return getVietnamTodayDateKey(d);
  };

  const handlePrev = () => {
    const next = new Date(currentDate);
    if (viewMode === 'week') {
      next.setDate(next.getDate() - 7);
    } else {
      next.setDate(next.getDate() - 1);
    }
    setCurrentDate(next);
  };

  const handleNext = () => {
    const next = new Date(currentDate);
    if (viewMode === 'week') {
      next.setDate(next.getDate() + 7);
    } else {
      next.setDate(next.getDate() + 1);
    }
    setCurrentDate(next);
  };

  const handleToday = () => {
    setCurrentDate(new Date());
  };

  const handleToggleBlock = async (id: string, currentCompleted?: boolean) => {
    try {
      const existing = blocks.find((b) => b.id === id) || (await db.planner_blocks.get(id));
      if (!existing) return;
      await PlannerCloudService.upsertBlock(
        { ...existing, completed: !currentCompleted },
        currentUserId
      );
      await reloadData();
    } catch (err) {
      console.warn('Lỗi cập nhật block:', err);
    }
  };

  const handleDeleteBlock = async (id: string) => {
    try {
      await PlannerCloudService.deleteBlock(id, currentUserId);
      await reloadData();
    } catch (err) {
      console.warn('Lỗi xóa block:', err);
    }
  };

  const handleStartPomodoroForBlock = (block: PlannerBlockRecord) => {
    if (block.taskId) {
      useTaskStore.getState().linkTaskToTimer(block.taskId);
    } else {
      useTimerStore.getState().setLinkedTask(null, block.title);
    }
    router.navigate('/app');
  };

  const handleCreateBlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) { setFormError('Vui lòng nhập nội dung phiên học.'); return; }
    const parsedDate = new Date(selectedDateStr + 'T00:00:00');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedDateStr) || Number.isNaN(parsedDate.getTime()) || formatDateYMD(parsedDate) !== selectedDateStr || !Number.isInteger(selectedHour) || selectedHour < 6 || selectedHour > 23) {
      setFormError('Chọn ngày hợp lệ và giờ bắt đầu từ 6:00 đến 23:00.'); return;
    }

    try {
      const existing = editingId ? blocks.find((block) => block.id === editingId) : undefined;
      const newBlock: PlannerBlockRecord = {
        id: editingId || generateUUID(),
        dateString: selectedDateStr,
        startHour: selectedHour,
        title: newTitle.trim(),
        taskId: selectedTaskId || null,
        completed: existing ? Boolean(existing.completed) : false,
        createdAt: existing?.createdAt
      };
      await PlannerCloudService.upsertBlock(newBlock, currentUserId);
      setNewTitle('');
      setSelectedTaskId('');
      setEditingId(null);
      setIsAddModalOpen(false);
      await reloadData();
    } catch {
      setFormError('Không thể lưu lịch học. Vui lòng thử lại.');
    }
  };

  // Week days calculation
  const getWeekDays = (baseDate: Date) => {
    const current = new Date(baseDate);
    const day = current.getDay();
    const diff = current.getDate() - day + (day === 0 ? -6 : 1); // Monday is start
    const monday = new Date(current.setDate(diff));

    const week: Date[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      week.push(d);
    }
    return week;
  };

  const weekDays = getWeekDays(currentDate);
  const hours = Array.from({ length: 18 }, (_, i) => i + 6); // 6:00 to 23:00

  return (
    <MobileSubViewLayout
      title="Lịch học & kế hoạch"
      subtitle="Time-blocking Pomodoro"
      onBack={() => router.navigate('/app')}
      className="bg-[#0b0e14] text-neutral-100"
    >
      <div className="satellite-content w-full min-w-0 max-w-7xl mx-auto pt-4 sm:pt-6 pb-12 px-3 sm:px-6 flex flex-col space-y-4">
        <div className="rounded-2xl border border-white/10 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 bg-[#101319] shrink-0 shadow-lg">
          <div className="flex items-center gap-2">
            <CalendarIcon size={18} className="text-zinc-300 shrink-0" />
            <h1 className="text-2xl md:text-3xl font-bold text-[#ECEFF4] tracking-tight">
              Lịch học & kế hoạch time-blocking
            </h1>
          </div>

          {/* View Switch & Navigation Controls */}
          <div className="flex flex-wrap min-w-0 items-center gap-3">
            <div className="flex rounded-lg bg-white/5 p-0.5 border border-white/10 text-xs">
              <button
                type="button"
                data-testid="calendar-view-day"
                onClick={() => setViewMode('day')}
                className={`px-3 py-1 rounded-md transition cursor-pointer ${
                  viewMode === 'day' ? 'bg-white/15 text-white font-medium shadow' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Ngày
              </button>
              <button
                type="button"
                data-testid="calendar-view-week"
                onClick={() => setViewMode('week')}
                className={`px-3 py-1 rounded-md transition cursor-pointer ${
                  viewMode === 'week' ? 'bg-white/15 text-white font-medium shadow' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Tuần
              </button>
            </div>

            <div className="flex items-center gap-1 bg-white/5 rounded-lg border border-white/10 p-0.5">
              <button aria-label="Kỳ trước"
                type="button"
                data-testid="calendar-prev-btn"
                onClick={handlePrev}
                className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white transition cursor-pointer"
                title="Kỳ trước"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                data-testid="calendar-today-btn"
                onClick={handleToday}
                className="px-2.5 py-1 text-xs text-neutral-300 hover:text-white hover:bg-white/10 rounded transition cursor-pointer"
              >
                Hôm nay
              </button>
              <button aria-label="Kỳ sau"
                type="button"
                data-testid="calendar-next-btn"
                onClick={handleNext}
                className="p-1 rounded hover:bg-white/10 text-neutral-400 hover:text-white transition cursor-pointer"
                title="Kỳ sau"
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <button
              type="button"
              data-testid="btn-add-schedule"
              onClick={() => {
                setSelectedDateStr(formatDateYMD(new Date()));
                setSelectedHour(Math.min(23, Math.max(6, new Date().getHours())));
                setEditingId(null); setNewTitle(''); setFormError(''); setIsAddModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 min-h-[44px] rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-semibold text-xs transition active:scale-95 cursor-pointer"
            >
              <Plus size={15} />
              <span>Thêm lịch học</span>
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="w-full">
          {/* Week View Mode */}
          {viewMode === 'week' && (
            <div className="rounded-2xl border border-white/10 bg-[#0F1115] overflow-x-auto shadow-2xl">
              <div className="min-w-[760px]">
              {/* Header Days */}
              <div className="grid grid-cols-8 border-b border-white/10 bg-white/5 text-xs text-neutral-300 divide-x divide-white/5">
                <div className="p-3 text-center text-zinc-400 font-medium">Giờ</div>
                {weekDays.map((d, i) => {
                  const dateStr = formatDateYMD(d);
                  const isToday = dateStr === formatDateYMD(new Date());
                  const dayNames = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
                  return (
                    <div
                      key={dateStr}
                      className={`p-3 text-center ${isToday ? 'bg-[#60A5FA]/[0.08] text-white font-bold border-b-2 border-[#60A5FA]' : ''}`}
                    >
                      <div className={`text-[11px] ${isToday ? 'text-[#93C5FD]' : 'text-neutral-400'}`}>{dayNames[i]}</div>
                      <div className={`text-sm mt-0.5 ${isToday ? 'text-white font-extrabold' : 'text-white'}`}>
                        {d.getDate()}/{d.getMonth() + 1}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Time Slots Grid */}
              <div className="divide-y divide-white/5">
                {hours.map((hour) => (
                  <div key={hour} className="grid grid-cols-8 divide-x divide-white/5 min-h-[58px]">
                    <div className="p-2 text-center text-xs text-zinc-400 font-mono select-none flex items-center justify-center">
                      {hour}:00
                    </div>

                    {weekDays.map((d) => {
                      const dateStr = formatDateYMD(d);
                      const matchingBlocks = blocks.filter(
                        (b) => b.dateString === dateStr && b.startHour === hour
                      );

                      return (
                        <div
                          key={`${dateStr}-${hour}`}
                          onClick={() => {
                            setSelectedDateStr(dateStr);
                            setSelectedHour(hour);
                            setEditingId(null); setNewTitle(''); setFormError(''); setIsAddModalOpen(true);
                          }}
                          className="p-1 hover:bg-white/[0.03] transition-colors relative group cursor-pointer"
                        >
                          {matchingBlocks.map((blk) => {
                            const linkedTask = tasks.find((t) => t.id === blk.taskId);
                            const startTime = `${blk.startHour.toString().padStart(2, '0')}:00`;
                            const endTime = `${(blk.startHour + 1).toString().padStart(2, '0')}:00`;
                            const timeRange = `${startTime} - ${endTime}`;
                            const fullTitle = `${blk.title} • ${timeRange}`;

                            return (
                              <div
                                key={blk.id}
                                onClick={(e) => e.stopPropagation()}
                                title={fullTitle}
                                className={`group relative p-2 rounded-lg text-xs border mb-1 flex flex-col items-stretch gap-1 shadow-sm transition-all cursor-pointer ${
                                  blk.completed
                                    ? 'bg-neutral-800/60 border-white/5 text-zinc-400 line-through'
                                    : 'bg-zinc-950/60 border-zinc-500/30 text-zinc-200'
                                }`}
                              >
                                {/* Floating Tooltip sắc nét khi hover */}
                                <div className="absolute -top-9 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 transition-opacity duration-150 pointer-events-none bg-neutral-950 border border-neutral-700 text-[11px] px-2.5 py-1 rounded-lg shadow-xl z-30 whitespace-nowrap hidden sm:block">
                                  <span className="font-semibold text-zinc-300">{blk.title}</span>
                                  <span className="text-neutral-400 ml-1.5 font-mono">({timeRange})</span>
                                </div>

                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-col items-stretch gap-1.5 font-medium min-w-0">
                                    <button
                                      type="button"
                                      onClick={() => handleToggleBlock(blk.id, blk.completed)}
                                      className="hover:text-white transition cursor-pointer shrink-0"
                                      title={blk.completed ? 'Đánh dấu chưa hoàn thành' : 'Đánh dấu hoàn thành'}
                                    >
                                      {blk.completed ? (
                                        <CheckCircle2 size={13} className="text-zinc-400" />
                                      ) : (
                                        <Circle size={13} className="text-zinc-300" />
                                      )}
                                    </button>
                                    <button type="button" onClick={() => editBlock(blk)} aria-label={`Sửa lịch học ${blk.title}`} className="font-medium text-left break-words w-full">{blk.title}</button>
                                  </div>
                                  {/* Nhãn khung giờ nhỏ bên dưới tên sự kiện */}
                                  <span className="text-[10px] text-zinc-400 block opacity-80 font-mono mt-0.5 break-words">
                                    {timeRange}
                                  </span>
                                  {linkedTask && (
                                    <div className="flex items-center gap-1 text-[10px] text-neutral-400 mt-1">
                                      <LinkIcon size={10} className="shrink-0" />
                                      <span className="truncate">{linkedTask.title}</span>
                                    </div>
                                  )}
                                </div>
                                <div className="flex items-center justify-between gap-1 pt-1 border-t border-white/5">
                                  <button
                                    type="button"
                                    data-testid={`btn-start-pomodoro-block-${blk.id}`}
                                    onClick={() => handleStartPomodoroForBlock(blk)}
                                    className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#93C5FD] hover:text-white cursor-pointer"
                                    title="Bắt đầu Pomodoro"
                                  >
                                    <Play size={10} fill="currentColor" />
                                    <span>Bắt đầu Pomodoro</span>
                                  </button>
                                  <button aria-label="Xóa block này"
                                    type="button"
                                    onClick={() => handleDeleteBlock(blk.id)}
                                    className="text-zinc-400 hover:text-rose-400 p-0.5 transition opacity-100 focus-visible:opacity-100 cursor-pointer shrink-0"
                                    title="Xóa block này"
                                  >
                                    <X size={12} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
            </div>
          )}

          {/* Day View Mode */}
          {viewMode === 'day' && (
            <div className="w-full min-w-0 max-w-3xl mx-auto rounded-2xl border border-white/10 bg-[#0F1115] p-6 shadow-2xl">
              <h2 className="text-lg font-bold text-white mb-4 flex items-center gap-2">
                <Clock size={18} className="text-zinc-300" />
                <span>Kế hoạch ngày: {formatDateYMD(currentDate)}</span>
              </h2>
              <div className="space-y-2">
                {hours.map((hour) => {
                  const dateStr = formatDateYMD(currentDate);
                  const matching = blocks.filter(
                    (b) => b.dateString === dateStr && b.startHour === hour
                  );
                  return (
                    <div
                      key={hour}
                      onClick={() => {
                        setSelectedDateStr(dateStr);
                        setSelectedHour(hour);
                        setEditingId(null); setNewTitle(''); setFormError(''); setIsAddModalOpen(true);
                      }}
                      className="p-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/5 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center justify-between transition cursor-pointer"
                    >
                      <div className="w-16 text-xs font-mono text-neutral-400">{hour}:00</div>
                      <div className="min-w-0 flex-1 flex flex-wrap gap-2">
                        {matching.length === 0 ? (
                          <span className="text-xs text-zinc-400 italic">Trống</span>
                        ) : (
                          matching.map((blk) => {
                            const startTime = `${blk.startHour.toString().padStart(2, '0')}:00`;
                            const endTime = `${(blk.startHour + 1).toString().padStart(2, '0')}:00`;
                            const timeRange = `${startTime} - ${endTime}`;
                            const fullTitle = `${blk.title} • ${timeRange}`;

                            return (
                              <div
                                key={blk.id}
                                onClick={(e) => e.stopPropagation()}
                                title={fullTitle}
                                className={`w-full min-w-0 min-h-[44px] px-3 py-2 rounded-xl text-xs border flex items-center justify-between gap-2 transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)] cursor-pointer group relative ${
                                  blk.completed
                                    ? 'bg-neutral-800/80 border-white/5 text-zinc-400 line-through'
                                    : 'bg-zinc-950/70 border-zinc-500/30 text-zinc-200'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleBlock(blk.id, blk.completed)}
                                    className="p-1 min-w-[28px] min-h-[28px] flex items-center justify-center text-zinc-300 hover:text-zinc-300 transition-all duration-150 active:scale-[0.97] cursor-pointer shrink-0"
                                    title={blk.completed ? 'Đánh dấu chưa hoàn thành' : 'Đánh dấu hoàn thành'}
                                  >
                                    {blk.completed ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                                  </button>
                                  <div className="min-w-0 flex-1">
                                    <button type="button" onClick={() => editBlock(blk)} aria-label={`Sửa lịch học ${blk.title}`} className="font-medium text-left break-words w-full">{blk.title}</button>
                                    <span className="text-[10px] text-zinc-400 block opacity-80 font-mono mt-0.5 break-words">
                                      {timeRange}
                                    </span>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    data-testid={`btn-start-pomodoro-block-${blk.id}`}
                                    onClick={() => handleStartPomodoroForBlock(blk)}
                                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#60A5FA]/15 hover:bg-[#60A5FA]/25 text-[#93C5FD] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                    title="Bắt đầu Pomodoro"
                                  >
                                    <Play size={11} fill="currentColor" />
                                    <span>Bắt đầu Pomodoro</span>
                                  </button>
                                  <button aria-label="Xóa lịch học này"
                                    type="button"
                                    data-testid="btn-delete-schedule"
                                    onClick={() => handleDeleteBlock(blk.id)}
                                    className="hit-slop-48 min-w-[32px] min-h-[32px] flex items-center justify-center p-1 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition-all duration-150 active:scale-[0.97] cursor-pointer shrink-0"
                                    title="Xóa lịch học này"
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}


        </div>
      </div>

      {/* Add Study Block Modal */}
      {isAddModalOpen && (
        <div className="satellite-content fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="schedule-dialog-title" tabIndex={-1} className="w-full max-w-md rounded-2xl border border-white/15 bg-neutral-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 id="schedule-dialog-title" className="text-base font-bold text-[#ECEFF4]">{editingId ? 'Sửa lịch học' : 'Thêm khung giờ học'}</h2>
              <button aria-label="Đóng hộp thoại"
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-neutral-400 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleCreateBlock} className="space-y-4">
              {formError && <p role="alert" className="text-sm text-rose-300">{formError}</p>}
              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1">
                  Nội dung phiên học / sự kiện
                </label>
                <input
                  type="text"
                  aria-label="Nội dung phiên học" data-testid="input-schedule-title"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Ví dụ: ôn thi đại số tuyến tính chương 3"
                  className="w-full rounded-xl bg-white/5 border border-white/10 px-3.5 py-2 text-xs text-white placeholder-zinc-400 focus:outline-none focus:border-zinc-400"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">Ngày học</label>
                  <input
                    aria-label="Ngày học" type="date"
                    required
                    value={selectedDateStr}
                    onChange={(e) => setSelectedDateStr(e.target.value)}
                    className="w-full rounded-xl bg-white/5 border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-zinc-400"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-300 mb-1">Giờ bắt đầu</label>
                  <select
                    aria-label="Giờ bắt đầu" value={selectedHour}
                    onChange={(e) => setSelectedHour(Number(e.target.value))}
                    className="w-full rounded-xl bg-neutral-900 border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-zinc-400"
                  >
                    {hours.map((h) => (
                      <option key={h} value={h}>
                        {h}:00
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300 mb-1">
                  Liên kết với công việc Pomodoro (tùy chọn)
                </label>
                <select
                  aria-label="Công việc liên kết" value={selectedTaskId}
                  onChange={(e) => setSelectedTaskId(e.target.value)}
                  className="w-full rounded-xl bg-neutral-900 border border-white/10 px-3 py-2 text-xs text-white focus:outline-none focus:border-zinc-400"
                >
                  <option value="">-- Không liên kết task --</option>
                  {tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title} ({t.completedPomodoros}/{t.estimatedPomodoros} quả)
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-white/10 text-xs text-neutral-300 hover:bg-white/5"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  data-testid="btn-submit-schedule"
                  className="px-5 py-2 rounded-xl bg-[#60A5FA] hover:bg-[#93C5FD] text-[#0B1120] font-semibold text-xs transition"
                >
                  Lưu khung giờ
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </MobileSubViewLayout>
  );
};
