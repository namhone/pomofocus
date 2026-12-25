# Audit tiếp nối Pomofocus — 13/12/2026

## Phạm vi và base

- Worktree riêng: `C:/Users/Nam/.codex/worktrees/bab7/Pomodoro`.
- Nhánh: `codex/audit-data-sync`; base `9c8d998` (đầu lượt detached, sạch).
- Checkout gốc và worktree avatar được giữ nguyên. Không push, PR, merge, deploy, migration, tài khoản thật, biểu mẫu thật hoặc giao dịch.
- Đã đọc AGENTS, AGENT_HANDOFF, progress, AGENT_COMMS, báo cáo audit waves 1–4, design playbook và design system. Handoff ngày 03/12 báo POMO-01–09 đã được vá; kiểm lại thay vì sửa lại toàn bộ.

## Lỗi sửa trong lượt này

| Ca | Bằng chứng trước | Hành vi sau |
| --- | --- | --- |
| NOTE-10 | Gõ tiếp khi Cloud đang lưu: response cũ thay thế bản nháp mới; xóa dirty flag | Giữ bản nháp và dirty flag của phần chưa gửi; xếp hàng các lần lưu cùng ghi chú |
| NOTE-11 | Lưu tiêu đề đang chờ làm mất nội dung vừa gõ ở trường khác | Chỉ xác nhận các trường và giá trị thuộc snapshot đã gửi |
| NOTE-12 | Blur/đổi ghi chú không sửa gì vẫn gửi cả title/body, tạo xung đột giả với bản đã lưu ở tab khác | Ghi chú sạch không phát sinh ghi |
| NOTE-13 | Cloud trả offline nhưng UI báo saved và bỏ dirty patch | Báo lỗi, giữ patch để thử lại bằng thao tác lưu hiện có |
| NOTE-14 | Giữ bản của tôi khi xung đột title còn ghi đè body mới từ tab kia | Rebase trên bản remote, chỉ giữ trường người dùng thực sự sửa |
| NOTE-15 | Tab khác xóa note nhưng debounce, baseline và dirty/conflict maps vẫn còn | Hủy debounce, dọn metadata; bỏ response lưu cũ nếu note không còn hoặc đổi người dùng |
| SYNC-10 | Hai payload cùng timestamp và chung 80 ký tự đầu bị coi là một bản tin | Phân biệt toàn bộ payload; bản sao cùng nội dung vẫn chỉ giao một lần |
| POMO-07 tiếp nối | Header Founder hiển thị ∞ nhưng modal dùng số dư 50 | Modal dùng `isOwnerAiUser()` hiện có để hiển thị ∞; không sửa số dư hoặc cấp quyền |
| A11Y-10 | Nút đóng modal Credits chỉ có biểu tượng X và vùng chạm nhỏ | Có tên truy cập “Đóng nạp AI credits”, vùng bấm ít nhất 44×44px |
| A11Y-11 | Ô nhập số điểm và slider không có tên truy cập | Có nhãn riêng cho spinbutton và slider |
| COPY-10 | Help phủ nhận PRO miễn phí, trái Landing và authService | Help khớp chính sách Beta 3 năm đang được code/test của dự án áp dụng |

Nguồn chính sách: `authService.signup`, `authService.loginWithGoogle`, `THREE_YEARS_MS`, `tests/unit/betaEntitlement.test.ts`. Không thay quyền lợi hoặc chính sách thanh toán.

## Kiểm chứng

- Trên base, chạy `noteSaveRaces.test.ts` với cùng bộ ca: **7 thất bại / 1 đạt**. Ca guest sửa title sau body của tab khác đã đạt ở base, giữ làm bảo vệ hồi quy.
- Sau vá, 8/8 ca ghi chú đạt ở lượt focused đầu. Bộ POMO-01–09 hiện có 14/14 đạt; hồi quy Google callback avatar 8/8 đạt.
- `npm run type-check`: exit 0.
- `npm run build`: exit 0; Vite và PWA injectManifest/service worker thành công. Có cảnh báo có sẵn về externalized `node:crypto` và chunk lớn, không gọi đây là tối ưu bundle.
- Lượt tổng hợp: **10/10 file, 93/93 test đạt** (POMO-01–09, tasks/notes, beta, timer engine/state machine, Founder, avatar và 3 file mới).
- Bổ sung 2 ca lưu chồng nhau/xóa khi chờ Cloud: chạy lại file ghi chú cuối **10/10 đạt**. Hai lượt có 8 ca trùng nhau, tổng cộng **95 ca khác nhau**; không cộng thành 103 ca độc lập.
- Script browser: `node tests/e2e/dataSyncAudit.cjs`, tự phục vụ bản build trên localhost; mọi API/tài nguyên ngoài được intercept hoặc chặn. Ảnh và log local ở `test-results/data-sync-audit/` (ignored).
- Sau chỉnh vùng bấm/nhãn: type-check và build cuối exit 0; 2 file hiển thị **3/3 test đạt**. Không đổi mã ghi chú sau lượt 10/10 cuối.
- Browser cuối: **6/6 đạt, 0 pageerror**: Help 1440/390; note guest tạo/sửa/đồng bộ/reload trên 2 tab; task guest mới xuất hiện ở tab kia; Founder Credits ∞ + nút đóng 44×44 + nhãn input/slider; Portal 390 không tràn ngang. Đã xem ảnh thực tế Help và Credits ở 1440/390. Chưa xác nhận thanh toán hoặc QR thật (transport bị chặn/fixture).
- Hai lần đầu môi trường chặn/tách kết nối localhost; đã khắc phục bằng server và browser trong cùng script. Một lượt chụp Workspace timeout sau các assertion chức năng; ảnh UI cuối tập trung Help/Credits/Portal, không gọi lỗi hạ tầng đó là lỗi sản phẩm. Browser/server cuối tự đóng, không để preview chạy nền.

## Tệp thay đổi

- `src/stores/useNoteStore.ts`: snapshot acknowledgement, serialize save, giữ dirty patch khi Cloud lỗi, xử lý conflict và xóa từ tab khác.
- `src/utils/crossTabSync.ts`: khóa khử trùng lặp không cắt payload ở 80 ký tự.
- `src/components/AiCreditsTopupModal.tsx`: số dư Founder, tên truy cập cho nút/input/slider, vùng chạm nút đóng.
- `src/components/HelpView.tsx`: thông điệp Beta.
- `tests/unit/noteSaveRaces.test.ts`, `creditsBalancePresentation.test.tsx`, `helpBetaPolicy.test.tsx`: 13 ca mới cuối cùng.
- `tests/e2e/dataSyncAudit.cjs`: thao tác UI local, transport giả, server tự đóng và ảnh 1440/390.
- Báo cáo này lưu kết quả, giới hạn và bàn giao; không thay cấu hình, schema, secrets hoặc mã avatar.

## Đối chiếu playbook

- Z-index/collision: các UI sửa ở Help và modal đã kiểm qua thao tác và ảnh; không thay z-index. Chưa chạy đầy đủ tổ hợp AI Companion/Dock/Header.
- 390px: ảnh Help, modal Credits và Portal; nút đóng modal được kiểm vùng bấm tối thiểu 44×44.
- State singularity: không thay composition hoặc trạng thái Header; chưa chứng nhận toàn bộ các hình thái Header trong lượt này.
- Cloud đa thiết bị: dùng fixture cho transport; không xác nhận live.
- Founder: kiểm qua fixture email whitelist; không đăng nhập tài khoản thật và không xác nhận mọi quyền trong toàn sản phẩm.

## Giới hạn

- Chưa chứng nhận Supabase Realtime đa thiết bị, Google logout/login thật, Android APK/thiết bị thật, screen reader hoặc thanh toán thật.
- Không thực hiện migration RLS/Storage đang được handoff ghi là còn mở.
- Chỉ giữ dirty patch trong phiên khi Cloud lỗi; đây chưa phải chứng nhận hàng đợi offline bền vững qua reload.
- Chưa chứng nhận hai thiết bị ghi cùng một trường đúng cùng thời điểm: kiểm tra phiên bản Cloud hiện có vẫn tách read/write, chưa có kiểm chứng compare-and-swap tại backend.
- UI mobile `/app` tuân theo Portal dưới 768px; không gỡ guard để gọi đó là kiểm chứng Workspace Mobile Web.
- Không gọi lượt test chọn module là full-repo green.

## Commits cục bộ

- `5f53e91`: bản vá ghi chú, đồng bộ và test hồi quy.
- `e05e7e2`: Credits/Help, test hiển thị và script browser.
- Commit tài liệu tiếp theo chỉ bổ sung báo cáo này. Không push hoặc mở PR theo phạm vi được giao.
