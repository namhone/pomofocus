import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { useLayoutStore } from '../../src/stores/useLayoutStore';

const readSrc = (relPath: string) =>
  fs.readFileSync(path.resolve(__dirname, '../../', relPath), 'utf-8');

describe('DeskDive Live UI Polish Regression Suite', () => {
  beforeEach(() => {
    useLayoutStore.getState().resetLayout();
  });

  it('POMO-06: clampWidgetsToViewport gỡ chồng lấn timer/tasks/notes khi mở rộng viewport lên 1100px', () => {
    useLayoutStore.setState((state) => ({
      widgets: {
        ...state.widgets,
        timer: { ...state.widgets.timer, isOpen: true, isCollapsed: false, isMiniPill: false, x: 24, y: 80, width: 320, height: 420 },
        tasks: { ...state.widgets.tasks, isOpen: true, isCollapsed: false, isMiniPill: false, x: 180, y: 80, width: 320, height: 420 },
        notes: { ...state.widgets.notes, isOpen: true, isCollapsed: false, isMiniPill: false, x: 340, y: 80, width: 320, height: 420 }
      }
    }));

    useLayoutStore.getState().clampWidgetsToViewport(1100, 800);
    const { timer, tasks, notes } = useLayoutStore.getState().widgets;

    expect(timer.x + timer.width).toBeLessThanOrEqual(tasks.x);
    expect(tasks.x + tasks.width).toBeLessThanOrEqual(notes.x);
    expect(notes.x + notes.width).toBeLessThanOrEqual(1100);
  });

  it('POMO-06: giữ nguyên tọa độ tùy chỉnh của người dùng khi các widget không chồng lấn', () => {
    useLayoutStore.setState((state) => ({
      widgets: {
        ...state.widgets,
        timer: { ...state.widgets.timer, isOpen: true, isCollapsed: false, isMiniPill: false, x: 40, y: 90, width: 300, height: 400 },
        tasks: { ...state.widgets.tasks, isOpen: true, isCollapsed: false, isMiniPill: false, x: 400, y: 110, width: 300, height: 400 },
        notes: { ...state.widgets.notes, isOpen: false }
      }
    }));

    useLayoutStore.getState().clampWidgetsToViewport(1280, 800);
    const { timer, tasks } = useLayoutStore.getState().widgets;

    expect(timer.x).toBe(40);
    expect(timer.y).toBe(90);
    expect(tasks.x).toBe(400);
    expect(tasks.y).toBe(110);
  });

  it('TasksWidget tách dòng tiêu đề khỏi nút Gắn timer để tránh cắt chữ sớm', () => {
    const src = readSrc('src/components/TasksWidget.tsx');
    expect(src).toContain('Row 2: Metadata (priority, pomodoros) & Actions (Link to timer, Delete)');
    expect(src).toContain('title={`${task.title} — Nhấp đúp hoặc bấm bút chì để sửa tên`}');
  });

  it('ProfileView giữ vùng chạm 44x44 với badge camera gọn không đè chữ avatar và cập nhật số bối cảnh', () => {
    const src = readSrc('src/components/ProfileView.tsx');
    expect(src).toContain('w-11 h-11 rounded-full bg-transparent');
    expect(src).toContain('w-[26px] h-[26px] rounded-full bg-white');
    expect(src).toContain('1.440+ bối cảnh tập trung');
    expect(src).not.toContain('100+ bối cảnh tập trung');
  });

  it('Credits và MoMo modal chuẩn hóa nhãn Ngân hàng một dòng và viết hoa đúng VPBank', () => {
    const creditsSrc = readSrc('src/components/AiCreditsTopupModal.tsx');
    const momoSrc = readSrc('src/components/MoMoPaymentModal.tsx');

    for (const src of [creditsSrc, momoSrc]) {
      expect(src).toContain('VPBank (Ngân hàng Việt Nam Thịnh Vượng)');
      expect(src).not.toContain('VPBank (ngân hàng việt nam thịnh vượng)');
      expect(src).toContain('whitespace-nowrap shrink-0');
    }
    expect(momoSrc).toContain('Số tài khoản VA (SePay):');
  });

  it('AiCompanionWidget tách dòng nút hành động khỏi dòng minh bạch Luật 134/2025/QH15', () => {
    const src = readSrc('src/components/AiCompanionWidget.tsx');
    expect(src).toContain('flex flex-col gap-1.5 pt-2.5 mt-2.5 border-t border-white/[0.06]');
    expect(src).toContain('Nội dung do AI tạo (Luật 134/2025/QH15)');
  });
});
