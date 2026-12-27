import React from 'react';
import {
  X,
  Gift,
  MicOff,
  UserX,
  ShieldCheck,
  Sliders,
  Mic,
  Monitor,
  Lock,
  Users,
  Settings,
  Check,
  Trash2
} from 'lucide-react';
import { UiSymbol } from '../common/UiSymbol';

export interface SelectedAdminMember {
  id: string;
  userId?: string;
  name: string;
  role?: string;
}

export interface RoomAdminModalProps {
  selectedMemberForAdmin: SelectedAdminMember | null;
  onCloseMemberModal: () => void;
  onGiveawayPro: (member: SelectedAdminMember, months: number) => void;
  onForceMute: (member: SelectedAdminMember) => void;
  onKickMember: (member: SelectedAdminMember) => void;
  isHostControlsModalOpen: boolean;
  onCloseHostControls: () => void;
  isMaster: boolean;
  room: any;
  otherParticipants: Array<{ id: string; name: string; role?: string }>;
  onToggleRoomSetting: (key: 'allow_mic' | 'allow_screen_share' | 'is_locked', val: boolean) => void;
  editRoomTitle: string;
  setEditRoomTitle: (val: string) => void;
  editRoomPasscode: string;
  setEditRoomPasscode: (val: string) => void;
  onSaveRoomDetails: () => void;
  onOpenConfirmDelete: () => void;
}

export const RoomAdminModal: React.FC<RoomAdminModalProps> = ({
  selectedMemberForAdmin,
  onCloseMemberModal,
  onGiveawayPro,
  onForceMute,
  onKickMember,
  isHostControlsModalOpen,
  onCloseHostControls,
  isMaster,
  room,
  otherParticipants,
  onToggleRoomSetting,
  editRoomTitle,
  setEditRoomTitle,
  editRoomPasscode,
  setEditRoomPasscode,
  onSaveRoomDetails,
  onOpenConfirmDelete
}) => {
  return (
    <>
      {/* Modal Quản Trị Thành Viên */}
      {selectedMemberForAdmin && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
        >
          <div className="w-full max-w-sm rounded-2xl bg-neutral-900 border border-white/15 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-full bg-gradient-to-tr from-zinc-700 to-zinc-700 flex items-center justify-center text-white font-bold text-base shadow">
                  {(selectedMemberForAdmin.name || 'K').charAt(0).toUpperCase()}
                </div>
                <div>
                  <h4 className="text-sm font-bold text-white">{selectedMemberForAdmin.name}</h4>
                  <div className="text-[10px] text-neutral-400 capitalize">
                    Vai trò hiện tại: {selectedMemberForAdmin.role}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseMemberModal}
                className="p-1 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[11px] font-semibold text-neutral-400">Đặc quyền quản trị</div>

              <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-2">
                <div className="text-[11px] font-medium text-zinc-300 flex items-center gap-1.5">
                  <Gift size={13} />
                  <span>Tặng gói PRO ngay lập tức</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onGiveawayPro(selectedMemberForAdmin, 1)}
                    className="py-1.5 px-2 rounded-lg bg-zinc-700/20 hover:bg-zinc-700/30 text-zinc-200 border border-zinc-500/30 font-semibold text-[11px] transition cursor-pointer"
                  >
                    1 tháng
                  </button>
                  <button
                    type="button"
                    onClick={() => onGiveawayPro(selectedMemberForAdmin, 12)}
                    className="py-1.5 px-2 rounded-lg bg-zinc-700/20 hover:bg-zinc-700/30 text-zinc-200 border border-zinc-500/30 font-semibold text-[11px] transition cursor-pointer"
                  >
                    1 năm
                  </button>
                  <button
                    type="button"
                    onClick={() => onGiveawayPro(selectedMemberForAdmin, 999)}
                    className="py-1.5 px-2 rounded-lg bg-gradient-to-r from-zinc-700 to-zinc-700 hover:from-zinc-600 hover:to-zinc-600 text-white font-bold text-[11px] shadow transition cursor-pointer"
                  >
                    Trọn đời
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onForceMute(selectedMemberForAdmin)}
                className="w-full p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 text-neutral-200 transition cursor-pointer"
              >
                <MicOff size={14} className="text-zinc-300" />
                <span>Tắt micro bắt buộc (force mute)</span>
              </button>

              <button
                type="button"
                onClick={() => onKickMember(selectedMemberForAdmin)}
                className="w-full p-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 flex items-center gap-2 text-rose-300 font-semibold transition cursor-pointer"
              >
                <UserX size={14} className="text-rose-400" />
                <span>Mời ra khỏi phòng (kick &amp; ban)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BẢNG QUẢN TRỊ PHÒNG HỌC (HOST CONTROLS PANEL) */}
      {isHostControlsModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="host-controls-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md select-none"
        >
          <div className="w-full max-w-lg rounded-3xl border border-white/10 bg-neutral-900/95 p-6 shadow-2xl backdrop-blur-2xl text-white space-y-5 animate-in fade-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-zinc-700/15 border border-zinc-500/30 flex items-center justify-center text-zinc-300">
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white flex items-center gap-2">
                    <span>Quản trị phòng học</span>
                    {isMaster ? (
                      <span className="px-2 py-0.5 rounded-full bg-zinc-700/20 border border-zinc-500/40 text-[10px] text-zinc-300 font-extrabold">
                        <UiSymbol name="👑" /> Quyền quản trị
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-zinc-700/20 text-[10px] text-zinc-300 font-bold">
                        Chủ phòng
                      </span>
                    )}
                  </h3>
                  <p className="text-[11px] text-neutral-400">
                    {isMaster
                      ? 'Đặc quyền Tối cao: Can thiệp và kiểm soát toàn bộ phòng học.'
                      : 'Quyền Host độc quyền: Giữ quyền vĩnh viễn, chống chiếm phòng.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                data-testid="btn-close-host-controls"
                onClick={onCloseHostControls}
                className="p-1.5 rounded-xl hover:bg-white/10 text-neutral-400 hover:text-white transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* 1. CÔNG TẮC AN TOÀN */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold text-neutral-300 normal-case tracking-wider flex items-center gap-1.5">
                <Sliders size={13} className="text-zinc-300" />
                <span>Công tắc an toàn (host toggles)</span>
              </h4>

              <div className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-white/10 hover:border-white/20 transition">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-xl ${room?.settings?.allow_mic !== false ? 'bg-zinc-700/15 text-zinc-300' : 'bg-rose-500/15 text-rose-400'}`}>
                    <Mic size={16} />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white">Cho phép bật micro</div>
                    <div className="text-[11px] text-neutral-400">
                      {room?.settings?.allow_mic !== false
                        ? 'Thành viên được tự do bật mic'
                        : 'Đã khóa mic: toàn bộ mic khách bị mute cưỡng chế'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="toggle-host-allow-mic"
                  onClick={() => onToggleRoomSetting('allow_mic', !(room?.settings?.allow_mic !== false))}
                  className={`w-12 h-6 rounded-full transition-colors relative cursor-pointer ${
                    room?.settings?.allow_mic !== false ? 'bg-[#60A5FA]' : 'bg-neutral-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform absolute top-1 left-1 ${
                      room?.settings?.allow_mic !== false ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-white/10 hover:border-white/20 transition">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-xl ${room?.settings?.allow_screen_share !== false ? 'bg-zinc-700/15 text-zinc-300' : 'bg-rose-500/15 text-rose-400'}`}>
                    <Monitor size={16} />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white">Cho phép chia sẻ màn hình</div>
                    <div className="text-[11px] text-neutral-400">
                      {room?.settings?.allow_screen_share !== false
                        ? 'Thành viên được chia sẻ màn hình'
                        : 'Đã chặn chia sẻ màn hình của thành viên'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="toggle-host-allow-screen"
                  onClick={() => onToggleRoomSetting('allow_screen_share', !(room?.settings?.allow_screen_share !== false))}
                  className={`w-12 h-6 rounded-full transition-colors relative cursor-pointer ${
                    room?.settings?.allow_screen_share !== false ? 'bg-[#60A5FA]' : 'bg-neutral-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform absolute top-1 left-1 ${
                      room?.settings?.allow_screen_share !== false ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between p-3 rounded-2xl bg-white/5 border border-white/10 hover:border-white/20 transition">
                <div className="flex items-center gap-3">
                  <div className={`p-2 rounded-xl ${room?.settings?.is_locked ? 'bg-zinc-700/15 text-zinc-300' : 'bg-white/10 text-neutral-400'}`}>
                    <Lock size={16} />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-white">Khóa phòng (lock room)</div>
                    <div className="text-[11px] text-neutral-400">
                      {room?.settings?.is_locked
                        ? 'Phòng đang khóa: Không cho người mới vào'
                        : 'Phòng mở: Khách có link hợp lệ được vào'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="toggle-host-lock-room"
                  onClick={() => onToggleRoomSetting('is_locked', !room?.settings?.is_locked)}
                  className={`w-12 h-6 rounded-full transition-colors relative cursor-pointer ${
                    room?.settings?.is_locked ? 'bg-[#60A5FA]' : 'bg-neutral-700'
                  }`}
                >
                  <div
                    className={`w-4 h-4 rounded-full bg-white transition-transform absolute top-1 left-1 ${
                      room?.settings?.is_locked ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            {/* 2. DANH SÁCH THÀNH VIÊN ĐANG ONLINE */}
            <div className="space-y-2 pt-2 border-t border-white/10">
              <h4 className="text-xs font-bold text-neutral-300 normal-case tracking-wider flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Users size={13} className="text-zinc-300" />
                  <span>Thành viên trong phòng ({otherParticipants.length + 1})</span>
                </span>
                <span className="text-[10px] text-neutral-400 font-normal">
                  Bấm nút nóng để can thiệp
                </span>
              </h4>

              {otherParticipants.length === 0 ? (
                <div className="p-4 rounded-xl bg-white/5 text-center text-xs text-neutral-400">
                  Hiện chưa có thành viên nào khác trong phòng.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                  {otherParticipants.map((peer) => (
                    <div
                      key={peer.id}
                      className="flex items-center justify-between p-2.5 rounded-xl bg-white/5 border border-white/10 text-xs"
                    >
                      <div className="flex items-center gap-2 truncate mr-2">
                        <div className="w-7 h-7 rounded-lg bg-neutral-800 border border-white/10 flex items-center justify-center font-bold text-[11px] text-white shrink-0">
                          {peer.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="truncate">
                          <div className="font-semibold text-white truncate flex items-center gap-1.5">
                            <span className="truncate">{peer.name}</span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-white/10 text-neutral-300 shrink-0">
                              {peer.role === 'host' ? 'Host' : peer.role === 'member' ? 'Pro' : 'Free'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          data-testid={`btn-host-mute-${peer.id}`}
                          onClick={() => onForceMute(peer)}
                          className="px-2.5 py-1 rounded-lg bg-zinc-700/15 hover:bg-zinc-700/25 border border-zinc-500/30 text-zinc-300 text-[11px] font-medium transition cursor-pointer flex items-center gap-1"
                          title="Tắt mic bắt buộc"
                        >
                          <MicOff size={12} />
                          <span>Tắt mic</span>
                        </button>

                        <button
                          type="button"
                          data-testid={`btn-host-kick-${peer.id}`}
                          onClick={() => onKickMember(peer)}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] font-medium transition cursor-pointer flex items-center gap-1"
                          title="Đuổi khỏi phòng"
                        >
                          <UserX size={12} />
                          <span>Kick</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 3. CÀI ĐẶT & XÓA PHÒNG VĨNH VIỄN */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              <h4 className="text-xs font-bold text-neutral-300 normal-case tracking-wider flex items-center gap-1.5">
                <Settings size={13} className="text-zinc-300" />
                <span>Cài đặt phòng học</span>
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Tên phòng học</label>
                  <input
                    type="text"
                    value={editRoomTitle}
                    onChange={(e) => setEditRoomTitle(e.target.value)}
                    placeholder={room?.title || 'Tên phòng...'}
                    className="w-full px-3 py-1.5 rounded-lg bg-neutral-950 border border-white/10 text-xs text-white placeholder-zinc-400 focus:outline-none focus:border-zinc-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-neutral-400 mb-1">Mật khẩu pin (để trống nếu mở)</label>
                  <input
                    type="text"
                    value={editRoomPasscode}
                    onChange={(e) => setEditRoomPasscode(e.target.value)}
                    placeholder={room?.passcode || 'Không mật khẩu'}
                    className="w-full px-3 py-1.5 rounded-lg bg-neutral-950 border border-white/10 text-xs text-white placeholder-zinc-400 font-mono focus:outline-none focus:border-zinc-500"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="btn-host-save-details"
                  onClick={onSaveRoomDetails}
                  className="flex-1 py-2 px-3 rounded-xl bg-zinc-700 hover:bg-zinc-600 text-white font-bold text-xs transition cursor-pointer shadow-sm active:scale-95 flex items-center justify-center gap-1.5"
                >
                  <Check size={13} />
                  <span>Lưu thông tin phòng</span>
                </button>

                <button
                  type="button"
                  data-testid="btn-host-delete-room"
                  onClick={onOpenConfirmDelete}
                  className="py-2 px-3 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-semibold text-xs transition cursor-pointer active:scale-95 flex items-center gap-1"
                >
                  <Trash2 size={13} />
                  <span>Xóa phòng vĩnh viễn</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
