import { useSatelliteDialog } from '../hooks/useSatelliteDialog';
import '../styles/satellitePages.css';
import React, { useEffect, useState } from 'react';
import { db } from '../db';
import { useRouter } from '../services/router';
import { useAuthStore } from '../stores/useAuthStore';
import { useDeviceDetection } from '../hooks/useDeviceDetection';
import { MobileSubViewLayout } from './mobile/MobileSubViewLayout';
import { supabase } from '../lib/supabase';
import release from '../config/apkRelease.json';
import {
  ArrowLeft,
  Database,
  Download,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  FileText,
  Clock,
  ListTodo,
  Calendar,
  X,
  ShieldCheck,
  User,
  Shield,
  CreditCard
} from 'lucide-react';

export const PrivacyDataView: React.FC = () => {
  const router = useRouter();
  const { isMobile, isNativeCapacitor } = useDeviceDetection();
  const isMobileOrNative = isMobile || isNativeCapacitor;
  const { user, isAuthenticated, exportUserData, clearUserData } = useAuthStore();

  const [stats, setStats] = useState({
    tasks: 0,
    notes: 0,
    sessions: 0,
    projects: 0,
    planner: 0
  });

  const [isExporting, setIsExporting] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const deleteDialog = useSatelliteDialog(showDeleteModal, () => setShowDeleteModal(false));
  const [deleteConfirmationInput, setDeleteConfirmationInput] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadDatabaseCounts = async () => {
    try {
      const [tasks, notes, sessions, projects, planner] = await Promise.all([
        db.tasks.count(),
        db.notes.count(),
        db.focus_sessions.count(),
        db.projects.count(),
        db.planner_blocks.count()
      ]);
      setStats({ tasks, notes, sessions, projects, planner });
    } catch (err) {
      console.warn('Lỗi kiểm tra cơ sở dữ liệu bộ nhớ trên thiết bị:', err);
    }
  };

  useEffect(() => {
    loadDatabaseCounts();
  }, []);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 4000);
  };

  const handleExportData = async () => {
    setIsExporting(true);
    try {
      let rawData: any = null;
      try {
        rawData = await exportUserData();
      } catch {
        rawData = null;
      }

      let tasks: any[] = rawData?.data?.tasks;
      let notes: any[] = rawData?.data?.notes;
      let sessions: any[] = rawData?.data?.focus_sessions;
      let projects: any[] = rawData?.data?.projects;
      let plannerBlocks: any[] = rawData?.data?.planner_blocks;
      let cloudAiConversations: any[] = [];
      let cloudFocusSessions: any[] = [];
      let settings: any = {};

      if (!Array.isArray(tasks)) {
        try { tasks = await db.tasks.toArray(); } catch { tasks = []; }
      }
      if (!Array.isArray(notes)) {
        try { notes = await db.notes.toArray(); } catch { notes = []; }
      }
      if (!Array.isArray(sessions)) {
        try { sessions = await db.focus_sessions.toArray(); } catch { sessions = []; }
      }
      if (!Array.isArray(projects)) {
        try { projects = await db.projects.toArray(); } catch { projects = []; }
      }
      if (!Array.isArray(plannerBlocks)) {
        try { plannerBlocks = await db.planner_blocks.toArray(); } catch { plannerBlocks = []; }
      }

      if (isAuthenticated && user?.id && user.id !== 'guest') {
        try {
          const [aiRes, sessRes] = await Promise.all([
            supabase.from('ai_conversations').select('*').eq('user_id', user.id),
            supabase.from('focus_sessions').select('*').eq('user_id', user.id),
          ]);
          if (!aiRes.error && Array.isArray(aiRes.data)) cloudAiConversations = aiRes.data;
          if (!sessRes.error && Array.isArray(sessRes.data)) cloudFocusSessions = sessRes.data;
        } catch {}
      }

      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const rawSettings = localStorage.getItem('pomodoro_user_settings_v1') || localStorage.getItem('pomodoro_workspace_layout_v1');
          if (rawSettings) settings = JSON.parse(rawSettings);
        } catch {
          settings = {};
        }
      }

      const safeTasks = Array.isArray(tasks) ? tasks : [];
      const safeNotes = Array.isArray(notes) ? notes : [];
      const safeSessions = Array.isArray(sessions) ? sessions : [];
      const safeProjects = Array.isArray(projects) ? projects : [];
      const safePlannerBlocks = Array.isArray(plannerBlocks) ? plannerBlocks : [];
      const safeSettings = settings && typeof settings === 'object' ? settings : {};

      const exportPayload = {
        appName: "PomoFocus Workspace",
        version: release.version,
        exportDate: new Date().toISOString(),
        data: {
          tasks: safeTasks,
          notes: safeNotes,
          sessions: safeSessions,
          projects: safeProjects,
          planner_blocks: safePlannerBlocks,
          settings: safeSettings,
          ...(isAuthenticated ? {
            cloud: {
              ai_conversations: cloudAiConversations,
              focus_sessions: cloudFocusSessions,
            }
          } : {})
        }
      };

      const blob = new Blob([JSON.stringify(exportPayload, null, 2)], {
        type: 'application/json'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `pomofocus-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast('success', 'Đã tải xuống bản sao lưu JSON thành công!');
    } catch (err) {
      console.warn('Lỗi xuất dữ liệu:', err);
      showToast('error', 'Lỗi trong quá trình xuất dữ liệu.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleDeleteAllData = async () => {
    if (deleteConfirmationInput !== 'XOA DU LIEU' && deleteConfirmationInput !== 'XOA') {
      showToast('error', 'Vui lòng gõ chính xác "XOA" để xác nhận.');
      return;
    }

    setIsDeleting(true);
    try {
      const success = await clearUserData();
      if (success) {
        setShowDeleteModal(false);
        setDeleteConfirmationInput('');
        await loadDatabaseCounts();
        showToast('success', 'Đã xóa toàn bộ dữ liệu trên thiết bị thành công.');
      } else {
        showToast('error', 'Không thể hoàn tất thao tác xóa.');
      }
    } catch (err) {
      console.warn('Lỗi khi xóa dữ liệu:', err);
      showToast('error', 'Đã xảy ra sự cố khi xóa.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <MobileSubViewLayout
      title="Quyền riêng tư & dữ liệu"
      subtitle="Bạn kiểm soát"
      backTestId="back-to-workspace-btn"
      onBack={() => router.navigate('/app')}
      className="selection:bg-white selection:text-black"
    >
      <div
        data-testid="privacy-data-view"
        className="satellite-content w-full max-w-4xl mx-auto pt-4 sm:pt-6 pb-16 px-4 space-y-6"
      >
        {/* Nút Quay Lại Bàn Học & Privacy Status cho Desktop Web */}
        {!isMobileOrNative && (
          <div className="flex items-center justify-between">
            <button
              type="button"
              data-testid="back-to-workspace-btn"
              onClick={() => router.navigate('/app')}
              className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium text-zinc-400 hover:text-white transition-colors cursor-pointer group py-1"
            >
              <ArrowLeft size={16} className="transition-transform group-hover:-translate-x-1 text-zinc-400 group-hover:text-white" />
              <span>Quay lại Workspace</span>
            </button>

            <div className="flex items-center gap-1.5 text-xs text-zinc-300">
              <ShieldCheck size={14} />
              <span className="whitespace-nowrap font-medium text-[11px] sm:text-xs">Bạn kiểm soát</span>
            </div>
          </div>
        )}

        {/* Sub-nav Tabs: Hồ sơ | Bảo mật | Gói cước | Dữ liệu (Full Width Scrollable) */}
        <div className="w-full pb-3 border-b border-zinc-800 [&_button]:min-h-[44px]">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-zinc-900/80 rounded-xl border border-zinc-800 text-xs">
            <button
              type="button"
              onClick={() => router.navigate('/profile')}
              className="px-3.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <User size={13} className="text-zinc-400" />
              <span>Hồ sơ</span>
            </button>
            <button
              type="button"
              onClick={() => router.navigate('/account/security')}
              className="px-3.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Shield size={13} className="text-zinc-400" />
              <span>Bảo mật</span>
            </button>
            <button
              type="button"
              onClick={() => router.navigate('/billing')}
              className="px-3.5 py-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/60 transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <CreditCard size={13} className="text-zinc-400" />
              <span>Gói cước</span>
            </button>
            <button
              type="button"
              className="px-3.5 py-1.5 rounded-lg bg-zinc-800 text-white font-medium border border-zinc-700 shadow-sm transition whitespace-nowrap flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Database size={13} className="text-zinc-200" />
              <span>Dữ liệu</span>
            </button>
          </div>
        </div>

        {/* Title */}
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Database size={22} className="text-white shrink-0" />
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Quản lý dữ liệu & quyền riêng tư
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
            Công việc, ghi chú và lịch sử tập trung được lưu an toàn trên thiết bị. Khi đăng nhập, dữ liệu được đồng bộ cùng tài khoản của bạn.
          </p>
        </div>

        {/* Toast */}
        {toastMessage && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 shadow-sm ${
              toastMessage.type === 'success'
                ? 'border-zinc-500/30 bg-zinc-950/40 text-zinc-300'
                : 'border-rose-500/30 bg-rose-950/40 text-rose-300'
            }`}
          >
            {toastMessage.type === 'success' ? (
              <CheckCircle2 size={16} className="shrink-0 text-zinc-300" />
            ) : (
              <AlertTriangle size={16} className="shrink-0 text-rose-400" />
            )}
            <span className="font-medium">{toastMessage.text}</span>
          </div>
        )}

        {/* IndexedDB Storage Inspector */}
        <div className="p-5 sm:p-7 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <HardDrive size={16} className="text-zinc-300 shrink-0" />
              <span>Dung lượng đã lưu trên thiết bị</span>
            </h2>
            <button
              type="button"
              onClick={loadDatabaseCounts}
              className="text-[11px] text-zinc-400 hover:text-white transition cursor-pointer whitespace-nowrap"
            >
              Làm mới
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Nhiệm vụ (tasks)</span>
                <ListTodo size={14} className="text-zinc-300" />
              </div>
              <div className="text-xl font-bold text-white font-mono" data-testid="count-tasks">
                {stats.tasks}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Ghi chú (notes)</span>
                <FileText size={14} className="text-zinc-300" />
              </div>
              <div className="text-xl font-bold text-white font-mono" data-testid="count-notes">
                {stats.notes}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Phiên học (sessions)</span>
                <Clock size={14} className="text-zinc-300" />
              </div>
              <div className="text-xl font-bold text-white font-mono" data-testid="count-sessions">
                {stats.sessions}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Lịch time-blocking</span>
                <Calendar size={14} className="text-zinc-300" />
              </div>
              <div className="text-xl font-bold text-white font-mono" data-testid="count-planner">
                {stats.planner}
              </div>
            </div>

            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1">
              <div className="flex items-center justify-between text-zinc-400">
                <span>Dự án (projects)</span>
                <HardDrive size={14} className="text-zinc-300" />
              </div>
              <div className="text-xl font-bold text-white font-mono" data-testid="count-projects">
                {stats.projects}
              </div>
            </div>
          </div>
        </div>

        {/* Data Portability (Export) */}
        <div className="p-5 sm:p-7 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-white mb-1 flex items-center gap-2">
              <Download size={16} className="text-zinc-300 shrink-0" />
              <span>Xuất dữ liệu cá nhân (Data Portability)</span>
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Tải xuống toàn bộ dữ liệu của bạn dưới định dạng tệp tin JSON tiêu chuẩn. Bạn hoàn toàn làm chủ dữ liệu của mình.
            </p>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              data-testid="btn-export-data-json"
              disabled={isExporting}
              onClick={handleExportData}
              className="px-5 py-2.5 rounded-xl bg-white hover:bg-zinc-200 text-black font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer shadow-md whitespace-nowrap"
            >
              <Download size={14} />
              <span>{isExporting ? 'Đang tạo bản sao lưu...' : 'Xuất tệp JSON'}</span>
            </button>
          </div>
        </div>

        {/* Danger Zone (Clear Data) */}
        <div className="p-5 sm:p-7 rounded-2xl border border-rose-950/60 bg-rose-950/20 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-rose-300 mb-1 flex items-center gap-2">
              <Trash2 size={16} className="text-rose-400 shrink-0" />
              <span>Xóa toàn bộ dữ liệu trên thiết bị</span>
            </h2>
            <p className="text-xs text-rose-300/80 leading-relaxed">
              Hành động này chỉ xóa toàn bộ công việc, ghi chú, lịch học và cài đặt lưu cục bộ trên trình duyệt này. Để xóa vĩnh viễn tài khoản và dữ liệu đồng bộ trên Supabase Cloud, vui lòng vào{' '}
              <button
                type="button"
                onClick={() => router.navigate('/account/security')}
                className="underline font-semibold text-rose-200 hover:text-white cursor-pointer"
              >
                Trung tâm bảo mật (/account/security)
              </button>
              .
            </p>
          </div>

          <div className="flex items-center justify-end">
            <button
              type="button"
              data-testid="btn-open-clear-data-modal"
              onClick={() => setShowDeleteModal(true)}
              className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow"
            >
              <Trash2 size={14} />
              <span>Xóa sạch dữ liệu cục bộ</span>
            </button>
          </div>
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && (
        <div
          ref={deleteDialog} role="dialog" aria-modal="true" aria-label="Xác nhận xóa dữ liệu" tabIndex={-1} data-testid="clear-data-confirm-modal"
          className="satellite-content fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="max-w-md w-full p-6 rounded-2xl border border-rose-900 bg-zinc-950 space-y-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-zinc-800">
              <div className="flex items-center gap-2 text-rose-400 font-bold text-sm">
                <AlertTriangle size={16} />
                <span>Xác nhận xóa dữ liệu</span>
              </div>
              <button aria-label="Đóng hộp thoại"
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-zinc-300 leading-relaxed">
              Bạn có chắc chắn muốn xóa toàn bộ công việc, ghi chú và lịch sử tập trung không? Dữ liệu sẽ biến mất vĩnh viễn khỏi thiết bị này.
            </p>

            <div>
              <label className="block text-zinc-400 mb-1.5">
                Vui lòng nhập <strong className="text-rose-400 font-mono">XOA</strong> vào ô bên dưới:
              </label>
              <input
                type="text"
                aria-label="Nhập XOA để xác nhận" data-testid="input-confirm-delete"
                value={deleteConfirmationInput}
                onChange={(e) => setDeleteConfirmationInput(e.target.value)}
                placeholder="XOA"
                className="w-full px-3.5 py-2 rounded-xl border border-zinc-800 bg-zinc-900 text-white font-mono focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="px-4 py-2 rounded-xl border border-zinc-800 text-zinc-400 hover:text-white cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                data-testid="btn-confirm-delete-execute"
                disabled={(deleteConfirmationInput !== 'XOA' && deleteConfirmationInput !== 'XOA DU LIEU') || isDeleting}
                onClick={handleDeleteAllData}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white font-semibold cursor-pointer transition shadow"
              >
                {isDeleting ? 'Đang xóa...' : 'Xác Nhận Xóa Vĩnh Viễn'}
              </button>
            </div>
          </div>
        </div>
      )}
    </MobileSubViewLayout>
  );
};
