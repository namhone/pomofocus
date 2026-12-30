import React, { useEffect, useState } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Check,
  Volume2,
  VolumeX,
  Clock,
  CheckSquare,
  FileText,
  Image as ImageIcon,
  Users,
  ArrowUpRight,
} from 'lucide-react';

interface SceneOption {
  id: string;
  label: string;
  src: string;
  overlayClass: string;
}

const PREVIEW_SCENES: SceneOption[] = [
  {
    id: 'comet',
    label: 'Sao băng',
    src: '/backgrounds/anime/anime-06.webp',
    overlayClass: 'from-[#070b18]/55 via-[#070b18]/30 to-[#060811]/75',
  },
  {
    id: 'train',
    label: 'Biển mây',
    src: '/backgrounds/anime/anime-01.webp',
    overlayClass: 'from-[#0d1020]/50 via-[#0d1020]/28 to-[#090b12]/72',
  },
  {
    id: 'night',
    label: 'Tĩnh lặng',
    src: '/backgrounds/anime/anime-08.webp',
    overlayClass: 'from-[#050814]/55 via-[#050814]/30 to-[#05070e]/78',
  },
];

type PreviewMode = 'work' | 'short' | 'long';

const MODE_SECONDS: Record<PreviewMode, number> = {
  work: 25 * 60,
  short: 5 * 60,
  long: 15 * 60,
};

const MODE_LABELS: Record<PreviewMode, string> = {
  work: 'Tập trung',
  short: 'Nghỉ ngắn',
  long: 'Nghỉ dài',
};

const INITIAL_TASKS = [
  { id: 't1', label: 'Đọc chương 3 — Giải tích', done: true },
  { id: 't2', label: 'Luyện viết IELTS Task 2', done: false },
  { id: 't3', label: 'Tổng hợp ghi chú buổi tối', done: false },
];

function formatClock(totalSeconds: number): string {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export interface HeroWorkspaceShowcaseProps {
  onOpenWorkspace: () => void;
}

export const HeroWorkspaceShowcase: React.FC<HeroWorkspaceShowcaseProps> = ({
  onOpenWorkspace,
}) => {
  const [sceneId, setSceneId] = useState<string>('comet');
  const [mode, setMode] = useState<PreviewMode>('work');
  const [secondsLeft, setSecondsLeft] = useState<number>(MODE_SECONDS.work);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isSoundOn, setIsSoundOn] = useState<boolean>(true);
  const [tasks, setTasks] = useState(INITIAL_TASKS);

  const activeScene =
    PREVIEW_SCENES.find((s) => s.id === sceneId) || PREVIEW_SCENES[0];

  useEffect(() => {
    if (!isRunning) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : MODE_SECONDS[mode]));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRunning, mode]);

  const handleModeChange = (nextMode: PreviewMode) => {
    setMode(nextMode);
    setSecondsLeft(MODE_SECONDS[nextMode]);
    setIsRunning(false);
  };

  const handleToggleTask = (id: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    );
  };

  const completedCount = tasks.filter((t) => t.done).length;
  const progressRatio =
    1 - secondsLeft / Math.max(1, MODE_SECONDS[mode]);

  return (
    <div
      data-testid="hero-workspace-showcase"
      className="mt-7 sm:mt-10 w-full rounded-[22px] sm:rounded-[28px] overflow-hidden relative border border-white/[0.12] bg-[#090b10] shadow-[0_32px_90px_-16px_rgba(0,0,0,0.88),0_0_0_1px_rgba(255,255,255,0.04)_inset] text-left"
    >
      {/* Subtle ambient glow behind frame */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-3/4 h-40 rounded-full bg-[#60A5FA]/[0.12] blur-3xl"
      />

      <div className="relative w-full aspect-[4/5] sm:aspect-[16/10] lg:aspect-[16/9] min-h-[420px] sm:min-h-[460px] flex flex-col justify-between overflow-hidden select-none">
        {/* Real atmospheric backdrop */}
        <img
          src={activeScene.src}
          alt={`Nền không gian học tập ${activeScene.label}`}
          className="absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-500 scale-[1.01]"
          loading="eager"
          decoding="async"
        />
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-gradient-to-b ${activeScene.overlayClass}`}
        />
        {/* Crisp top specular edge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
        />

        {/* Top floating bar: macOS window dots + real scene switcher */}
        <div className="relative z-10 flex items-center justify-between gap-2 px-3.5 sm:px-5 pt-3.5 sm:pt-4">
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-full bg-black/40 backdrop-blur-xl border border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
            <span className="flex items-center gap-1.5" aria-hidden="true">
              <span className="w-2.5 h-2.5 rounded-full bg-white/25" />
              <span className="w-2.5 h-2.5 rounded-full bg-white/20" />
              <span className="w-2.5 h-2.5 rounded-full bg-white/15" />
            </span>
            <span className="hidden xs:inline text-[11px] font-medium text-white/90 pl-1">
              Workspace
            </span>
          </div>

          {/* Interactive Background Scene Switcher */}
          <div
            role="group"
            aria-label="Đổi hình nền xem thử"
            className="flex items-center gap-0.5 p-1 rounded-full bg-black/40 backdrop-blur-xl border border-white/[0.12] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]"
          >
            {PREVIEW_SCENES.map((scene) => {
              const isActive = scene.id === sceneId;
              return (
                <button
                  key={scene.id}
                  type="button"
                  onClick={() => setSceneId(scene.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-white/20 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]'
                      : 'text-white/70 hover:text-white hover:bg-white/[0.06]'
                  }`}
                >
                  {scene.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Center Stage: Floating Liquid Glass Timer + Tasks Card */}
        <div className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-8 py-4">
          <div className="w-full max-w-3xl flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-5">
            {/* Primary Frosted Glass Timer */}
            <div className="w-full max-w-[300px] sm:w-[300px] rounded-[24px] bg-black/[0.42] backdrop-blur-2xl border border-white/[0.16] shadow-[0_24px_64px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.22)] p-5 sm:p-6 flex flex-col items-center text-center">
              {/* Mode Segmented Control */}
              <div className="flex items-center gap-0.5 p-1 rounded-full bg-white/[0.07] border border-white/[0.10] mb-5 w-full">
                {(['work', 'short', 'long'] as PreviewMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleModeChange(m)}
                    className={`flex-1 py-1.5 rounded-full text-[11px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                      mode === m
                        ? 'bg-white text-zinc-950 font-semibold shadow-sm'
                        : 'text-white/70 hover:text-white'
                    }`}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>

              {/* Crisp Apple-style Time Display */}
              <div className="text-[58px] sm:text-[64px] leading-none font-bold tracking-[-0.035em] text-white tabular-nums drop-shadow-[0_4px_20px_rgba(0,0,0,0.35)]">
                {formatClock(secondsLeft)}
              </div>

              {/* Thin Hairline Progress Bar */}
              <div className="w-full h-1 rounded-full bg-white/[0.14] mt-5 mb-5 overflow-hidden">
                <div
                  className="h-full rounded-full bg-white transition-all duration-500"
                  style={{ width: `${Math.max(4, Math.min(100, progressRatio * 100))}%` }}
                />
              </div>

              {/* Controls */}
              <div className="flex items-center justify-center gap-2.5 w-full">
                <button
                  type="button"
                  onClick={() => setIsRunning((r) => !r)}
                  className="flex-1 h-10 px-4 rounded-full bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-bold flex items-center justify-center gap-1.5 transition cursor-pointer shadow-[0_8px_24px_rgba(255,255,255,0.18)] active:scale-[0.98]"
                >
                  {isRunning ? <Pause size={14} className="fill-current" /> : <Play size={14} className="fill-current" />}
                  <span>{isRunning ? 'Tạm dừng' : 'Bắt đầu'}</span>
                </button>
                <button
                  type="button"
                  aria-label="Đặt lại đồng hồ xem thử"
                  onClick={() => {
                    setIsRunning(false);
                    setSecondsLeft(MODE_SECONDS[mode]);
                  }}
                  className="w-10 h-10 rounded-full bg-white/[0.10] hover:bg-white/[0.18] border border-white/[0.14] text-white flex items-center justify-center transition cursor-pointer active:scale-95"
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            </div>

            {/* Secondary Column (Desktop/Tablet): Tasks + Ambient Audio */}
            <div className="hidden md:flex flex-col gap-3 w-[264px] shrink-0">
              {/* Tasks Glass Card */}
              <div className="rounded-[20px] bg-black/40 backdrop-blur-2xl border border-white/[0.14] shadow-[0_20px_50px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.18)] p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-white">Công việc hôm nay</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-white/[0.08] text-white/80 tabular-nums">
                    {completedCount}/{tasks.length}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {tasks.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleToggleTask(t.id)}
                      className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-white/[0.06] transition text-left cursor-pointer group"
                    >
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition ${
                          t.done
                            ? 'bg-emerald-400/90 border-emerald-300 text-zinc-950'
                            : 'border-white/30 group-hover:border-white/60'
                        }`}
                      >
                        {t.done && <Check size={10} strokeWidth={3} />}
                      </span>
                      <span
                        className={`text-[12px] leading-snug truncate ${
                          t.done ? 'line-through text-white/50' : 'text-white/90'
                        }`}
                      >
                        {t.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Ambient Audio Glass Pill */}
              <button
                type="button"
                onClick={() => setIsSoundOn((v) => !v)}
                className="w-full rounded-[18px] bg-black/40 hover:bg-black/50 backdrop-blur-2xl border border-white/[0.14] shadow-[0_14px_36px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.16)] px-4 py-3 flex items-center justify-between gap-3 transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-xl bg-white/[0.10] border border-white/[0.12] flex items-center justify-center text-white shrink-0">
                    {isSoundOn ? <Volume2 size={14} /> : <VolumeX size={14} className="text-white/60" />}
                  </span>
                  <div className="min-w-0 text-left">
                    <div className="text-xs font-medium text-white truncate">
                      Mưa rào rừng thông
                    </div>
                    <div className="text-[10px] text-white/60">
                      {isSoundOn ? 'Âm thanh nền · 60%' : 'Đã tạm tắt'}
                    </div>
                  </div>
                </div>
                <span className="flex items-end gap-[3px] h-3.5 shrink-0" aria-hidden="true">
                  {[0.5, 0.9, 0.65, 1].map((h, i) => (
                    <span
                      key={i}
                      className={`w-[3px] rounded-full transition-all duration-300 ${
                        isSoundOn ? 'bg-white/90' : 'bg-white/25'
                      }`}
                      style={{ height: isSoundOn ? `${Math.round(h * 14)}px` : '4px' }}
                    />
                  ))}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Bottom Floating Liquid Glass Dock */}
        <div className="relative z-10 flex items-center justify-center px-3 pb-3.5 sm:pb-4">
          <div className="inline-flex items-center gap-1 sm:gap-1.5 px-2 py-1.5 rounded-2xl bg-black/[0.45] backdrop-blur-2xl border border-white/[0.14] shadow-[0_18px_40px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.18)] max-w-full">
            {[
              { icon: Clock, label: 'Đồng hồ', active: true, mobileKeep: true },
              { icon: CheckSquare, label: 'Công việc', active: false, mobileKeep: true },
              { icon: FileText, label: 'Ghi chú', active: false, mobileKeep: false },
              { icon: Volume2, label: 'Âm thanh', active: false, mobileKeep: true },
              { icon: ImageIcon, label: 'Hình nền', active: false, mobileKeep: false },
              { icon: Users, label: 'Meet', active: false, mobileKeep: true },
            ].map(({ icon: Icon, label, active, mobileKeep }) => (
              <span
                key={label}
                title={label}
                className={`${mobileKeep ? 'flex' : 'hidden sm:flex'} w-8 h-8 sm:w-9 sm:h-9 rounded-xl items-center justify-center shrink-0 transition ${
                  active
                    ? 'bg-white/20 text-white border border-white/20'
                    : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <Icon size={15} strokeWidth={1.6} />
              </span>
            ))}
            <span className="w-px h-5 bg-white/15 mx-1 shrink-0" />
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="h-8 sm:h-9 px-3 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-[11px] font-bold flex items-center gap-1 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">Mở ngay</span>
              <span className="hidden sm:inline">Khám phá Workspace</span>
              <ArrowUpRight size={13} className="shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
