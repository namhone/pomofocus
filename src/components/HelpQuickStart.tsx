import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from '../services/router';

const STEPS = [
  {
    title: 'Mở Workspace',
    description: 'Chọn “Mở Workspace” bên dưới trên máy tính hoặc trong ứng dụng Android.'
  },
  {
    title: 'Bắt đầu phiên đầu tiên',
    description: 'Ở đồng hồ Pomodoro, chọn “Bắt đầu” trên máy tính hoặc nút phát “Bắt đầu đếm giờ” trong ứng dụng Android. Bạn có thể tạm dừng bất cứ lúc nào.'
  },
  {
    title: 'Tìm công việc',
    description: 'Trên máy tính, chọn “Công việc” ở thanh công cụ. Trong ứng dụng Android, mở tab “Công việc”.'
  },
  {
    title: 'Chọn âm thanh',
    description: 'Trên máy tính, chọn “Âm thanh” ở thanh công cụ. Trong ứng dụng Android, mở “Không gian” → “Mixer âm thanh”. Chọn âm thanh rồi chỉnh âm lượng vừa nghe.'
  }
];

export const HelpQuickStart: React.FC = () => (
  <section aria-labelledby="help-quick-start-title" className="rounded-2xl border border-white/[0.08] bg-zinc-950 p-5 sm:p-7 space-y-5">
    <div className="space-y-2">
      <h2 id="help-quick-start-title" className="text-lg font-semibold text-white">Bắt đầu trong 1 phút</h2>
      <p className="text-sm leading-relaxed text-zinc-400">Bốn bước để vào nhịp tập trung đầu tiên của bạn.</p>
    </div>
    <ol className="grid gap-5 sm:grid-cols-2">
      {STEPS.map((step, index) => (
        <li key={step.title} className="flex items-start gap-3 min-w-0">
          <span aria-hidden="true" className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/10 text-xs tabular-nums text-zinc-400">{index + 1}</span>
          <div className="min-w-0 space-y-1">
            <h3 className="text-sm font-medium text-white">{step.title}</h3>
            <p className="text-sm leading-relaxed text-zinc-400">{step.description}</p>
          </div>
        </li>
      ))}
    </ol>
    <p className="text-sm leading-relaxed text-zinc-400">
      Dùng trình duyệt điện thoại? Workspace sẽ mở trang chọn trải nghiệm. Bạn có thể tải ứng dụng Android hoặc tiếp tục trên máy tính.
    </p>
    <div className="flex flex-wrap gap-3">
      <Link href="/app" className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-white px-4 py-3 text-sm font-semibold text-zinc-950 hover:bg-zinc-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
        Mở Workspace <ArrowRight size={16} strokeWidth={1.5} aria-hidden="true" />
      </Link>
      <Link href="/download" className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-white/10 px-4 py-3 text-sm font-medium text-white hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
        Tải ứng dụng Android
      </Link>
    </div>
    <p className="text-xs leading-relaxed text-zinc-400">Dùng bàn phím: nhấn Tab để chọn liên kết, rồi Enter để mở.</p>
  </section>
);
