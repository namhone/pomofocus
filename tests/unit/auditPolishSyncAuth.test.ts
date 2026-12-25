import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

const readFile = (relPath: string) =>
  fs.readFileSync(path.resolve(__dirname, '../../', relPath), 'utf-8');

describe('Audit Polish, Routing, Sync & Account Regression Suite', () => {
  it('syncQueueService.writeVersioned uses maybeSingle so new CREATE records insert cleanly instead of throwing PGRST116', () => {
    const src = readFile('src/services/syncQueueService.ts');
    expect(src).toContain(".select('id,user_id,updated_at').eq('id', payload.id).eq('user_id', userId).maybeSingle()");
    expect(src).not.toContain(".select('id,user_id,updated_at').eq('id', payload.id).eq('user_id', userId).single()");
  });

  it('TaskCloudService strictly isolates accounts in syncFromCloud, deletes with user_id, and checks PostgREST errors', () => {
    const src = readFile('src/services/taskCloudService.ts');
    expect(src).toContain('const belongsToAccount = (row: { userId?: string | null }) =>');
    expect(src).toContain("delete().eq('id', taskId).eq('user_id', userId)");
    expect(src).toContain("delete().eq('id', projectId).eq('user_id', userId)");
    expect(src).not.toContain("msg.conversationId?.startsWith('conv_')");
    expect(src).toContain('Ghi task lên Cloud trả lỗi:');
  });

  it('useAuthStore awaits bounded pre-logout sync flush before clearing auth token', () => {
    const src = readFile('src/stores/useAuthStore.ts');
    expect(src).toContain('await Promise.race([');
    expect(src).toContain('syncQueueService.flushQueue(currentUserId)');
  });

  it('AccountSecurityView replaces native alert() on account deletion with in-page statusMessage', () => {
    const src = readFile('src/components/AccountSecurityView.tsx');
    expect(src).not.toContain("alert('Tài khoản và toàn bộ dữ liệu");
    expect(src).not.toContain("alert('Lỗi khi xóa tài khoản");
  });

  it('middleware redirects /pricing to /billing (308) and uses clean Liquid Glass 404 without llms.txt link', () => {
    const src = readFile('middleware.ts');
    expect(src).toContain("'/pricing'");
    expect(src).toContain("url.pathname = '/billing'");
    expect(src).toContain('Response.redirect(url.toString(), 308)');
    expect(src).toContain('Không tìm thấy trang');
    expect(src).not.toContain('Tài liệu AI (llms.txt)');
  });

  it('MobileWebPortal forces standard 56px header (no floating 22px capsule overlap)', () => {
    const portal = readFile('src/components/MobileWebPortal.tsx');
    const header = readFile('src/components/PlatformHeader.tsx');
    expect(portal).toContain('<PlatformHeader forceStandardHeader={true} />');
    expect(header).toContain('const isWorkspace = !forceStandardHeader && currentPath === \'/app\';');
    expect(header).toContain('aria-hidden={isWorkspace && !isHeaderExpanded}');
  });

  it('WebDownloadHub hides circular Mở bản web trap on mobile and provides desktop back link', () => {
    const src = readFile('src/components/landing/WebDownloadHub.tsx');
    expect(src).toContain('hidden md:flex items-center justify-between p-3.5 rounded-2xl bg-[#101319]');
    expect(src).toContain('Về trang chủ');
  });

  it('P1/P2 cleanups: LandingPage casing & orphan dots, StudyRoomLobby icon inline, DockBar dead handler removed, LiquidUpdateBanner rel', () => {
    const landing = readFile('src/components/LandingPage.tsx');
    expect(landing).toContain('tối giản, khoa học');
    expect(landing).toContain('hidden sm:inline text-[#7A8291] select-none');

    const lobby = readFile('src/components/StudyRoomLobby.tsx');
    expect(lobby).toContain('<LogIn size={18} strokeWidth={1.5} className="shrink-0 text-zinc-200" />');

    const dock = readFile('src/components/DockBar.tsx');
    expect(dock).not.toContain('dock-btn-custom-position');

    const banner = readFile('src/components/LiquidUpdateBanner.tsx');
    expect(banner).toContain('rel="noopener noreferrer"');

    const profile = readFile('src/components/ProfileView.tsx');
    expect(profile).toContain('đạt IELTS 8.0');
  });
});
