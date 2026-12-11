import { useState } from 'react';
import { Bell, CheckCheck, FileWarning, MessageSquare, X } from 'lucide-react';
import { markNotificationRead } from '../lib/pklService';
import type { NotificationItem } from '../types/pkl';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  actorUid: string;
  notifications: NotificationItem[];
  onNavigateToJurnal?: () => void;
  onOpenChat?: () => void;
}

export function NotificationDrawer({
  open,
  onClose,
  actorUid,
  notifications,
  onNavigateToJurnal,
  onOpenChat,
}: NotificationDrawerProps) {
  const [markingAll, setMarkingAll] = useState(false);

  if (!open) return null;

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleMarkAllRead = async () => {
    if (markingAll) return;
    const unread = notifications.filter((n) => !n.isRead);
    if (unread.length === 0) return;
    setMarkingAll(true);
    try {
      await Promise.all(unread.map((n) => markNotificationRead(n.id, actorUid)));
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md pv-surface-elevated h-[100dvh] border-l flex flex-col safe-top safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 sm:px-5 py-4 border-b pv-divider flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="w-5 h-5 pv-accent-text shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold pv-heading truncate">
                Pusat Notifikasi Otomatis
              </h2>
              <p className="text-xs pv-text-muted tabular-nums truncate">
                {unreadCount} belum dibaca · {notifications.length} total
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup notifikasi"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center pv-text-muted hover:bg-[var(--pv-surface-subtle)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {unreadCount > 0 && (
          <div className="px-5 py-2.5 pv-surface-subtle border-b pv-divider flex justify-end">
            <button
              type="button"
              disabled={markingAll}
              onClick={handleMarkAllRead}
              className="text-xs font-semibold pv-accent-text hover:underline flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <CheckCheck className="w-4 h-4" />
              <span>{markingAll ? 'Memperbarui...' : 'Tandai semua telah dibaca'}</span>
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto pv-divide">
          {notifications.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium pv-heading">
                Belum ada notifikasi aktivitas
              </p>
              <p className="mt-1 text-xs pv-text-muted">
                Notifikasi otomatis akan muncul saat plotting penempatan baru, presensi/jurnal baru, revisi jurnal, atau pesan masuk.
              </p>
            </div>
          ) : (
            notifications.map((item) => {
              const isRevision = item.type === 'jurnal_revisi';
              const isJurnalLink =
                item.type === 'jurnal_revisi' ||
                item.type === 'jurnal_baru' ||
                item.type === 'jurnal_disetujui';
              const isChat = item.type === 'chat_baru';
              return (
                <div
                  key={item.id}
                  className={`p-4 transition-colors ${
                    item.isRead
                      ? ''
                      : isRevision
                        ? 'pv-warn-box'
                        : 'pv-accent-soft'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <div
                        className={`mt-0.5 w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isRevision
                            ? 'pv-warn-box border'
                            : isChat
                              ? 'pv-info-box'
                              : 'pv-accent-soft'
                        }`}
                      >
                        {isRevision ? (
                          <FileWarning className="w-4 h-4 text-[var(--pv-warn-accent)]" />
                        ) : isChat ? (
                          <MessageSquare className="w-4 h-4 text-[var(--pv-info-text)]" />
                        ) : (
                          <Bell className="w-4 h-4 pv-accent-text" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold pv-heading break-words">
                          {item.title}
                        </div>
                        <p className="mt-1 text-xs pv-text-secondary leading-relaxed break-words">
                          {item.message}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] pv-text-muted">
                          <span>Oleh: {item.actorName}</span>
                          {!item.isRead && (
                            <button
                              type="button"
                              onClick={() => markNotificationRead(item.id, actorUid)}
                              className="font-semibold pv-accent-text hover:underline cursor-pointer"
                            >
                              Tandai dibaca
                            </button>
                          )}
                          {isJurnalLink && onNavigateToJurnal && (
                            <button
                              type="button"
                              onClick={() => {
                                onNavigateToJurnal();
                                onClose();
                              }}
                              className={`font-semibold hover:underline cursor-pointer ${
                                isRevision
                                  ? 'text-[var(--pv-warn-accent)]'
                                  : 'pv-accent-text'
                              }`}
                            >
                              Buka Jurnal
                            </button>
                          )}
                          {isChat && onOpenChat && (
                            <button
                              type="button"
                              onClick={() => {
                                onOpenChat();
                                onClose();
                              }}
                              className="font-semibold text-[var(--pv-info-text)] hover:underline cursor-pointer"
                            >
                              Buka Chat
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
