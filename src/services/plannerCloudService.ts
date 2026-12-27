import { db, PlannerBlockRecord } from '../db';
import { supabase } from '../lib/supabase';
import { syncQueueService } from './syncQueueService';

function dispatchPlannerSyncEvent(): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent('pomofocus_planner_sync'));
  }
}

export class PlannerCloudService {
  /**
   * Tải và hợp nhất danh sách khối lịch học (planner_blocks) giữa IndexedDB và Supabase Cloud.
   */
  static async fetchBlocks(userId?: string | null): Promise<PlannerBlockRecord[]> {
    const effectiveUserId = userId && userId !== 'guest' ? userId : null;
    const belongsToAccount = (blk: PlannerBlockRecord) =>
      !effectiveUserId
        ? !blk.userId || blk.userId === 'guest'
        : !blk.userId || blk.userId === effectiveUserId || blk.userId === 'guest';

    if (!effectiveUserId) {
      const local = await db.planner_blocks.toArray();
      return local.filter((b) => belongsToAccount(b) && !b.deletedAt);
    }

    try {
      const { data: cloudRows, error } = await supabase
        .from('planner_blocks')
        .select('*')
        .eq('user_id', effectiveUserId);

      if (!error && Array.isArray(cloudRows)) {
        const pendingMutations = (await db.sync_queue.toArray()).filter(
          (m) => m.tableName === 'planner_blocks' && (!m.userId || m.userId === effectiveUserId)
        );
        const pendingRecordIds = new Set(pendingMutations.map((m) => m.recordId));

        for (const row of cloudRows) {
          if (!row?.id || row.user_id !== effectiveUserId) continue;
          if (pendingRecordIds.has(row.id)) continue;

          const cloudUpdatedAt = Date.parse(row.updated_at || row.created_at || '') || Date.now();
          const cloudCreatedAt = Date.parse(row.created_at || '') || cloudUpdatedAt;
          const cloudDeletedAt = row.deleted_at ? Date.parse(row.deleted_at) : null;

          const local = await db.planner_blocks.get(row.id);
          if (local && (local.updatedAt ?? 0) > cloudUpdatedAt) {
            continue;
          }

          if (cloudDeletedAt) {
            await db.planner_blocks.delete(row.id);
            continue;
          }

          const mapped: PlannerBlockRecord = {
            id: row.id,
            userId: effectiveUserId,
            dateString: row.date_string,
            startHour: Number(row.start_hour),
            title: row.title,
            taskId: row.task_id || null,
            completed: Boolean(row.completed),
            createdAt: cloudCreatedAt,
            updatedAt: cloudUpdatedAt,
            deletedAt: null,
            synced: true,
          };
          await db.planner_blocks.put(mapped);
        }
      }
    } catch (err) {
      console.warn('[PlannerCloudService] Lỗi đồng bộ planner_blocks từ Cloud, dùng dữ liệu cục bộ:', err);
    }

    const merged = await db.planner_blocks.toArray();
    return merged.filter((b) => belongsToAccount(b) && !b.deletedAt);
  }

  /**
   * Tạo mới hoặc cập nhật một khối lịch học cục bộ và đẩy vào hàng đợi đồng bộ Cloud.
   */
  static async upsertBlock(
    block: PlannerBlockRecord,
    userId?: string | null
  ): Promise<PlannerBlockRecord> {
    const effectiveUserId = userId && userId !== 'guest' ? userId : 'guest';
    const existing = await db.planner_blocks.get(block.id);
    const now = Date.now();

    const record: PlannerBlockRecord = {
      ...block,
      userId: effectiveUserId,
      createdAt: block.createdAt ?? existing?.createdAt ?? now,
      updatedAt: now,
      deletedAt: null,
      synced: false,
    };

    await db.planner_blocks.put(record);
    dispatchPlannerSyncEvent();

    if (effectiveUserId !== 'guest') {
      await syncQueueService.enqueueMutation({
        userId: effectiveUserId,
        tableName: 'planner_blocks',
        recordId: record.id,
        action: existing ? 'UPDATE' : 'CREATE',
        payload: record,
      });

      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await syncQueueService.flushQueue(effectiveUserId).catch(() => {});
      }
    }

    return record;
  }

  /**
   * Xóa một khối lịch học cục bộ và đẩy thao tác xóa lên Supabase Cloud.
   */
  static async deleteBlock(id: string, userId?: string | null): Promise<void> {
    const effectiveUserId = userId && userId !== 'guest' ? userId : 'guest';
    await db.planner_blocks.delete(id);
    dispatchPlannerSyncEvent();

    if (effectiveUserId !== 'guest') {
      await syncQueueService.enqueueMutation({
        userId: effectiveUserId,
        tableName: 'planner_blocks',
        recordId: id,
        action: 'DELETE',
        payload: { id },
      });

      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
        await syncQueueService.flushQueue(effectiveUserId).catch(() => {});
      }
    }
  }

  /**
   * Hợp nhất các khối lịch học tạo ở chế độ Khách (guest) vào tài khoản sau khi đăng nhập.
   */
  static async mergeGuestBlocksOnLogin(newUserId: string): Promise<void> {
    if (!newUserId || newUserId === 'guest') return;
    try {
      const allBlocks = await db.planner_blocks.toArray();
      let migrated = 0;

      for (const blk of allBlocks) {
        if (!blk.userId || blk.userId === 'guest') {
          const updated: PlannerBlockRecord = {
            ...blk,
            userId: newUserId,
            createdAt: blk.createdAt ?? Date.now(),
            updatedAt: blk.updatedAt ?? Date.now(),
            deletedAt: blk.deletedAt ?? null,
            synced: false,
          };
          await db.planner_blocks.put(updated);
          await syncQueueService.enqueueMutation({
            userId: newUserId,
            tableName: 'planner_blocks',
            recordId: updated.id,
            action: 'CREATE',
            payload: updated,
          });
          migrated++;
        }
      }

      if (migrated > 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        await syncQueueService.flushQueue(newUserId);
        dispatchPlannerSyncEvent();
      }
    } catch (err) {
      console.warn('[PlannerCloudService] Lỗi hợp nhất planner_blocks khách:', err);
    }
  }
}
