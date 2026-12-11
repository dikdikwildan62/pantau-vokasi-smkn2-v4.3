import { useMemo, useState } from 'react';
import { MessageSquare, Send, X } from 'lucide-react';
import { sendChatMessage } from '../lib/pklService';
import type { ChatMessage, PenempatanPKL, UserRole } from '../types/pkl';

interface InternalChatPanelProps {
  open: boolean;
  onClose?: () => void;
  inline?: boolean;
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  placements: PenempatanPKL[];
  messages: ChatMessage[];
  selectedPlacementId: string;
  onSelectPlacement: (id: string) => void;
}

export function InternalChatPanel({
  open,
  onClose,
  inline = false,
  actorUid,
  actorName,
  effectiveRole,
  placements,
  messages,
  selectedPlacementId,
  onSelectPlacement,
}: InternalChatPanelProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);

  const activePlacement = useMemo(
    () => placements.find((p) => p.id === selectedPlacementId) || placements[0] || null,
    [placements, selectedPlacementId]
  );

  const threadMessages = useMemo(() => {
    if (!activePlacement) return [];
    return messages.filter((m) => m.penempatanId === activePlacement.id);
  }, [messages, activePlacement]);

  if (!open && !inline) return null;

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlacement || !draft.trim() || sending) return;
    setSending(true);
    try {
      const senderRole: 'siswa' | 'guru' | 'admin' =
        effectiveRole === 'siswa'
          ? 'siswa'
          : effectiveRole === 'guru'
            ? 'guru'
            : 'admin';
      const receiverUid =
        effectiveRole === 'siswa' ? activePlacement.guruUid : activePlacement.siswaUid;
      await sendChatMessage({
        placement: activePlacement,
        senderUid: actorUid,
        senderName: actorName,
        senderRole,
        receiverUid,
        text: draft.trim(),
      });
      setDraft('');
    } finally {
      setSending(false);
    }
  };

  const chatBody = (
    <div className="flex flex-col h-full">
      <div className="px-4 sm:px-5 py-4 border-b pv-divider flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl pv-btn-primary flex items-center justify-center shrink-0">
            <MessageSquare className="w-4 h-4 text-[var(--pv-accent-icon-on-primary)]" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-bold pv-heading truncate">
              Chat Internal Bimbingan PKL
            </h2>
            <p className="text-xs pv-text-muted truncate">
              Komunikasi langsung Siswa &amp; Guru Pembimbing
            </p>
          </div>
        </div>
        {onClose && !inline && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup chat"
            className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center pv-text-muted hover:bg-[var(--pv-surface-subtle)] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {placements.length > 1 && (
        <div className="px-4 py-2.5 border-b pv-divider pv-surface-subtle shrink-0">
          <label className="sr-only">Pilih Siswa Bimbingan</label>
          <select
            value={activePlacement?.id || ''}
            onChange={(e) => onSelectPlacement(e.target.value)}
            className="w-full min-h-[38px] px-3 py-2 text-xs font-medium pv-input border rounded-xl"
          >
            {placements.map((p) => (
              <option key={p.id} value={p.id}>
                {p.siswaName} · {p.perusahaanName} (Pembimbing: {p.guruName})
              </option>
            ))}
          </select>
        </div>
      )}

      {activePlacement && (
        <div className="px-4 py-2 pv-surface-subtle border-b pv-divider text-[11px] pv-text-secondary flex flex-wrap items-center gap-x-2 gap-y-1 shrink-0">
          <span className="font-semibold pv-heading">{activePlacement.siswaName}</span>
          <span aria-hidden="true">·</span>
          <span>Guru: {activePlacement.guruName}</span>
          <span aria-hidden="true">·</span>
          <span>{activePlacement.perusahaanName}</span>
        </div>
      )}

      <div
        className={`flex-1 min-h-0 overflow-y-auto p-4 space-y-3 ${
          inline ? 'min-h-[240px] max-h-[min(460px,55dvh)]' : ''
        }`}
      >
        {!activePlacement ? (
          <div className="py-12 text-center text-xs pv-text-muted">
            Belum ada penempatan PKL yang terhubung untuk kanal chat ini.
          </div>
        ) : threadMessages.length === 0 ? (
          <div className="py-12 text-center text-xs pv-text-muted">
            Belum ada percakapan. Kirim pesan pertama untuk berkoordinasi dengan{' '}
            {effectiveRole === 'siswa' ? 'Guru Pembimbing' : 'Siswa'}.
          </div>
        ) : (
          threadMessages.map((msg) => {
            const isMine =
              msg.senderUid === actorUid ||
              (effectiveRole === 'siswa' && msg.senderRole === 'siswa') ||
              (effectiveRole === 'guru' && msg.senderRole === 'guru');
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div className="text-[11px] pv-text-muted mb-1 px-1 max-w-full truncate">
                  {msg.senderName} ·{' '}
                  {msg.senderRole === 'guru'
                    ? 'Guru'
                    : msg.senderRole === 'siswa'
                      ? 'Siswa'
                      : 'Admin'}
                </div>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words ${
                    isMine
                      ? 'pv-btn-primary rounded-br-sm'
                      : 'pv-surface-subtle border pv-text rounded-bl-sm'
                  }`}
                >
                  {msg.text}
                </div>
              </div>
            );
          })
        )}
      </div>

      <form
        onSubmit={handleSend}
        className="p-3 border-t pv-divider flex items-center gap-2 shrink-0"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!activePlacement || sending}
          placeholder={
            activePlacement
              ? 'Tulis pesan bimbingan atau tanya revisi jurnal...'
              : 'Pilih penempatan terlebih dahulu'
          }
          className="flex-1 min-w-0 min-h-[44px] px-3.5 py-2 text-sm rounded-xl border pv-input"
        />
        <button
          type="submit"
          disabled={!activePlacement || !draft.trim() || sending}
          className="min-h-[44px] px-4 rounded-xl pv-btn-accent text-sm font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Kirim</span>
        </button>
      </form>
    </div>
  );

  if (inline) {
    return (
      <div className="rounded-2xl border pv-surface overflow-hidden">
        {chatBody}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-[100dvh] pv-surface-elevated border-l flex flex-col safe-top safe-bottom"
        onClick={(e) => e.stopPropagation()}
      >
        {chatBody}
      </div>
    </div>
  );
}
