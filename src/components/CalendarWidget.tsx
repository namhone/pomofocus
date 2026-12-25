import React, { useState, useEffect } from 'react';
import { Calendar as CalendarIcon, Clock, Plus, Check, Trash2, ArrowRight } from 'lucide-react';
import { db, PlannerBlockRecord } from '../db';
import { getVietnamTodayDateKey } from '../utils/timezone';
import { generateUUID } from '../utils/uuid';
import { useTaskStore } from '../stores/useTaskStore';
import { useTimerStore } from '../stores/useTimerStore';

interface CalendarWidgetProps {
  onClose?: () => void;
}

export const CalendarWidget: React.FC<CalendarWidgetProps> = () => {
  const { tasks } = useTaskStore();
  const { setLinkedTask } = useTimerStore();

  const [blocks, setBlocks] = useState<PlannerBlockRecord[]>([]);
  const [selectedHour, setSelectedHour] = useState<number | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState<string>('');

  const todayStr = getVietnamTodayDateKey();
  const currentHour = new Date().getHours();

  // Load blocks from Dexie and sync with external events
  useEffect(() => {
    let isMounted = true;
    const reloadWidgetBlocks = () => {
      db.planner_blocks
        .where('dateString')
        .equals(todayStr)
        .toArray()
        .then((records) => {
          if (isMounted) setBlocks(records);
        })
        .catch((err) => console.warn('Lỗi load planner_blocks:', err));
    };

    reloadWidgetBlocks();
    window.addEventListener('pomofocus_planner_sync', reloadWidgetBlocks);
    return () => {
      isMounted = false;
      window.removeEventListener('pomofocus_planner_sync', reloadWidgetBlocks);
    };
  }, [todayStr]);

  const handleAddBlock = async (hour: number) => {
    const title = newTitle.trim() || (selectedTaskId ? tasks.find((t) => t.id === selectedTaskId)?.title : '') || `Tập trung lúc ${hour}:00`;
    const newBlock: PlannerBlockRecord = {
      id: generateUUID(),
      dateString: todayStr,
      startHour: hour,
      title,
      taskId: selectedTaskId || null,
      completed: false
    };

    await db.planner_blocks.put(newBlock);
    window.dispatchEvent(new CustomEvent('pomofocus_planner_sync'));
    setBlocks((prev) => [...prev.filter((b) => b.id !== newBlock.id), newBlock]);
    setSelectedHour(null);
    setNewTitle('');
    setSelectedTaskId('');
  };

  const handleToggleComplete = async (block: PlannerBlockRecord) => {
    const updated = { ...block, completed: !block.completed };
    await db.planner_blocks.put(updated);
    window.dispatchEvent(new CustomEvent('pomofocus_planner_sync'));
    setBlocks((prev) => prev.map((b) => (b.id === block.id ? updated : b)));
  };

  const handleDeleteBlock = async (id: string) => {
    await db.planner_blocks.delete(id);
    window.dispatchEvent(new CustomEvent('pomofocus_planner_sync'));
    setBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  const hours = Array.from({ length: 18 }, (_, i) => i + 6); // 06:00 to 23:00

  return (
    <div
      data-testid="calendar-widget"
      className="flex h-full w-full flex-col justify-between text-neutral-100 select-none"
    >
      {/* Header Info */}
      <div className="pb-3 border-b border-white/[0.08] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="p-1.5 rounded-lg bg-zinc-700/15 text-zinc-300 border border-zinc-500/25">
            <CalendarIcon size={16} strokeWidth={1.5} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h3 className="font-medium text-white text-xs">Lịch biểu & sự kiện</h3>
            </div>
            <p className="text-[10px] text-neutral-400">Time-blocking từ 06:00 đến 23:00</p>
          </div>
        </div>
        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-700/10 text-zinc-300 border border-zinc-500/20">
          Hôm nay ({todayStr})
        </span>
      </div>

      {/* Hourly Time-blocking Timeline */}
      <div className="flex-1 overflow-y-auto my-3 space-y-1.5 pr-1 scrollbar-thin">
        {hours.map((hour) => {
          const hourBlock = blocks.find((b) => b.startHour === hour);
          const isCurrent = hour === currentHour;
          const isPast = hour < currentHour;

          return (
            <div
              key={hour}
              onClick={() => {
                if (!hourBlock && selectedHour !== hour) {
                  setSelectedHour(hour);
                  setNewTitle('');
                }
              }}
              className={`p-2 rounded-xl border transition-colors ${
                !hourBlock ? 'cursor-pointer hover:bg-white/[0.04]' : ''
              } ${
                isCurrent
                  ? 'bg-white/[0.07] border-zinc-400/50'
                  : hourBlock
                  ? 'bg-white/[0.04] border-white/[0.08]'
                  : 'bg-white/[0.04] border-white/[0.08] hover:border-white/20'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-mono text-xs w-12 shrink-0 ${
                      isCurrent
                        ? 'text-zinc-300 font-bold'
                        : isPast
                        ? 'text-zinc-400'
                        : 'text-neutral-400'
                    }`}
                  >
                    {hour.toString().padStart(2, '0')}:00
                  </span>

                  {hourBlock ? (
                    <div
                      className="flex items-center gap-2 min-w-0 flex-1 relative group cursor-pointer"
                      title={`${hourBlock.title} • ${hour.toString().padStart(2, '0')}:00 - ${(hour + 1).toString().padStart(2, '0')}:00`}
                    >
                      <button
                        type="button"
                        onClick={() => handleToggleComplete(hourBlock)}
                        aria-label={hourBlock.completed ? 'Đánh dấu chưa xong' : 'Đánh dấu đã xong'}
                        className={`w-4 h-4 rounded flex items-center justify-center transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD] ${
                          hourBlock.completed
                            ? 'bg-zinc-200 text-zinc-950'
                            : 'border border-neutral-600 hover:border-neutral-400 bg-neutral-800'
                        }`}
                      >
                        {hourBlock.completed && <Check size={11} strokeWidth={1.5} />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <span
                          className={`text-xs truncate block ${
                            hourBlock.completed ? 'line-through text-zinc-400' : 'text-neutral-200'
                          }`}
                        >
                          {hourBlock.title}
                        </span>
                        <span className="text-[10px] text-zinc-400 block opacity-75 font-mono">
                          {hour.toString().padStart(2, '0')}:00 - {(hour + 1).toString().padStart(2, '0')}:00
                        </span>
                      </div>
                    </div>
                  ) : selectedHour === hour ? (
                    <div className="flex items-center gap-1.5 flex-1 min-w-0">
                      <input
                        type="text"
                        autoFocus
                        placeholder="Nội dung khung giờ..."
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (Boolean(e.nativeEvent?.isComposing || (e as any).isComposing)) return;
                          if (e.key === 'Enter') handleAddBlock(hour);
                        }}
                        className="flex-1 text-xs px-2 py-0.5 rounded bg-zinc-900 border border-white/15 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD] focus-visible:border-[#93C5FD]"
                      />
                      {tasks.length > 0 && (
                        <select
                          aria-label="Chọn công việc liên kết"
                          value={selectedTaskId}
                          onChange={(e) => setSelectedTaskId(e.target.value)}
                          className="text-[10px] bg-zinc-900 border border-white/15 rounded px-1.5 py-1 text-neutral-200 max-w-[90px] truncate focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#93C5FD]"
                        >
                          <option value="">Gắn task</option>
                          {tasks.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.title}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => handleAddBlock(hour)}
                        className="text-[10px] px-2 py-0.5 rounded bg-white hover:bg-zinc-200 text-zinc-950 font-semibold cursor-pointer"
                      >
                        Lưu
                      </button>
                    </div>
                  ) : (
                    <span
                      data-testid={`calendar-empty-slot-${hour}`}
                      className="text-[11px] text-zinc-400 italic hover:text-neutral-300 transition-colors"
                    >
                      Trống (nhấp để thêm)
                    </span>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center gap-1">
                  {hourBlock ? (
                    <>
                      {hourBlock.taskId && (
                        <button
                          type="button"
                          onClick={() => setLinkedTask(hourBlock.taskId!, hourBlock.title)}
                          title="Gắn vào Pomodoro timer"
                          className="p-1 rounded text-neutral-400 hover:text-zinc-300 hover:bg-white/5 transition"
                        >
                          <ArrowRight size={13} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteBlock(hourBlock.id)}
                        aria-label="Xóa khung giờ"
                        title="Xóa khung giờ"
                        className="p-1 rounded text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                      >
                        <Trash2 size={12} />
                      </button>
                    </>
                  ) : (
                    selectedHour !== hour && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedHour(hour);
                          setNewTitle('');
                        }}
                        className="p-1 rounded text-zinc-400 hover:text-neutral-300 hover:bg-white/5 transition"
                        title="Thêm kế hoạch vào khung giờ"
                      >
                        <Plus size={13} />
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Footer Info */}
      <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between text-[10px] text-neutral-400">
        <span className="flex items-center gap-1">
          <Clock size={11} /> Giờ hiện tại: {currentHour}:00
        </span>
        <span>{blocks.filter((b) => b.completed).length} / {blocks.length} đã xong</span>
      </div>
    </div>
  );
};
