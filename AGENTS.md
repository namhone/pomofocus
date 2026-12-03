# POMOFOCUS WORKSPACE — GLOBAL AGENT GOVERNANCE & EXECUTION CONTRACT

## 1. MANDATORY DESIGN PLAYBOOK PROTOCOL (UI/UX)

> [!IMPORTANT]
> **QUY ĐỊNH BẮT BUỘC TỐI CAO**:  
> Trước khi thực hiện bất kỳ thay đổi nào liên quan đến Giao diện Người dùng (UI/UX), Component, Layout, CSS hoặc Animation, MỌI Agent bắt buộc phải **ĐỌC VÀ ĐỐI CHIẾU** tệp cẩm nang:
> 📁 [docs/UI_UX_DESIGN_PLAYBOOK_AND_POSTMORTEM.md](docs/UI_UX_DESIGN_PLAYBOOK_AND_POSTMORTEM.md)

### 5 Quy Tắc Bất Biến Từ Cẩm Nang Thiết Kế:
1. **Z-Index Layer Hierarchy & State Singularity**:
   - Tuân thủ bảng phân tầng Z-Index tập trung (`z-10` workspace, `z-20` dock, `z-40` capsule/drawers, `z-50` full header/modals).
   - Tuyệt đối cấm render 2 component menu song song. Sử dụng State Singularity (`isHeaderExpanded`).
2. **Cloud-First Persistence (Supabase 100%)**:
   - Dữ liệu Chat AI, Credits ⚡, Gói cước (Founder/Pro), Avatar, Tasks, Notes bắt buộc lưu trữ trên Supabase Cloud để đồng bộ đa thiết bị. Cấm lưu cục bộ vào `localStorage`.
3. **Founder VIP & Whitelist Verification**:
   - Luôn sử dụng hàm kiểm tra tập trung `hasVipAccess(user)` và kiểm tra `OWNER_EMAILS` (`namho03052k9@gmail.com`, `huyentrantt09@gmail.com`). Tuyệt đối không để banner nâng cấp hiển thị trước mặt Founder.
4. **Dynamic Layout Flow & Mobile Safety**:
   - Header thu gọn: nội dung `pt-3`. Header mở rộng: nội dung `pt-14 sm:pt-16` (56px).
   - Đáy màn hình luôn bảo đảm khoảng đệm an toàn (`pb-28`) để DockBar không che khuất nội dung.
5. **Streamlined Comparison Matrix**:
   - Bảng giá tối giản: gom tính năng cơ bản thành 1 dòng, chỉ giữ lại 6 hàng so sánh cốt lõi. Chỉ dùng `✓` và `—`, không dùng `❌`.

---

## 2. PRE-FLIGHT UI CHECKLIST (5 BƯỚC NGHIỆM THU)

Mọi thay đổi UI phải vượt qua Checklist 5 bước được quy định trong `docs/UI_UX_DESIGN_PLAYBOOK_AND_POSTMORTEM.md` trước khi báo cáo hoàn thành:
- [ ] **Bước 1 - Z-Index & Collision**: Không có phần tử che khuất nhau, không có 2 header cùng hiển thị.
- [ ] **Bước 2 - Mobile Safe Area & Flow**: Thử nghiệm trên 390px, không cắt chữ, `pt-3`/`pt-14` mượt mà.
- [ ] **Bước 3 - State Singularity**: Chỉ hiển thị 1 hình thái duy nhất (Viên nang nổi hoặc Header đầy đủ).
- [ ] **Bước 4 - Multi-Device Sync**: Dữ liệu đồng bộ Realtime qua Supabase, đổi máy không mất.
- [ ] **Bước 5 - Founder & Role Test**: Đăng nhập tài khoản Founder, 100% tính năng mở khóa, 0 banner đòi tiền.

---

## 3. ZERO-TOLERANCE POLICY

Bất kỳ PR hoặc commit nào vi phạm lại một trong 5 lỗi kiến trúc kinh điển trong Cẩm nang sẽ bị **TỪ CHỐI NGHIỆM THU NGAY LẬP TỨC**, bất kể Unit Tests có pass 100%.

---

## 4. TECH STACK & KIẾN TRÚC THƯ MỤC (CODEX CLOUD & CHATGPT DOTS)

* **Nền tảng cốt lõi**: React `18.3.1` + TypeScript `5.6.3` (`strict: true`) + Vite `5.4.14` (`vite-plugin-pwa` `0.20.5` + `workbox-window` `7.3.0`).
* **Giao diện & Styling**: Tailwind CSS `3.4.17` (`future.hoverOnlyWhenSupported`), `lucide-react` (`stroke-width: 1.5`), KaTeX + `react-markdown` (`remark-gfm`, `remark-math`, `rehype-katex`), `dompurify`.
* **Quản lý State & Lưu trữ**: Zustand `4.5.5`, Dexie `4.0.11` (IndexedDB cục bộ), đồng bộ đa tab (`BroadcastChannel`) và Supabase Cloud (`src/lib/supabase.ts` — Auth/PostgREST/Storage/Realtime) + Vercel Serverless Functions (`api/`).
* **Mobile Native / APK**: Capacitor `^8.6.0` (`@capacitor/android`, `@capacitor/app`, `@capacitor/haptics`, `@capacitor/status-bar`).
* **Cấu trúc `src/`**: `components/`, `config/`, `data/`, `db/`, `hooks/`, `lib/`, `pages/`, `server/`, `services/`, `stores/`, `styles/`, `types/`, `utils/`.
* **Kiểm thử**: Vitest `2.1.8` (`@testing-library/react`, `jsdom`, `fake-indexeddb`), Playwright `1.49.1` (`@axe-core/playwright`).
* **Lệnh kiểm tra chuẩn**:
  * Type-check: `npm run type-check` (`tsc --noEmit`)
  * Build production: `npm run build` (`tsc && vite build`)
  * Unit tests: `npm run test` (`npx vitest run`)

---

## 5. QUY CHUẨN GIAO DIỆN, BẢNG MÀU & RESPONSIVE

* **Ngôn ngữ thiết kế**: Monochrome Liquid Glass & Apple HIG Materials (xem chi tiết tại `DESIGN_SYSTEM.md` và `docs/UI_UX_DESIGN_PLAYBOOK_AND_POSTMORTEM.md`).
  * Chỉ áp dụng hiệu ứng kính mờ (`backdrop-filter`) cho lớp điều khiển nổi (Header, DockBar, thanh tiêu đề Widget). Lớp nội dung đọc/soạn thảo dùng vật liệu tối đục chuẩn để đạt độ tương phản WCAG.
  * Tôn trọng `prefers-reduced-motion`, `prefers-reduced-transparency` và Eco Mode (tắt blur/glow khi kích hoạt).
* **Bảng màu chuẩn**:
  * Nền chính: `#09090b` (Black Obsidian) và `#0F1115` / `#101319` cho bề mặt nội dung.
  * Card / Pill: Trắng `2–6%` trên nền tối, hairline border `rgba(255, 255, 255, 0.08)` (`border-white/[0.08]`), specular top rim `inset 0 1px 0 rgb(255 255 255 / 0.08)`.
  * Chữ chính / phụ: `#ECEFF4` / `#FFFFFF` và `#A1A9B8` (`zinc-400`).
  * Nhấn CTA chính: `#60A5FA` / `#FFFFFF` (chữ tối `#0B1120` / `#09090b`), màu pha đồng hồ mở rộng (`brand.pomodoro`: `#FF5A5F`, `brand.shortBreak`: `#10B981`, `brand.longBreak`: `#3B82F6`). Không tự ý khôi phục badge/màu neon hoặc emoji màu.
* **Responsive Desktop & Mobile (`390px` → `1440px+`)**:
  * Bắt buộc hiển thị sạch trên cả Desktop và Mobile (`overflow-x: hidden`, vùng chạm tối thiểu `44×44px` trên di động, `tabular-nums` cho đồng hồ, `pt-safe`/`pb-28` chống che bởi DockBar/notch).
  * Giao diện Mobile Web dưới `768px` đi qua cổng `MobileWebPortal` theo routing guard ở `src/App.tsx`; Android APK dùng `MobileAppShell`.

---

## 6. CÁC TỆP CẤU HÌNH QUAN TRỌNG (KHÔNG TỰ Ý XÓA HOẶC SỬA BỪA BÃI)

* **Build & TypeScript**: `package.json`, `package-lock.json`, `vite.config.ts`, `tsconfig.json`, `tsconfig.node.json`
* **CSS & Design Tokens**: `tailwind.config.js`, `postcss.config.js`, `src/index.css`, `DESIGN_SYSTEM.md`, `docs/UI_UX_DESIGN_PLAYBOOK_AND_POSTMORTEM.md`
* **Deploy, Routing & Mobile**: `vercel.json`, `middleware.ts`, `capacitor.config.ts`, `index.html`, `.vercelignore`
* **Biến môi trường & Bảo mật**: `.env`, `.env.local`, `.env.production.local`, `.env.example`, `.gitignore` (tuyệt đối không commit bí mật lên GitHub)
* **Backend & Database**: thư mục `supabase/` (đặc biệt `supabase/schema.sql`, `supabase/migrations/`), thư mục `api/`
* **Kiểm thử E2E**: `playwright.config.ts` và các tệp `playwright.*.config.ts`

---

## 7. QUY TẮC GIT, BUILD & PULL REQUEST BẮT BUỘC

1. **Tuyệt đối không đẩy trực tiếp vào nhánh `main`**: Mọi thay đổi từ Codex Cloud, ChatGPT Dots hoặc agent cục bộ bắt buộc phải tạo **nhánh mới** (ví dụ `codex/<ten-tinh-nang>` hoặc `fix/<mo-ta>`) và mở **Pull Request** để rà soát trước khi merge.
2. **Bắt buộc chạy kiểm thử build thành công trước khi bàn giao/mở PR**:
   * Chạy `npm run type-check` (0 lỗi TypeScript).
   * Chạy `npm run build` (build `dist/` và service worker thành công không lỗi).
   * Chạy Vitest cho các module bị ảnh hưởng (`npx vitest run ...`).
3. **Không commit tệp nhạy cảm hoặc tệp rác**: Kiểm tra `git status` trước khi commit; cấm đưa `.env*`, key bí mật hoặc dữ liệu test tạm vào Git.
