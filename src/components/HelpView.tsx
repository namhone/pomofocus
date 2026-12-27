import '../styles/satellitePages.css';
import React, { useState } from 'react';
import { useRouter } from '../services/router';
import { MobileSubViewLayout } from './mobile/MobileSubViewLayout';
import { HelpQuickStart } from './HelpQuickStart';
import {
  HelpCircle,
  Keyboard,
  Clock,
  ChevronDown,
  ChevronUp,
  BookOpen,
  ArrowRight
} from 'lucide-react';

const SHORTCUTS = [
  { key: 'Space', desc: 'Bắt đầu / tạm dừng Pomodoro' },
  { key: 'R', desc: 'Đặt lại đồng hồ về ban đầu' },
  { key: 'S', desc: 'Bỏ qua và chuyển sang hiệp tiếp theo' },
  { key: 'Z', desc: 'Bật / tắt chế độ zen mode toàn màn hình' },
  { key: 'Ctrl + K / Cmd + K', desc: 'Mở bảng lệnh điều khiển nhanh' },
  { key: 'Esc', desc: 'Đóng cửa sổ hoặc thoát zen mode' }
];

const FAQS: Array<{ q: string; a: string; linkLabel?: string; linkPath?: string }> = [
  {
    q: 'Dữ liệu công việc và thời gian Pomodoro của tôi được lưu ở đâu?',
    a: 'Dữ liệu học tập của bạn được lưu an toàn trên thiết bị để dùng ngoại tuyến và tự động đồng bộ đám mây Supabase khi bạn đăng nhập.',
    linkLabel: 'Quản lý & xuất dữ liệu (/privacy-data)',
    linkPath: '/privacy-data'
  },
  {
    q: 'Gói Free và PRO khác nhau như thế nào?',
    a: 'Tài khoản mới đăng ký bắt đầu ở gói Free (không tự động cấp PRO), gồm đồng hồ Pomodoro, ghi chú, công việc, phòng học công khai và 50⚡ AI Credits. Gói PRO mở khóa kho hình nền tinh tuyển, phòng học riêng không giới hạn và hạn mức AI Credits cao hơn tại trang /billing.',
    linkLabel: 'Xem bảng giá & nâng cấp (/billing)',
    linkPath: '/billing'
  },
  {
    q: 'Tôi có thể tải lên video hoặc hình nền cá nhân không?',
    a: 'Có. Khi kích hoạt gói PRO hoặc gói trọn đời, bạn có thể mở widget "Không gian", chọn thẻ "Cá nhân" và tải lên video MP4/WebM hoặc ảnh nền yêu thích của riêng bạn.',
    linkLabel: 'Xem quyền lợi PRO (/billing)',
    linkPath: '/billing'
  },
  {
    q: 'Làm sao để học nhóm cùng bạn bè?',
    a: 'Bạn nhấn vào mục "Phòng học" trên thanh tiêu đề, sau đó sao chép đường link phòng (ví dụ: /rooms/a1b2-c3d4-e5f6) gửi cho bạn bè để cùng vào phòng và đồng bộ nhịp tập trung.',
    linkLabel: 'Mở sảnh phòng học (/rooms)',
    linkPath: '/rooms'
  },
  {
    q: 'Làm thế nào để xuất dữ liệu sao lưu hoặc liên hệ hỗ trợ?',
    a: 'Vào trang "Hồ sơ" -> chọn "Dữ liệu" (hoặc truy cập /privacy-data) và nhấn "Xuất tệp JSON". Nếu cần hỗ trợ kỹ thuật, hãy gửi tin nhắn qua cổng liên hệ.',
    linkLabel: 'Xuất dữ liệu (/privacy-data)',
    linkPath: '/privacy-data'
  }
];

export const HelpView: React.FC = () => {
  const router = useRouter();
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <MobileSubViewLayout
      title="Trung tâm trợ giúp"
      subtitle="Phương pháp Pomodoro & phím tắt"
      onBack={() => router.navigate('/app')}
      className="selection:bg-white selection:text-black max-md:[&_button]:min-h-[44px] max-md:[&_a]:min-h-[44px] max-md:[&_a]:inline-flex max-md:[&_a]:items-center"
    >
      <div
        data-testid="help-view"
        className="satellite-content w-full max-w-4xl mx-auto p-4 sm:p-8 md:p-12 space-y-8"
      >
        {/* Title */}
        <div className="space-y-1.5">
          <div className="flex items-center gap-2.5">
            <BookOpen size={24} className="text-white shrink-0" />
            <h1 className="text-2xl sm:text-3xl font-bold text-[#ECEFF4] tracking-tight">
              Trung tâm trợ giúp PomoFocus
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed max-w-2xl">
            Nắm vững phương pháp Pomodoro, phím tắt thao tác nhanh và cách khai thác tối đa Workspace.
          </p>
        </div>

        <HelpQuickStart />

        {/* Keyboard Shortcuts */}
        <div className="p-5 sm:p-7 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-zinc-800">
            <Keyboard size={16} className="text-zinc-300 shrink-0" />
            <h2 className="text-sm font-semibold text-white">Bảng phím tắt tiện lợi (Global Shortcuts)</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            {SHORTCUTS.map((item, idx) => (
              <div
                key={idx}
                className="p-3 rounded-xl border border-zinc-800 bg-zinc-950/60 flex items-center justify-between gap-3"
              >
                <span className="text-zinc-300 leading-snug flex-1 min-w-0">{item.desc}</span>
                <kbd className="px-2 py-1 rounded bg-zinc-800 border border-zinc-700 text-white font-mono text-[11px] shrink-0 whitespace-nowrap shadow-sm">
                  {item.key}
                </kbd>
              </div>
            ))}
          </div>
        </div>

        {/* Pomodoro Guide */}
        <div className="p-5 sm:p-7 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-zinc-800">
            <Clock size={16} className="text-rose-400 shrink-0" />
            <h2 className="text-sm font-semibold text-white">Quy trình Pomodoro chuẩn khoa học</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1.5">
              <span className="w-5 h-5 rounded-full bg-rose-500/20 text-rose-300 flex items-center justify-center font-bold text-[10px]">
                1
              </span>
              <div className="font-semibold text-white">Chọn mục tiêu</div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Tạo một nhiệm vụ cụ thể từ danh sách tasks và liên kết với đồng hồ.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1.5">
              <span className="w-5 h-5 rounded-full bg-zinc-700/20 text-zinc-300 flex items-center justify-center font-bold text-[10px]">
                2
              </span>
              <div className="font-semibold text-white">Tập trung 25 phút</div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Bật âm thanh thiên nhiên hoặc chế độ zen mode để loại bỏ hoàn toàn phiền nhiễu.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1.5">
              <span className="w-5 h-5 rounded-full bg-zinc-700/20 text-zinc-300 flex items-center justify-center font-bold text-[10px]">
                3
              </span>
              <div className="font-semibold text-white">Nghỉ ngắn 5 phút</div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Rời mắt khỏi màn hình, uống nước hoặc vận động nhẹ để não phục hồi năng lượng.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-zinc-800 bg-zinc-950/60 space-y-1.5">
              <span className="w-5 h-5 rounded-full bg-zinc-700/20 text-zinc-300 flex items-center justify-center font-bold text-[10px]">
                4
              </span>
              <div className="font-semibold text-white">Nghỉ dài 15-30 phút</div>
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Sau mỗi 4 hiệp Pomodoro liên tiếp, dành 15-30 phút nghỉ ngơi sâu thư giãn.
              </p>
            </div>
          </div>
        </div>

        {/* FAQs */}
        <div className="p-5 sm:p-7 rounded-2xl border border-zinc-800 bg-zinc-900/40 space-y-4">
          <div className="flex items-center gap-2 pb-2 border-b border-zinc-800">
            <HelpCircle size={16} className="text-zinc-300 shrink-0" />
            <h2 className="text-sm font-semibold text-white">Câu hỏi thường gặp (FAQ)</h2>
          </div>

          <div className="space-y-2.5">
            {FAQS.map((faq, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-zinc-800 bg-zinc-950/60 overflow-hidden text-xs"
              >
                <button
                  type="button"
                  aria-expanded={openFaq === idx}
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full p-3.5 text-left font-medium text-white flex items-center justify-between gap-3 hover:bg-white/5 transition cursor-pointer"
                >
                  <span className="leading-snug">{faq.q}</span>
                  {openFaq === idx ? (
                    <ChevronUp size={15} className="text-zinc-400 shrink-0" />
                  ) : (
                    <ChevronDown size={15} className="text-zinc-400 shrink-0" />
                  )}
                </button>
                {openFaq === idx && (
                  <div className="px-3.5 pb-3.5 text-zinc-400 text-[11px] leading-relaxed border-t border-zinc-800/80 pt-2.5 space-y-2">
                    <p>{faq.a}</p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {faq.linkPath && faq.linkLabel && (
                        <button
                          type="button"
                          onClick={() => router.navigate(faq.linkPath!)}
                          className="text-[#93C5FD] hover:text-white underline underline-offset-4 font-medium cursor-pointer"
                        >
                          {faq.linkLabel} →
                        </button>
                      )}
                      {idx === FAQS.length - 1 && (
                        <button
                          type="button"
                          onClick={() => router.navigate('/contact')}
                          className="text-zinc-300 hover:text-white underline underline-offset-4 font-medium cursor-pointer"
                        >
                          Liên hệ hỗ trợ (/contact) →
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Bottom Workspace CTA */}
        <div className="p-5 rounded-2xl border border-zinc-800 bg-zinc-900/40 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="space-y-1 text-center sm:text-left">
            <h2 className="text-sm font-semibold text-white">Sẵn sàng bắt đầu phiên tập trung?</h2>
            <p className="text-xs text-zinc-400">
              Quay lại không gian làm việc hoặc liên hệ đội ngũ nếu bạn cần hỗ trợ thêm.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => router.navigate('/contact')}
              className="min-h-[44px] px-4 py-2 rounded-full border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 text-xs font-medium text-zinc-200 transition cursor-pointer"
            >
              Liên hệ hỗ trợ
            </button>
            <button
              type="button"
              data-testid="help-open-workspace-btn"
              onClick={() => router.navigate('/app')}
              className="min-h-[44px] px-5 py-2 rounded-full bg-white hover:bg-zinc-200 text-[#09090b] font-bold text-xs transition inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Mở Workspace</span>
              <ArrowRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </MobileSubViewLayout>
  );
};
