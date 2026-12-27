import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { RouterProvider } from './services/router.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { registerSW } from 'virtual:pwa-register';
import { isNativeApiRuntime } from './utils/apiConfig';
import './index.css';
import 'katex/dist/katex.min.css';

// Tự động kiểm tra Service Worker nền nhưng TUYỆT ĐỐI KHÔNG tự reload trang khi đang ở trong phòng học/phiên làm việc
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && !isNativeApiRuntime()) {
  registerSW({
    immediate: true,
    onNeedRefresh() {
      const path = window.location.pathname || '';
      const isInActiveRoom = path.startsWith('/rooms/') || path.startsWith('/room/');
      if (isInActiveRoom) {
        console.info('[SW] Có bản cập nhật mới — trì hoãn tải lại để không làm rớt phòng Meet.');
        (window as any).__pomoSwNeedsRefresh = true;
        window.dispatchEvent(new CustomEvent('pomofocus:sw-update-available'));
        return;
      }
      // Không cưỡng bức reload cả trên trang khác khi đang có dữ liệu phiên làm việc
      window.dispatchEvent(new CustomEvent('pomofocus:sw-update-available'));
    }
  });
}

// APK assets are versioned by Android, not a service worker left by an older APK.
if (isNativeApiRuntime() && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then(registrations => {
    for (const registration of registrations) void registration.unregister();
  }).catch(() => {});
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <RouterProvider>
        <App />
      </RouterProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
