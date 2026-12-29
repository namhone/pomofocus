# Báo cáo rà soát sâu toàn dự án: Meet & bố cục giao diện (30/12/2026)

- **Nhánh làm việc:** `feat/true-liquid-glass-ux` (worktree `D:\FileCuaNam\Web'\Pomodoro-handoff`, **không** đụng `master` tại checkout chính).
- **URL live:** https://pomofocus-workspace.vercel.app (deployment `dpl_CX8qyLmpeoTCr7qvmMAbyUfy36Le`, commit `333956b`).
- **PR link:** https://github.com/namhone/pomofocus/pull/new/feat/true-liquid-glass-ux
- **Chuỗi commit trong đợt này:**
  - `a76ea0d` — Harden RealtimeChannel reconnect/queue, WebRTC signaling/TURN TCP+TLS, track toggling & screen share (`+9` regression tests)
  - `e5aa2ae` — Triệt tiêu bão `getUserMedia` 6× lúc mở phòng (`6× → 1×`)
  - `a7ba1fd` — Sửa lỗi sảnh `/rooms` (tách lỗi 2 hộp, `BroadcastChannel`, lọc zombie, singleton `lobby:public-pods`), thực thi `hostOnlyTimer`, bổ sung `ROOM_FULL`/`ROOM_LOCKED`, polish UI phòng học
  - `47b8500` — Vá bảo mật broadcast `room-admin-action` / `room-lifecycle-action`, sửa đồng bộ `WhiteboardView`, sửa tràn `RoomControlBar` khi ghi âm mobile, sửa **59 lớp Tailwind v3 opacity hỏng** trên 20 tệp, sửa **21 nút hover chết / chấm pulse vô hình**, tối ưu bố cục `BillingView`, `DashboardView`, `DedicatedCalendarView`
  - `333956b` — Dùng lại `prevStrokesRef` cho snapshot đồng bộ bảng vẽ (xanh build Vercel)

---

## 1. Tổng hợp lỗi Meet đã bóc tách và xử lý

### A. Kết nối Realtime & WebRTC (Nguyên nhân chính gây rớt/treo)
| Mức độ | File | Lỗi gốc | Cách đã sửa |
| :--- | :--- | :--- | :--- |
| **P0** | `src/lib/supabase.ts` | `RealtimeChannel.subscribe()` trả về no-op khi `isSubscribed === true` dù socket đã `closed`/`errored` — chạy nền hoặc đổi Wi-Fi ↔ 4G không tự nối lại được. | Thêm `forceReconnect()` và cho `subscribe()` tự nối lại ngay khi trạng thái là `closed`/`errored`. |
| **P0** | `src/lib/supabase.ts` | `handleOnline` không reset `reconnectDelayMs` (có thể kẹt chờ tối đa 30s). | Reset về `2000ms` khi thiết bị có mạng trở lại. |
| **P0** | `src/lib/supabase.ts` | `outboundQueue` không giới hạn khi mất mạng, xả dồn gói `p2p-keepalive`/`peer-heartbeat`/`user-speaking` khi reconnect gây rate-limit/kick. | Bỏ qua sự kiện tạm khi offline, giới hạn hàng đợi tối đa `40` frame. |
| **P1** | `src/lib/supabase.ts` | Timer debounce 200ms trong `track()` gửi state cũ từ closure thay vì state mới nhất. | Đọc `this.pendingTrackState ?? this.lastTrackState` bên trong timer và bỏ qua nếu trùng JSON. |
| **P0** | `src/services/WebRTCConnectionManager.ts` | `callPeer` và `restartIceForPeer` không đi qua hàng đợi `enqueuePeerTask`, dễ race `InvalidStateError` với `handleOffer`/`handleAnswer`/`handleCandidate`. | Đưa toàn bộ vào hàng đợi tuần tự theo từng `peerId`. |
| **P0** | `src/services/WebRTCConnectionManager.ts` | `recreatePeerConnection()` khi `myUserId <= peerId` chỉ tạo `pc` rỗng mà không báo đầu kia → treo im lặng vĩnh viễn. | Gửi tín hiệu `RECONNECT_REQUEST` có địa chỉ đích để peer kia gửi Offer mới ngay. |
| **P1** | `src/services/WebRTCConnectionManager.ts` | Thiếu fallback TURN TCP/TLS cho symmetric NAT (4G ↔ Wi-Fi). | Bổ sung `turn:openrelay.metered.ca:443?transport=tcp` và `turns:openrelay.metered.ca:443?transport=tcp` (vẫn ưu tiên `VITE_TURN_*` nếu cấu hình). |
| **P1** | `src/services/WebRTCConnectionManager.ts` | Khi glare rollback ném lỗi, polite peer vẫn cố gọi `setRemoteDescription` trên trạng thái sai. | Tự đóng và tạo lại `RTCPeerConnection` sạch để trả Answer. |
| **P0** | `src/components/StudyRoomView.tsx` | Bật/tắt mic/cam gọi `track.stop()` rồi gọi lại `getUserMedia()`, dễ lỗi `NotReadableError` trên điện thoại; máy bàn thiếu webcam làm rớt luôn cả micro. | Chuyển sang bật/tắt `track.enabled` tức thì, lazy-acquire từng loại track khi cần, tự fallback chỉ dùng micro nếu không có camera. |
| **P0** | `src/components/StudyRoomView.tsx` | `enumerateDevices()` tự ép `selectedAudioDevice`/`selectedVideoDevice` trong effect phụ thuộc chính nó → gọi `getUserMedia` **6 lần liên tiếp** lúc mở phòng. | Chạy `enumerateDevices()` một lần khi mount + lắng nghe `devicechange`, thêm `hasInitializedMediaRef`. Đã đo live giảm **6× → 1×**. |
| **P0** | `src/components/StudyRoomView.tsx` | Dừng chia sẻ màn hình không khôi phục camera; bắt đầu chia sẻ ghi đè `localStream` làm mất track mic. | Dùng `replaceVideoTrack()` đổi riêng video sender và luôn gọi `restoreCameraVideoTrack()` khi dừng/onended. |
| **P1** | `src/components/StudyRoomView.tsx` | Stale closure trong `postgres_changes`, `room-admin-action`, `room-timer-sync`, `room-timer-sync-request`; nguy cơ gửi trùng `peer-left`. | Chuyển sang refs (`presenceUsersRef`, `userRef`, `userRoleRef`, `handleAdminActionReceivedRef`, `roomRef`) và thêm cờ `hasLeftRef`. |

### B. Bảo mật Meet, Bảng vẽ chung, Sảnh `/rooms` & Di động
| Mức độ | File | Lỗi gốc | Cách đã sửa |
| :--- | :--- | :--- | :--- |
| **P0** | `src/components/StudyRoomView.tsx`, `src/services/roomService.ts` | `room-admin-action` (`KICK`, `FORCE_MUTE`, `FORCE_STOP_SCREEN_SHARE`, `SETTINGS_UPDATED`, `GIVEAWAY_PRO`) và `room-lifecycle-action` không xác minh người gửi — khách bất kỳ có thể giả mạo broadcast. | Đính kèm `issuerId`/`issuerEmail`/`issuerPeerId`; xác minh quyền Host/Master Admin trước khi thực thi; `GIVEAWAY_PRO` chỉ chấp nhận từ Master Admin; kiểm tra `hostUserId` cho `room-lifecycle-action`. |
| **P1** | `src/components/StudyRoomView.tsx` | Cờ `hostOnlyTimer` chỉ lưu chứ chưa khóa nút/handler/inbound sync. | Khóa cả nút Start/Pause/Reset/đổi pha, chặn ở handler và lọc `room-timer-sync` khi phòng bật `hostOnlyTimer`. |
| **P1** | `src/components/StudyRoomView.tsx` | `ROOM_FULL` và `ROOM_LOCKED` bị trống tiêu đề `<h2>` ở màn hình từ chối truy cập. | Bổ sung tiêu đề rõ ràng tiếng Việt cho cả 2 mã lỗi. |
| **P1** | `src/components/StudyRoomLobby.tsx` | Ô **Khởi tạo phòng** và ô **Tham gia phòng** dùng chung `errorMsg` → để trống mã tham gia làm hiện cảnh báo đỏ cả bên hộp tạo phòng (đã bắt qua ảnh live). | Tách riêng `createErrorMsg` và `joinErrorMsg`. |
| **P1** | `src/components/StudyRoomLobby.tsx` | Lắng nghe sai tên `BroadcastChannel` (`pomofocus_study_room_channel` thay vì `pomofocus_meet_realtime_bus`). | Dùng trực tiếp `studyRoomService.broadcastChannel`. |
| **P1** | `src/components/StudyRoomLobby.tsx` | Sĩ số `localStorage` giữ nguyên người dùng zombie (>90s); unmount Lobby gọi `removeChannel` cắt nhầm singleton `lobby:public-pods` nếu `StudyRoomView` đang dùng. | Lọc participant quá 90s; unmount chỉ gọi `channel.off(...)` cho listener của Lobby. |
| **P1** | `src/components/StudyRoomLobby.tsx` | `r.hostEmail.toLowerCase()` có thể throw nếu dữ liệu cloud thiếu `hostEmail`; dropdown tạo phòng cho Free chọn sức chứa `25 / 50`. | Đổi sang `r.hostEmail?.toLowerCase()` và `disabled={!isProUser}` cho mức `25 / 50`. |
| **P1** | `src/services/studyRoomService.ts` | `joinParticipant` gọi `isOwnerEmail(participant.userId)` (so nhầm UUID vào email). | Sửa sang `participant.userId && room.hostUserId === participant.userId`. |
| **P1** | `src/components/WhiteboardView.tsx` | `handleSyncRequest` gọi `channel.send` bên trong updater `setStrokes` (dễ gửi trùng ở StrictMode), toàn phòng cùng trả snapshot đè mất nét vừa vẽ. | Đọc từ `prevStrokesRef.current` ngoài state updater, host trả ngay (`0ms`), member trễ `120–300ms`, gộp theo `stroke.id`, dọn timer khi unmount. |
| **P1** | `src/components/rooms/RoomWhiteboardPanel.tsx` | Strip camera kẹp `max-w-[calc(100vw-110px)]` gây tràn khi mở sidebar chat. | Đổi sang `max-w-[calc(100%-100px)]`. |
| **P1** | `src/components/rooms/RoomControlBar.tsx` | Khi ghi âm trên điện thoại `360px`, đồng hồ `00:00` trong nút làm tổng bề ngang ~380px. | Ẩn nhãn thời gian trong nút trên `<640px` (`hidden sm:inline`), thời gian vẫn hiển thị rõ trên banner ghi âm phía trên. |

---

## 2. Rà soát toàn bộ dự án & cách bày bố trang web

### A. Lỗi kỹ thuật CSS / Tailwind v3 âm thầm trên toàn repo
Quét toàn bộ `src/` phát hiện **59 lớp opacity không chuẩn của Tailwind CSS v3.4.17** (`/6`, `/12`, `/16`, `/22`, `/35`, `/45`, `/55`, `/65`, `/85`, `/92`, `/98`) trên **20 tệp** — Tailwind v3 bỏ qua hoàn toàn các lớp này, làm mất nền modal/header/button (ví dụ `MoMoPaymentModal`, `TwoFactorGateModal`, `WidgetContainer`, `FloatingVideoPiP`, `MobileFocusView`, `StudyRoomView` expired modal, `TasksWidget`, `TimerWidget`, `DockBar`, `MobileBottomNav`).
- Đã chuyển toàn bộ **59/59** sang cú pháp bracket hợp lệ (`/[0.06]`, `/[0.12]`, `/[0.85]`, `/[0.92]`, `/[0.98]`, ...).
- Đã xử lý **21 vị trí hover chết / chấm pulse vô hình** (`bg-zinc-700 hover:bg-zinc-700`, `from-zinc-700 to-zinc-700`, `bg-zinc-700 animate-pulse`) trên `StudyRoomView`, `RoomAdminModal`, `WhiteboardView`, `MediaWidget`, `ProfileView`, `AccountSecurityView`, `TwoFactorGateModal`, `AdminCouponManager`, `AiCreditsTopupModal`, `AiCompanionWidget`, `MobileSettingsView`, `MobileAppShell`, `MobileFocusView`, `DashboardView`, `BillingView`.
- Đã giữ `text-[#0B1120]` đúng độ tương phản trên các nút nền `#60A5FA` (đã loại bỏ `text-white` trùng lặp ở `TwoFactorGateModal` và `AiCreditsTopupModal`).

### B. Tinh chỉnh bố cục từng trang (kiểm chứng trực tiếp qua ảnh `1280×800` & `390×844`)
- **`/billing` (`BillingView.tsx`)**:
  - Thu gọn nhãn `Founder VIP độc quyền` (`min-h-[44px]` phình to → chip cân đối ngang bằng `Gói phổ biến nhất`).
  - Xóa dòng giá lặp ở gói PRO Năm (`39.000đ / tháng` → `Thanh toán 468.000đ / năm • Tiết kiệm 34%`).
  - Rút gọn `/ một lần duy nhất` → `/ trọn đời` để không rớt chữ `nhất` xuống dòng lẻ.
  - Sửa nút chuyển `Theo tháng | Theo năm -34%` trên `390px` gọn 1 dòng (`whitespace-nowrap`).
- **`/dashboard` (`DashboardView.tsx`)**:
  - Căn thẳng baseline 4 thẻ KPI (`0.0 giờ` ngang hàng `0 ngày`, `0`, `0`; đẩy `0 phút · Toàn bộ lịch sử` xuống dòng phụ).
  - Đổi icon đồng hồ đỏ lệch tông sang `text-zinc-300` đồng bộ đơn sắc.
  - Sửa hiệu ứng hover cột biểu đồ bị chết màu.
- **`/calendar` (`DedicatedCalendarView.tsx`)**:
  - Làm nổi nhẹ cột ngày hôm nay (`T4 30/12`) với nền `#60A5FA/[0.08]` và gạch nhấn đáy `#60A5FA`.
- **`/rooms` (`StudyRoomLobby.tsx`)**:
  - Xác nhận hết hoàn toàn lỗi đỏ tràn sang hộp Tạo phòng (`sharedErrorLeakCount: 2 → 1`), 10 thẻ pod hiển thị rõ, không tràn ngang ở `1280` & `1024`.
- **`/`, `/app`, `/download`, `/help`, `/contact`, `/login`**:
  - Đã kiểm tra ảnh live ở cả Desktop `1280×800` và Mobile `390×844`: header đồng bộ `56px`, không có ảnh gãy, không có tràn ngang, bố cục tối giản dễ đọc.

---

## 3. Kết quả kiểm chứng

- **Unit tests Meet (chạy tại commit `a76ea0d`):** **8/8 suite pass (97/97 tests)** gồm `meetReliabilityHardening.test.ts`, `webrtcFullMesh.test.ts`, `meetRealtime.test.ts`, `meetStabilityAndNotifications.test.ts`, `studyRoomService.test.ts`, `vipAndCouponAndRoomLimits.test.ts`, `roomGovernanceAndHostControls.test.ts`, `whiteboardAndRecorder.test.ts`.
  - *Lưu ý trung thực:* ở đợt commit sau (`a7ba1fd`, `47b8500`, `333956b`), máy Windows cục bộ chỉ còn ~756–774 MB RAM trống nên `tsc` cục bộ bị zone OOM; không chạy lại Vitest cục bộ sau 3 commit UI/bảo mật này. Tuy nhiên **Vercel cloud builder (8 GB RAM)** đã chạy `tsc && vite build` xanh 100% (`✓ built in 10.77s`, Workbox `sw.js` `102` precache entries).
- **Playwright live toàn site sau `333956b`:**
  - `10` route desktop (`1280×800`): `/`, `/app`, `/billing`, `/rooms`, `/calendar`, `/dashboard`, `/download`, `/help`, `/contact`, `/login` → **0 `consoleErrors`, 0 `pageErrors`, 0 HTTP ≥ 400, 0 `brokenImgs`, 0 `overflowX`**.
  - `6` route mobile (`390×844`): `/`, `/billing`, `/help`, `/contact`, `/download`, `/login` → **0 `pageErrors`, 0 `overflowX`**.
  - Live 2 thiết bị `/rooms/pod-free-02` (`1280×800` + `390×844?desktop=1`): `peersOnA: 1`, `peersOnB: 1`, sau 5s giữ nguyên `1 ↔ 1`, `gumBeforeToggleA: 1`, `gumAfterToggleA: 1` (`togglesDidNotReacquireGum: true`), `errorsA: []`, `errorsB: []`.

---

## 4. Hạng mục hạ tầng & chính sách còn cần bạn quyết định / thao tác tay

1. **Tạo phòng riêng gửi link sang máy khác (`api/rooms.ts` + DB `study_rooms`):**
   - Vercel Production (`axis-be33/pomodoro-workspace`) hiện thiếu `SUPABASE_SERVICE_ROLE_KEY`, nên `POST /api/rooms` trả `500`.
   - Bảng `public.study_rooms` trên `pomofocus-live` hiện chỉ có khóa chính `id UUID` (chưa có cột `slug` cho mã `xxxx-xxxx-xxxx`). Sau khi bạn thêm `SUPABASE_SERVICE_ROLE_KEY` và muốn lưu phòng riêng bền vững đa thiết bị, có thể chạy SQL additive sau trên Supabase:
     ```sql
     ALTER TABLE public.study_rooms
       ADD COLUMN IF NOT EXISTS slug TEXT;
     CREATE UNIQUE INDEX IF NOT EXISTS idx_study_rooms_slug
       ON public.study_rooms (lower(slug))
       WHERE slug IS NOT NULL;
     NOTIFY pgrst, 'reload schema';
     ```
2. **TURN server riêng cho 4G ↔ Wi-Fi Việt Nam:**
   - `openrelay.metered.ca` công cộng dễ nghẽn theo nhà mạng. Khi có tài khoản TURN riêng (Metered.ca hoặc Cloudflare Calls TURN), chỉ cần thêm 3 biến trên Vercel: `VITE_TURN_URLS`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`.
3. **Lệch thông số sức chứa phòng giữa `/billing` và code thật:**
   - `/billing` đang ghi Free `6` / PRO Năm `35` / Lifetime `60` người.
   - `studyRoomService.ts` và `/rooms` đang cho Free tối đa `10` người và khóa trần `Math.min(50, ...)` (tùy chọn `25`/`50`). Mình **chưa tự ý sửa con số gói cước** để tránh làm lệch chính sách kinh doanh — bạn chốt bộ số nào mình sẽ đồng bộ cả 2 nơi.
4. **Link mời `/rooms/*` trên trình duyệt điện thoại (`<768px`):**
   - Hiện vẫn đi qua `MobileWebPortal` theo routing guard cố ý ở `src/App.tsx` (muốn vào phòng phải thêm `?desktop=1` hoặc mở bằng APK). Nếu bạn muốn cho phép mở thẳng link mời `/rooms/<roomId>` trên trình duyệt mobile thì báo mình mở ngoại lệ route này.
5. **Ghi chú kỹ thuật nhỏ (`src/services/meet/localAdapter.ts:28`):**
   - Adapter offline/test này hardcode `plan: 'pro_lifetime'` khi tạo phòng; không ảnh hưởng luồng live nhưng nên giữ lưu ý để không tái sử dụng cho production.
6. **Ghi chú `GIVEAWAY_PRO` client-side:**
   - Đã chặn giả mạo từ user thường (chỉ nhận từ `MASTER_ADMINS`), nhưng về dài hạn việc cấp gói PRO thật vẫn nên chuyển sang Server API/Supabase RPC có xác thực chữ ký.
7. **Pre-flight Playbook (5 bước):**
   - Z-Index & Collision: Pass trên các route đã chụp.
   - Mobile Safe Area (`390px`): Pass (0 overflowX, `RoomControlBar` an toàn khi ghi âm).
   - State Singularity: Không còn 2 header/menu chồng nhau (`PlatformHeader` đã fix ở `55ead2f` + `de2abfc`).
   - Multi-Device Sync: Phòng công khai `pod-free-01..10` pass live 2 thiết bị; phòng riêng cần mục (1) phía trên để đồng bộ chéo thiết bị qua Cloud.
   - Founder & Role Test: Chưa test lại phiên Founder thật trong lượt audit này (chỉ kiểm tra khách vãng lai ở lượt chụp 16 màn hình); nên test lại nhanh sau khi merge PR.
