import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpenCheck,
  Building2,
  CalendarCheck2,
  CheckCircle2,
  Database,
  FileText,
  FileWarning,
  MapPin,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  computeRekapPerProgram,
  enrichMasterSiswa,
} from '../lib/pklMaster';
import {
  reviewJurnalHarian,
  submitLaporanKendala,
  todayLocalISO,
  updateLaporanKendalaStatus,
  verifyAbsensi,
} from '../lib/pklService';
import type {
  AbsensiPKL,
  AdminProfile,
  ChatMessage,
  DudiProfile,
  GuruProfile,
  JurnalHarian,
  KunjunganLapangan,
  LaporanKendala,
  MasterSiswaPKL,
  MenuId,
  MitraDudi,
  NotificationItem,
  PenempatanPKL,
  PengajuanDudi,
  PenilaianPKL,
  PklSettings,
  SecurityAuditLog,
  SertifikatPkl,
  SiswaProfile,
  UserAuth,
  UserRole,
} from '../types/pkl';
import { InternalChatPanel } from './InternalChatPanel';
import { PresensiCameraPanel } from './PresensiCameraPanel';

function ReportKendalaWidget({
  actorUid,
  actorName,
  pelaporRole,
  placements,
}: {
  actorUid: string;
  actorName: string;
  pelaporRole: 'guru' | 'dudi';
  placements: PenempatanPKL[];
}) {
  const [open, setOpen] = useState(false);
  const [placementId, setPlacementId] = useState(placements[0]?.id || '');
  const [tingkat, setTingkat] = useState<'normal' | 'darurat'>('normal');
  const [judul, setJudul] = useState('');
  const [deskripsi, setDeskripsi] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (judul.trim().length < 3 || deskripsi.trim().length < 5) {
      setMsg({
        type: 'error',
        text: 'Judul kendala minimal 3 karakter dan deskripsi minimal 5 karakter.',
      });
      return;
    }
    setSaving(true);
    setMsg(null);
    const chosen = placements.find((p) => p.id === placementId);
    try {
      await submitLaporanKendala({
        pelaporUid: actorUid,
        pelaporName: actorName,
        pelaporRole,
        penempatanId: chosen?.id || '',
        siswaName: chosen?.siswaName || '',
        perusahaanName: chosen?.perusahaanName || '',
        tingkat,
        judul: judul.trim(),
        deskripsi: deskripsi.trim(),
      });
      setJudul('');
      setDeskripsi('');
      setTingkat('normal');
      setMsg({
        type: 'success',
        text: 'Laporan kendala berhasil dikirim ke Koordinator PKL / Admin Sekolah.',
      });
    } catch (err) {
      setMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim laporan kendala.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setMsg(null);
          setOpen(true);
        }}
        className="min-h-[40px] px-3.5 py-2 rounded-xl border pv-warn-box text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
      >
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>Laporkan Kendala / Darurat PKL</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-lg pv-surface-elevated border rounded-2xl p-5 space-y-4 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b pv-divider">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-[var(--pv-warn-accent)] shrink-0" />
                <h3 className="font-display text-sm font-bold pv-heading">
                  Laporan Kendala / Kondisi Darurat PKL
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup dialog"
                className="p-1.5 rounded-lg pv-btn-ghost cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {msg && (
              <div
                className={`p-3 rounded-xl border ${
                  msg.type === 'success' ? 'pv-accent-soft' : 'pv-danger-box'
                }`}
              >
                {msg.text}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold pv-heading mb-1">
                    Siswa / Lokasi Terkait
                  </label>
                  <select
                    value={placementId}
                    onChange={(e) => setPlacementId(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input"
                  >
                    <option value="">Umum / Seluruh Penempatan</option>
                    {placements.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.siswaName} — {p.perusahaanName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold pv-heading mb-1">
                    Tingkat Prioritas
                  </label>
                  <select
                    value={tingkat}
                    onChange={(e) => setTingkat(e.target.value as 'normal' | 'darurat')}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border pv-input"
                  >
                    <option value="normal">Normal (Koordinasi)</option>
                    <option value="darurat">Darurat (Butuh Penanganan Segera)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold pv-heading mb-1">Judul Kendala *</label>
                <input
                  type="text"
                  required
                  value={judul}
                  onChange={(e) => setJudul(e.target.value)}
                  placeholder="Contoh: Siswa sakit berkepanjangan / pindah divisi / insiden K3"
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl border pv-input"
                />
              </div>

              <div>
                <label className="block font-semibold pv-heading mb-1">
                  Kronologi &amp; Kebutuhan Tindak Lanjut *
                </label>
                <textarea
                  required
                  rows={3}
                  value={deskripsi}
                  onChange={(e) => setDeskripsi(e.target.value)}
                  placeholder="Jelaskan detail kejadian agar Pokja PKL Sekolah dapat segera membantu..."
                  className="w-full px-3 py-2 rounded-xl border pv-input"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t pv-divider">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl pv-btn-ghost font-semibold cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl pv-btn-primary font-semibold cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Mengirim...' : 'Kirim ke Koordinator PKL'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

interface SharedDashboardProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  placements: PenempatanPKL[];
  absensiList: AbsensiPKL[];
  jurnalList: JurnalHarian[];
  kunjunganList: KunjunganLapangan[];
  penilaianList: PenilaianPKL[];
  notifications: NotificationItem[];
  chatMessages: ChatMessage[];
  mitraDudi?: MitraDudi[];
  masterSiswa?: MasterSiswaPKL[];
  onNavigate: (menu: MenuId) => void;
  onOpenChat: () => void;
  selectedPlacementId: string;
  onSelectPlacement: (id: string) => void;
}

// 1. SISWA: Mobile-First Ringan (Swafoto Langsung, GPS Geofence, & Pengingat)
export function SiswaMobileDashboard({
  actorUid,
  actorName,
  effectiveRole,
  placements,
  absensiList,
  jurnalList,
  penilaianList,
  notifications,
  mitraDudi = [],
  masterSiswa = [],
  onNavigate,
  onOpenChat,
}: SharedDashboardProps) {
  const activePlacement =
    placements.find(
      (p) =>
        p.status === 'aktif' &&
        Boolean(p.dudiUid?.trim()) &&
        Boolean(p.perusahaanName?.trim()) &&
        p.perusahaanName.trim().toLowerCase() !== 'belum ditempatkan'
    ) || null;
  const latestPlacement = placements[0] || null;
  const today = todayLocalISO();
  const todayAbsensi = absensiList.find(
    (a) => a.penempatanId === activePlacement?.id && a.tanggal === today
  );
  const revisionJournals = jurnalList.filter((j) => j.statusReview === 'perlu_revisi');
  const latestScore = penilaianList[0] || null;
  const unreadNotifs = notifications.filter((n) => !n.isRead).length;

  return (
    <div className="space-y-6">
      {/* Alert Banner when a Journal needs revision */}
      {revisionJournals.length > 0 && (
        <div className="rounded-2xl border pv-warn-box p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl pv-surface border flex items-center justify-center shrink-0">
              <FileWarning className="w-5 h-5 text-[var(--pv-warn-accent)]" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold">
                {revisionJournals.length} Jurnal Harian Memerlukan Revisi
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed opacity-90 break-words">
                {revisionJournals[0].judulKegiatan} — {revisionJournals[0].catatanRevisi || 'Silakan periksa catatan pembimbing.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('jurnal')}
            className="min-h-[44px] px-4 py-2.5 rounded-xl pv-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>Perbaiki Sekarang</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Mobile-First Split expanding cleanly to Desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live Selfie Camera, GPS Geofence & Smart Reminder Check-In/Out */}
        <div className="lg:col-span-7 min-w-0">
          <PresensiCameraPanel
            actorUid={actorUid}
            actorName={actorName}
            effectiveRole={effectiveRole}
            activePlacement={activePlacement}
            latestPlacement={latestPlacement}
            todayRecord={todayAbsensi}
            mitraDudi={mitraDudi}
            masterSiswa={masterSiswa}
            onNavigate={onNavigate}
          />
        </div>

        {/* Right: Quick Action Tiles & Placement Summary */}
        <div className="lg:col-span-5 space-y-4 min-w-0">
          <div className="pv-surface border rounded-2xl p-5">
            <h3 className="font-display text-sm font-bold pv-heading">
              Ringkasan Progres PKL
            </h3>
            <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(125px,1fr))] gap-4 tabular-nums">
              <div>
                <div className="text-xs pv-text-muted">Total Kehadiran</div>
                <div className="mt-1 font-mono text-2xl font-bold pv-heading">
                  {absensiList.length}
                </div>
              </div>
              <div>
                <div className="text-xs pv-text-muted">Jurnal Disetujui</div>
                <div className="mt-1 font-mono text-2xl font-bold pv-accent-text">
                  {jurnalList.filter((j) => j.statusReview === 'disetujui').length}
                  <span className="text-xs font-normal pv-text-muted">
                    /{jurnalList.length}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-xs pv-text-muted">Notifikasi Baru</div>
                <div className="mt-1 font-mono text-2xl font-bold text-[var(--pv-warn-accent)]">
                  {unreadNotifs}
                </div>
              </div>
              <div>
                <div className="text-xs pv-text-muted">Nilai Akhir</div>
                <div className="mt-1 font-mono text-2xl font-bold pv-heading">
                  {latestScore ? latestScore.nilaiAkhir : '-'}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('jurnal')}
              className="min-h-[56px] p-4 rounded-2xl pv-surface border hover:border-[var(--pv-accent-text)] text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl pv-accent-soft flex items-center justify-center shrink-0">
                  <BookOpenCheck className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-semibold pv-heading truncate">
                    Tulis Jurnal Harian
                  </div>
                  <div className="text-xs pv-text-muted truncate">
                    Catat aktivitas sore sebelum pulang
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 pv-text-muted shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenChat}
              className="min-h-[56px] p-4 rounded-2xl pv-surface border hover:border-[var(--pv-accent-text)] text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl pv-surface-subtle border pv-heading flex items-center justify-center shrink-0">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-semibold pv-heading truncate">
                    Chat Guru Pembimbing
                  </div>
                  <div className="text-xs pv-text-muted truncate">
                    {activePlacement ? activePlacement.guruName : 'Komunikasi langsung'}
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 pv-text-muted shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('pengajuan_dudi')}
              className="min-h-[56px] p-4 rounded-2xl pv-surface border hover:border-[var(--pv-accent-text)] text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl pv-surface-subtle border pv-heading flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5 pv-accent-text" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-semibold pv-heading truncate">
                    Ajukan Tempat PKL Mandiri
                  </div>
                  <div className="text-xs pv-text-muted truncate">
                    Usulkan lokasi DU/DI ke Koordinator PKL
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 pv-text-muted shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('sertifikat_pkl')}
              className="min-h-[56px] p-4 rounded-2xl pv-surface border hover:border-[var(--pv-accent-text)] text-left flex items-center justify-between gap-3 cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl pv-accent-soft flex items-center justify-center shrink-0">
                  <Award className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-sm font-semibold pv-heading truncate">
                    Sertifikat Kelulusan PKL
                  </div>
                  <div className="text-xs pv-text-muted truncate">
                    Cetak sertifikat resmi ber-QR Code
                  </div>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 pv-text-muted shrink-0" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// 2. PEMBIMBING INDUSTRI / DUDI: Sangat Ringkas & Hemat Waktu
export function DudiConciseDashboard({
  actorUid,
  actorName,
  effectiveRole,
  placements,
  absensiList,
  jurnalList,
  masterSiswa = [],
  onNavigate,
}: SharedDashboardProps) {
  const pendingAbsensi = absensiList.filter((a) => a.verifikasiDudi === 'menunggu');
  const pendingJurnal = jurnalList.filter((j) => j.statusReview === 'menunggu');
  const [revisiTargetId, setRevisiTargetId] = useState<string | null>(null);
  const [revisiNote, setRevisiNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const findMasterRecord = (abs: AbsensiPKL) =>
    masterSiswa.find(
      (s) =>
        (s.siswaUid && abs.siswaUid && s.siswaUid === abs.siswaUid) ||
        s.namaSiswa.trim().toLowerCase() === abs.siswaName.trim().toLowerCase()
    );

  const handleApproveJurnal = async (jurnal: JurnalHarian) => {
    setBusyId(jurnal.id);
    try {
      await reviewJurnalHarian({
        jurnal,
        actorUid,
        actorName,
        actorRole: 'dudi',
        statusReview: 'disetujui',
        catatanRevisi: '',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSendRevisi = async (jurnal: JurnalHarian) => {
    if (!revisiNote.trim()) return;
    setBusyId(jurnal.id);
    try {
      await reviewJurnalHarian({
        jurnal,
        actorUid,
        actorName,
        actorRole: 'dudi',
        statusReview: 'perlu_revisi',
        catatanRevisi: revisiNote.trim(),
      });
      setRevisiTargetId(null);
      setRevisiNote('');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs pv-cover-body font-medium">
          Pantau verifikasi kehadiran, jurnal harian, &amp; laporkan kendala darurat ke pihak sekolah.
        </p>
        <ReportKendalaWidget
          actorUid={actorUid}
          actorName={actorName}
          pelaporRole="dudi"
          placements={placements}
        />
      </div>
      {/* Ultra-concise adaptive KPI row */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(155px,1fr))] gap-3 sm:gap-4">
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Siswa Magang Aktif</div>
          <div className="mt-1 font-mono text-2xl font-bold pv-heading tabular-nums">
            {placements.length}
          </div>
        </div>
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Absensi Menunggu</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--pv-warn-accent)] tabular-nums">
            {pendingAbsensi.length}
          </div>
        </div>
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Jurnal Perlu Review</div>
          <div className="mt-1 font-mono text-2xl font-bold pv-accent-text tabular-nums">
            {pendingJurnal.length}
          </div>
        </div>
        <div className="pv-surface border rounded-2xl p-4 flex flex-col justify-between">
          <div className="text-xs pv-text-muted">Input Nilai Industri</div>
          <button
            type="button"
            onClick={() => onNavigate('penilaian')}
            className="mt-1 text-left text-sm font-semibold pv-heading hover:text-[var(--pv-accent-text)] flex items-center gap-1 cursor-pointer"
          >
            <span>Buka Penilaian</span>
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* Fast 1-Click Action Queues */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Queue 1: Attendance Verification */}
        <div className="pv-surface border rounded-2xl overflow-hidden min-w-0">
          <div className="px-4 sm:px-5 py-4 border-b pv-divider flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold pv-heading">
                Verifikasi Kehadiran Cepat
              </h2>
              <p className="text-xs pv-text-muted">Konfirmasi absensi siswa dalam 1 klik</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('absensi')}
              className="text-xs font-semibold pv-accent-text hover:underline whitespace-nowrap cursor-pointer"
            >
              Semua Absensi
            </button>
          </div>
          <div className="pv-divide">
            {pendingAbsensi.length === 0 ? (
              <div className="p-6 text-center text-xs pv-text-muted">
                Semua kehadiran siswa telah diverifikasi.
              </div>
            ) : (
              pendingAbsensi.slice(0, 5).map((abs) => (
                <div
                  key={abs.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold pv-heading break-words">
                      {abs.siswaName}
                    </div>
                    <div className="mt-0.5 text-xs pv-text-muted font-mono tabular-nums break-words">
                      {abs.tanggal} · Masuk {abs.jamMasuk || '-'} · {abs.statusKehadiran}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void verifyAbsensi(abs.id, 'terverifikasi', {
                          previousVerifikasi: abs.verifikasiDudi,
                          statusKehadiran: abs.statusKehadiran,
                          tanggal: abs.tanggal,
                          masterSiswaRecord: findMasterRecord(abs),
                          actorUid,
                          actorRole: effectiveRole,
                        })
                      }
                      className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-accent text-xs font-semibold cursor-pointer"
                    >
                      Verifikasi
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void verifyAbsensi(abs.id, 'ditolak', {
                          previousVerifikasi: abs.verifikasiDudi,
                          statusKehadiran: abs.statusKehadiran,
                          tanggal: abs.tanggal,
                          masterSiswaRecord: findMasterRecord(abs),
                          actorUid,
                          actorRole: effectiveRole,
                        })
                      }
                      className="min-h-[40px] px-3 py-2 rounded-xl pv-btn-ghost text-xs font-medium cursor-pointer"
                    >
                      Tolak
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Queue 2: Journal Fast Approval / Revision */}
        <div className="pv-surface border rounded-2xl overflow-hidden min-w-0">
          <div className="px-4 sm:px-5 py-4 border-b pv-divider flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold pv-heading">
                Review Jurnal Harian Ringkas
              </h2>
              <p className="text-xs pv-text-muted">
                Setujui langsung atau kirim catatan revisi otomatis
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('jurnal')}
              className="text-xs font-semibold pv-accent-text hover:underline whitespace-nowrap cursor-pointer"
            >
              Semua Jurnal
            </button>
          </div>
          <div className="pv-divide">
            {pendingJurnal.length === 0 ? (
              <div className="p-6 text-center text-xs pv-text-muted">
                Tidak ada jurnal harian yang menunggu persetujuan.
              </div>
            ) : (
              pendingJurnal.slice(0, 5).map((j) => (
                <div key={j.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold pv-heading break-words">
                        {j.judulKegiatan}
                      </div>
                      <div className="mt-0.5 text-xs pv-text-muted break-words">
                        {j.siswaName} · <span className="font-mono">{j.tanggal}</span>
                        {j.jurusan ? ` · ${j.jurusan}` : ''}
                      </div>
                      {(j.capaianKompetensi?.length || j.kompetensi || j.kompetensiManual) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1">
                          {(j.capaianKompetensi && j.capaianKompetensi.length > 0
                            ? j.capaianKompetensi
                            : j.kompetensi
                                .split(',')
                                .map((s) => s.trim())
                                .filter((s) => Boolean(s) && s !== (j.kompetensiManual || '').trim())
                          ).map((cp) => (
                            <span
                              key={cp}
                              className="rounded-md px-2 py-0.5 text-[11px] font-medium pv-surface-subtle border pv-text break-words"
                            >
                              {cp}
                            </span>
                          ))}
                          {j.kompetensiManual && (
                            <span className="rounded-md px-2 py-0.5 text-[11px] font-medium pv-accent-soft border border-[var(--pv-accent-text)]/30 break-words">
                              Manual: {j.kompetensiManual}
                            </span>
                          )}
                        </div>
                      )}
                      <p className="mt-1.5 text-xs pv-text-secondary line-clamp-2 break-words">
                        {j.uraianKegiatan}
                      </p>
                    </div>
                  </div>

                  {revisiTargetId === j.id ? (
                    <div className="space-y-2 pt-1">
                      <input
                        type="text"
                        value={revisiNote}
                        onChange={(e) => setRevisiNote(e.target.value)}
                        placeholder="Catatan singkat bagian yang perlu direvisi..."
                        className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl border pv-input"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!revisiNote.trim() || busyId === j.id}
                          onClick={() => handleSendRevisi(j)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Kirim Revisi &amp; Notifikasi
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRevisiTargetId(null);
                            setRevisiNote('');
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={busyId === j.id}
                        onClick={() => handleApproveJurnal(j)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer"
                      >
                        Setujui
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRevisiTargetId(j.id);
                          setRevisiNote('');
                        }}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl border pv-warn-box text-xs font-semibold cursor-pointer"
                      >
                        Minta Revisi
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// 3. GURU PEMBIMBING: Interaktif (Siswa <-> DUDI <-> Admin)
export function GuruInteractiveDashboard(props: SharedDashboardProps) {
  const {
    placements,
    absensiList,
    jurnalList,
    kunjunganList,
    chatMessages,
    actorUid,
    actorName,
    effectiveRole,
    selectedPlacementId,
    onSelectPlacement,
    onNavigate,
  } = props;

  const needAttentionJurnals = jurnalList.filter(
    (j) => j.statusReview === 'menunggu' || j.statusReview === 'perlu_revisi'
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs pv-cover-body font-medium">
          Kelola siswa bimbingan, review jurnal, supervisi lapangan, atau laporkan kendala ke Pokja PKL.
        </p>
        <ReportKendalaWidget
          actorUid={actorUid}
          actorName={actorName}
          pelaporRole="guru"
          placements={placements}
        />
      </div>
      {/* Adaptive KPI strip */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(165px,1fr))] gap-3 sm:gap-4">
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Siswa Bimbingan Aktif</div>
          <div className="mt-1 font-mono text-2xl font-bold pv-heading tabular-nums">
            {placements.length}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted">
            Terikat dengan mitra DUDI
          </div>
        </div>
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Jurnal Menunggu / Revisi</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[var(--pv-warn-accent)] tabular-nums">
            {needAttentionJurnals.length}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('jurnal')}
            className="mt-1 text-[11px] font-semibold pv-accent-text hover:underline cursor-pointer"
          >
            Tinjau Jurnal
          </button>
        </div>
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Absensi Terverifikasi DUDI</div>
          <div className="mt-1 font-mono text-2xl font-bold pv-accent-text tabular-nums">
            {absensiList.filter((a) => a.verifikasiDudi === 'terverifikasi').length}
            <span className="text-xs font-normal pv-text-muted">
              /{absensiList.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('absensi')}
            className="mt-1 text-[11px] font-semibold pv-accent-text hover:underline cursor-pointer"
          >
            Pantau Absensi
          </button>
        </div>
        <div className="pv-surface border rounded-2xl p-4">
          <div className="text-xs pv-text-muted">Kunjungan Lapangan</div>
          <div className="mt-1 font-mono text-2xl font-bold pv-heading tabular-nums">
            {kunjunganList.length}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('kunjungan')}
            className="mt-1 text-[11px] font-semibold pv-accent-text hover:underline cursor-pointer"
          >
            Catat Kunjungan
          </button>
        </div>
      </div>

      {/* Interactive Split: Left Supervision Matrix, Right Direct Student Chat */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 space-y-6 min-w-0">
          <div className="pv-surface border rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-4 border-b pv-divider flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold pv-heading">
                  Sinergi Bimbingan Siswa &amp; DUDI
                </h2>
                <p className="text-xs pv-text-muted">
                  Klik baris siswa untuk membuka kanal chat &amp; monitoring
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('siswa_bimbingan')}
                className="text-xs font-semibold pv-accent-text hover:underline whitespace-nowrap cursor-pointer"
              >
                Lihat Semua
              </button>
            </div>

            {/* Compact Mobile List */}
            <div className="md:hidden pv-divide">
              {placements.length === 0 ? (
                <div className="p-6 text-center text-xs pv-text-muted">
                  Belum ada siswa bimbingan yang ditetapkan Admin Sekolah.
                </div>
              ) : (
                placements.map((p) => {
                  const jCount = jurnalList.filter((j) => j.penempatanId === p.id).length;
                  const rCount = jurnalList.filter(
                    (j) => j.penempatanId === p.id && j.statusReview === 'perlu_revisi'
                  ).length;
                  const isSelected = p.id === selectedPlacementId;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onSelectPlacement(p.id)}
                      className={`w-full text-left p-4 space-y-1.5 transition-colors cursor-pointer ${
                        isSelected ? 'pv-accent-soft' : 'hover:bg-[var(--pv-surface-subtle)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-sm pv-heading break-words">
                          {p.siswaName}
                        </div>
                        {rCount > 0 ? (
                          <span className="text-xs text-[var(--pv-warn-accent)] font-semibold shrink-0">
                            {rCount} Perlu Revisi
                          </span>
                        ) : (
                          <span className="text-xs pv-accent-text font-semibold shrink-0">
                            Aktif
                          </span>
                        )}
                      </div>
                      <div className="text-xs pv-text-muted">
                        {p.siswaKelas} · {p.siswaJurusan}
                      </div>
                      <div className="text-xs pv-text-secondary break-words">
                        {p.perusahaanName} · DUDI: {p.dudiName} ({p.kota})
                      </div>
                      <div className="text-[11px] font-mono pv-text-muted tabular-nums">
                        {jCount} jurnal tercatat
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* Tablet & Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Siswa</th>
                    <th className="py-2.5 px-4 font-semibold">Mitra Industri / DUDI</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Jurnal</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="pv-divide">
                  {placements.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-6 text-center pv-text-muted">
                        Belum ada siswa bimbingan yang ditetapkan Admin Sekolah.
                      </td>
                    </tr>
                  ) : (
                    placements.map((p) => {
                      const jCount = jurnalList.filter((j) => j.penempatanId === p.id).length;
                      const rCount = jurnalList.filter(
                        (j) => j.penempatanId === p.id && j.statusReview === 'perlu_revisi'
                      ).length;
                      const isSelected = p.id === selectedPlacementId;
                      return (
                        <tr
                          key={p.id}
                          onClick={() => onSelectPlacement(p.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'pv-accent-soft' : 'hover:bg-[var(--pv-surface-subtle)]'
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="font-semibold pv-heading">{p.siswaName}</div>
                            <div className="text-[11px] pv-text-muted">
                              {p.siswaKelas} · {p.siswaJurusan}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium pv-text">{p.perusahaanName}</div>
                            <div className="text-[11px] pv-text-muted">
                              DUDI: {p.dudiName} ({p.kota})
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums pv-text">
                            {jCount}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {rCount > 0 ? (
                              <span className="text-[var(--pv-warn-accent)] font-semibold">
                                {rCount} Perlu Revisi
                              </span>
                            ) : (
                              <span className="pv-accent-text font-semibold">Aktif</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="pv-surface border rounded-2xl p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h3 className="font-display text-sm font-bold pv-heading">
                Antrean Review &amp; Revisi Jurnal Terbaru
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('jurnal')}
                className="text-xs font-semibold pv-accent-text hover:underline cursor-pointer"
              >
                Kelola Review
              </button>
            </div>
            <div className="space-y-3">
              {needAttentionJurnals.slice(0, 3).map((j) => (
                <div
                  key={j.id}
                  className="p-3.5 rounded-xl pv-surface-subtle border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold pv-heading break-words">
                      {j.judulKegiatan}
                    </div>
                    <div className="text-xs pv-text-muted mt-0.5 break-words">
                      {j.siswaName} · <span className="font-mono">{j.tanggal}</span>
                      {j.jurusan ? ` · ${j.jurusan}` : ''} ·{' '}
                      <span
                        className={
                          j.statusReview === 'perlu_revisi'
                            ? 'text-[var(--pv-warn-accent)] font-semibold'
                            : 'text-[var(--pv-info-text)] font-semibold'
                        }
                      >
                        {j.statusReview === 'perlu_revisi' ? 'Perlu Revisi' : 'Menunggu'}
                      </span>
                    </div>
                    {(j.capaianKompetensi?.length || j.kompetensi || j.kompetensiManual) && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1">
                        {(j.capaianKompetensi && j.capaianKompetensi.length > 0
                          ? j.capaianKompetensi
                          : j.kompetensi
                              .split(',')
                              .map((s) => s.trim())
                              .filter((s) => Boolean(s) && s !== (j.kompetensiManual || '').trim())
                        ).map((cp) => (
                          <span
                            key={cp}
                            className="rounded-md px-2 py-0.5 text-[11px] font-medium pv-surface-subtle border pv-text break-words"
                          >
                            {cp}
                          </span>
                        ))}
                        {j.kompetensiManual && (
                          <span className="rounded-md px-2 py-0.5 text-[11px] font-medium pv-accent-soft border border-[var(--pv-accent-text)]/30 break-words">
                            Manual: {j.kompetensiManual}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('jurnal')}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold whitespace-nowrap self-start sm:self-auto shrink-0 cursor-pointer"
                  >
                    Tinjau
                  </button>
                </div>
              ))}
              {needAttentionJurnals.length === 0 && (
                <p className="text-xs pv-text-muted">
                  Seluruh jurnal siswa bimbingan telah ditinjau.
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="xl:col-span-5">
          <InternalChatPanel
            open
            inline
            actorUid={actorUid}
            actorName={actorName}
            effectiveRole={effectiveRole}
            placements={placements}
            messages={chatMessages}
            selectedPlacementId={selectedPlacementId}
            onSelectPlacement={onSelectPlacement}
          />
        </div>
      </div>
    </div>
  );
}

// 4. ADMIN SEKOLAH: Pusat Kendali (Command Center) & Manajemen Data Induk (Pokja PKL)
interface AdminDashboardExtraProps extends SharedDashboardProps {
  users: UserAuth[];
  siswaProfiles: SiswaProfile[];
  guruProfiles: GuruProfile[];
  dudiProfiles: DudiProfile[];
  adminProfiles: AdminProfile[];
  auditLogs: SecurityAuditLog[];
  masterSiswa: MasterSiswaPKL[];
  mitraDudi: MitraDudi[];
  pklSettings: PklSettings;
  pengajuanList?: PengajuanDudi[];
  laporanKendalaList?: LaporanKendala[];
  sertifikatList?: SertifikatPkl[];
  onSeedData: () => Promise<void>;
  seeding: boolean;
}

export function AdminControlDashboard({
  actorUid,
  actorName,
  placements,
  absensiList,
  jurnalList,
  kunjunganList,
  users,
  siswaProfiles,
  guruProfiles,
  dudiProfiles,
  adminProfiles,
  auditLogs,
  masterSiswa,
  mitraDudi,
  pklSettings,
  pengajuanList = [],
  laporanKendalaList = [],
  sertifikatList = [],
  onNavigate,
  onSeedData,
  seeding,
}: AdminDashboardExtraProps) {
  const [updatingKendalaId, setUpdatingKendalaId] = useState<string | null>(null);
  const revisiCount = jurnalList.filter((j) => j.statusReview === 'perlu_revisi').length;
  const computedMaster = enrichMasterSiswa(masterSiswa, pklSettings);
  const masterSelesai = computedMaster.filter(
    (s) => s.statusPkl === 'Selesai'
  ).length;

  // Global PKL Command Center Metrics
  const placementSiswaKeys = useMemo(() => {
    const keys = new Set<string>();
    placements.forEach((p) => {
      if (p.siswaUid) keys.add(p.siswaUid);
      if (p.siswaName) keys.add(p.siswaName.trim().toLowerCase());
    });
    return keys;
  }, [placements]);

  const totalPesertaPkl = Math.max(computedMaster.length, siswaProfiles.length);
  const sudahPloting = useMemo(() => {
    if (computedMaster.length > 0) {
      return computedMaster.filter(
        (s) =>
          Boolean(s.namaPerusahaan.trim()) ||
          (s.siswaUid && placementSiswaKeys.has(s.siswaUid)) ||
          placementSiswaKeys.has(s.namaSiswa.trim().toLowerCase())
      ).length;
    }
    return new Set(placements.map((p) => p.siswaUid || p.siswaName)).size;
  }, [computedMaster, placements, placementSiswaKeys]);

  const belumPloting = Math.max(0, totalPesertaPkl - sudahPloting);

  const attendancePct = useMemo(() => {
    if (absensiList.length > 0) {
      const hadirCount = absensiList.filter(
        (a) =>
          a.statusKehadiran === 'hadir' ||
          a.statusKehadiran === 'terlambat' ||
          a.statusKehadiran === 'tugas_luar'
      ).length;
      return Number(((hadirCount / absensiList.length) * 100).toFixed(1));
    }
    if (computedMaster.length > 0) {
      const totalRate = computedMaster.reduce(
        (acc, s) => acc + s.persentaseKehadiran,
        0
      );
      return Number((totalRate / computedMaster.length).toFixed(1));
    }
    return 0;
  }, [absensiList, computedMaster]);

  const journalCoveragePct = useMemo(() => {
    const denom = Math.max(1, placements.length || totalPesertaPkl);
    const activeJournalStudents = new Set(
      jurnalList.map((j) => j.siswaUid || j.penempatanId)
    ).size;
    return Math.min(100, Number(((activeJournalStudents / denom) * 100).toFixed(1)));
  }, [jurnalList, placements.length, totalPesertaPkl]);

  const pendingPengajuan = pengajuanList.filter((p) => p.status === 'menunggu');
  const openKendala = laporanKendalaList.filter((k) => k.status !== 'selesai');
  const activeGelombang =
    pklSettings.gelombangList?.find((g) => g.aktif) || pklSettings.gelombangList?.[0];

  const rekapProgram = computeRekapPerProgram(
    computedMaster,
    pklSettings.programKeahlianList
  );

  const handleKendalaAction = async (
    item: LaporanKendala,
    nextStatus: 'ditangani' | 'selesai'
  ) => {
    setUpdatingKendalaId(item.id);
    try {
      await updateLaporanKendalaStatus({
        laporanId: item.id,
        status: nextStatus,
        tindakLanjutAdmin:
          nextStatus === 'ditangani'
            ? 'Sedang ditindaklanjuti oleh Pokja PKL.'
            : 'Kendala telah diselesaikan.',
        adminUid: actorUid,
        adminName: actorName,
      });
    } finally {
      setUpdatingKendalaId(null);
    }
  };

  return (
    <div className="space-y-6">
      {(placements.length === 0 || masterSiswa.length === 0) && (
        <div className="rounded-2xl border pv-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Sparkles className="w-5 h-5 pv-accent-text shrink-0 mt-0.5" />
            <div>
              <h2 className="font-display text-sm font-bold pv-heading">
                Database PKL Siap Diinisialisasi
              </h2>
              <p className="mt-0.5 text-xs pv-text-secondary">
                Muat data contoh terstruktur (10 siswa PKL lintas 10 Program Keahlian, 10 Mitra DU/DI, Penempatan PKL, Absensi, Jurnal, Kunjungan, Nilai, dan Chat).
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={seeding}
            onClick={onSeedData}
            className="min-h-[44px] px-4 py-2.5 rounded-xl pv-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {seeding ? 'Menginisialisasi...' : 'Inisialisasi Data Awal PKL'}
          </button>
        </div>
      )}

      {/* Periode & Quick Command Actions Strip */}
      <div className="pv-surface border rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider pv-accent-text">
            Pusat Kendali Pokja PKL · Tahun Ajaran {pklSettings.tahunAjaran || '2026/2027'}
          </div>
          <div className="font-display text-sm sm:text-base font-bold pv-heading mt-0.5">
            {activeGelombang
              ? `${activeGelombang.nama} (${activeGelombang.tanggalMulai} s.d. ${activeGelombang.tanggalSelesai})`
              : 'Periode PKL Aktif'}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('pengajuan_dudi')}
            className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Building2 className="w-3.5 h-3.5 pv-accent-text" />
            <span>Persetujuan DUDI ({pendingPengajuan.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('cetak_surat')}
            className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 pv-accent-text" />
            <span>Cetak Surat</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sertifikat_pkl')}
            className="min-h-[38px] px-3 py-1.5 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Award className="w-3.5 h-3.5 text-[var(--pv-accent-icon-on-primary)]" />
            <span>Sertifikat ({sertifikatList.length})</span>
          </button>
        </div>
      </div>

      {/* Global Executive PKL Statistics */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(185px,1fr))] gap-3 sm:gap-4">
        <div className="pv-surface border rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs pv-text-muted">
            <span className="truncate">Total Siswa Peserta PKL</span>
            <Users className="w-4 h-4 pv-heading shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold pv-heading tabular-nums">
            {totalPesertaPkl.toLocaleString('id-ID')}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted tabular-nums">
            {masterSelesai} selesai · Kapasitas {pklSettings.kapasitasSiswa.toLocaleString('id-ID')}
          </div>
        </div>

        <div className="pv-surface border rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs pv-text-muted">
            <span className="truncate">Status Ploting Tempat</span>
            <MapPin className="w-4 h-4 pv-accent-text shrink-0" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-2xl font-bold pv-accent-text">{sudahPloting}</span>
            <span className="text-xs pv-text-muted">sudah ·</span>
            <span className="text-lg font-bold text-[var(--pv-warn-accent)]">{belumPloting}</span>
            <span className="text-xs pv-text-muted">belum</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('siswa_bimbingan')}
            className="mt-1 text-[11px] font-semibold pv-accent-text hover:underline cursor-pointer"
          >
            Kelola Ploting PKL
          </button>
        </div>

        <div className="pv-surface border rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs pv-text-muted">
            <span className="truncate">Mitra DU/DI Aktif</span>
            <Building2 className="w-4 h-4 text-[var(--pv-info-text)] shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-[var(--pv-info-text)] tabular-nums">
            {mitraDudi.length.toLocaleString('id-ID')}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted tabular-nums">
            Dari kuota {pklSettings.kapasitasDudi} mitra · {placements.length} penempatan
          </div>
        </div>

        <div className="pv-surface border rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs pv-text-muted">
            <span className="truncate">Kehadiran &amp; Jurnal Angkatan</span>
            <CalendarCheck2 className="w-4 h-4 pv-accent-text shrink-0" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-2xl font-bold pv-heading">{attendancePct}%</span>
            <span className="text-[11px] pv-text-muted">hadir</span>
            <span className="text-base font-bold pv-accent-text">· {journalCoveragePct}%</span>
            <span className="text-[11px] pv-text-muted">jurnal</span>
          </div>
          <div className="mt-1 text-[11px] pv-text-muted tabular-nums">
            {absensiList.length} presensi · {jurnalList.length} jurnal tercatat
          </div>
        </div>
      </div>

      {/* Notifikasi Penting: Pengajuan DUDI Mandiri & Laporan Kendala Darurat */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="pv-surface border rounded-2xl overflow-hidden min-w-0">
          <div className="px-4 sm:px-5 py-4 border-b pv-divider flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold pv-heading">
                Antrean Pengajuan DUDI Mandiri
              </h2>
              <p className="text-xs pv-text-muted">
                Pengajuan lokasi PKL dari siswa yang menunggu persetujuan Pokja PKL
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('pengajuan_dudi')}
              className="text-xs font-semibold pv-accent-text hover:underline whitespace-nowrap cursor-pointer"
            >
              Proses ({pendingPengajuan.length})
            </button>
          </div>
          <div className="pv-divide max-h-64 overflow-y-auto">
            {pendingPengajuan.length === 0 ? (
              <div className="p-6 text-center text-xs pv-text-muted">
                Tidak ada pengajuan tempat PKL mandiri yang menunggu persetujuan.
              </div>
            ) : (
              pendingPengajuan.slice(0, 5).map((pg) => (
                <div
                  key={pg.id}
                  className="p-4 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-semibold pv-heading">{pg.namaPerusahaan}</div>
                    <div className="text-[11px] pv-text-secondary">
                      {pg.siswaName} ({pg.siswaKelas} · {pg.siswaJurusan})
                    </div>
                    <div className="text-[11px] pv-text-muted">
                      {pg.alamatDudi} ({pg.kota})
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('pengajuan_dudi')}
                    className="min-h-[34px] px-3 py-1 rounded-lg pv-btn-primary text-[11px] font-semibold shrink-0 cursor-pointer"
                  >
                    Tinjau
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="pv-surface border rounded-2xl overflow-hidden min-w-0">
          <div className="px-4 sm:px-5 py-4 border-b pv-divider flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold pv-heading">
                Laporan Kendala &amp; Darurat PKL
              </h2>
              <p className="text-xs pv-text-muted">
                Laporan langsung dari Guru Pembimbing &amp; Pembimbing Industri
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-[var(--pv-warn-accent)] tabular-nums">
              {openKendala.length} Aktif
            </span>
          </div>
          <div className="pv-divide max-h-64 overflow-y-auto">
            {openKendala.length === 0 ? (
              <div className="p-6 text-center text-xs pv-text-muted">
                Seluruh laporan kendala lapangan telah ditangani.
              </div>
            ) : (
              openKendala.slice(0, 5).map((kdl) => (
                <div key={kdl.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            kdl.tingkat === 'darurat' ? 'pv-danger-box' : 'pv-warn-box'
                          }`}
                        >
                          {kdl.tingkat}
                        </span>
                        <span className="font-semibold pv-heading break-words">
                          {kdl.judul}
                        </span>
                      </div>
                      <div className="text-[11px] pv-text-muted mt-0.5">
                        Pelapor: {kdl.pelaporName} ({kdl.pelaporRole.toUpperCase()})
                        {kdl.siswaName ? ` · Siswa: ${kdl.siswaName}` : ''}
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold uppercase pv-accent-text shrink-0">
                      {kdl.status}
                    </span>
                  </div>
                  <p className="pv-text-secondary leading-relaxed">{kdl.deskripsi}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {kdl.status === 'terbuka' && (
                      <button
                        type="button"
                        disabled={updatingKendalaId === kdl.id}
                        onClick={() => void handleKendalaAction(kdl, 'ditangani')}
                        className="min-h-[32px] px-3 py-1 rounded-lg pv-btn-ghost text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                      >
                        Tandai Ditangani
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={updatingKendalaId === kdl.id}
                      onClick={() => void handleKendalaAction(kdl, 'selesai')}
                      className="min-h-[32px] px-3 py-1 rounded-lg pv-btn-accent text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Selesaikan</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Real-Time Rekapitulasi per Program Keahlian Table */}
      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b pv-divider flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold pv-heading">
              Rekapitulasi per Program Keahlian
            </h2>
            <p className="text-xs pv-text-muted">
              Sinkronisasi langsung dari Database PKL ({computedMaster.length}/1.000 siswa) ·{' '}
              <span className="font-mono">{users.length}</span> akun terdaftar ·{' '}
              <span className="text-[var(--pv-warn-accent)] font-medium">
                {revisiCount} jurnal revisi
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('master_pkl')}
            className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5 text-[var(--pv-accent-icon-on-primary)]" />
            <span>Buka Pusat Data &amp; Excel</span>
          </button>
        </div>

        <div className="md:hidden pv-divide">
          {rekapProgram.map((row) => (
            <div key={row.programKeahlian} className="p-4 space-y-1.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <span className="font-semibold pv-heading">{row.programKeahlian}</span>
                <span className="font-mono font-bold pv-accent-text tabular-nums shrink-0">
                  {row.totalSiswa} Siswa
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono tabular-nums pv-text-secondary">
                <div>Persiapan: {row.persiapan}</div>
                <div>Berjalan: {row.sedangBerjalan}</div>
                <div>Selesai: {row.selesai}</div>
                <div>ACC: {row.laporanAcc}</div>
                <div>Sidang: {row.sudahSidang}</div>
                <div>Lulus: {row.lulusKkm}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
              <tr>
                <th className="py-2.5 px-4 font-semibold">Program Keahlian</th>
                <th className="py-2.5 px-3 font-semibold text-right">Total Siswa</th>
                <th className="py-2.5 px-3 font-semibold text-right">Persiapan</th>
                <th className="py-2.5 px-3 font-semibold text-right">Sedang Berjalan</th>
                <th className="py-2.5 px-3 font-semibold text-right">Selesai</th>
                <th className="py-2.5 px-3 font-semibold text-right">Laporan ACC</th>
                <th className="py-2.5 px-3 font-semibold text-right">Sudah Sidang</th>
                <th className="py-2.5 px-4 font-semibold text-right">Lulus KKM</th>
              </tr>
            </thead>
            <tbody className="pv-divide">
              {rekapProgram.map((row) => (
                <tr
                  key={row.programKeahlian}
                  className="hover:bg-[var(--pv-surface-subtle)] transition-colors"
                >
                  <td className="py-2.5 px-4 font-semibold pv-heading">
                    {row.programKeahlian}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold pv-heading tabular-nums">
                    {row.totalSiswa}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums pv-text-secondary">
                    {row.persiapan}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums pv-accent-text font-semibold">
                    {row.sedangBerjalan}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--pv-info-text)] font-semibold">
                    {row.selesai}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.laporanAcc}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    {row.sudahSidang}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold pv-heading">
                    {row.lulusKkm}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adaptive Relational Architecture Overview Strip */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(175px,1fr))] gap-3 sm:gap-4">
        <div className="pv-surface border rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs pv-text-muted">
            <span className="truncate">Tabel Utama Auth (Users)</span>
            <Users className="w-4 h-4 pv-heading shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold pv-heading tabular-nums">
            {users.length}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted">
            {users.filter((u) => u.isActive).length} akun aktif terverifikasi
          </div>
        </div>

        <div className="pv-surface border rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs pv-text-muted">
            <span className="truncate">Profil Terpisah (4 Role)</span>
            <Database className="w-4 h-4 pv-accent-text shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold pv-accent-text tabular-nums">
            {siswaProfiles.length + guruProfiles.length + dudiProfiles.length + adminProfiles.length}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted tabular-nums">
            {siswaProfiles.length} Siswa · {guruProfiles.length} Guru · {dudiProfiles.length} DUDI · {adminProfiles.length} Admin
          </div>
        </div>

        <div className="pv-surface border rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs pv-text-muted">
            <span className="truncate">Penempatan PKL (Pengikat)</span>
            <Building2 className="w-4 h-4 pv-heading shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold pv-heading tabular-nums">
            {placements.length}
          </div>
          <div className="mt-1 text-[11px] pv-text-muted tabular-nums">
            {absensiList.length} absensi · {kunjunganList.length} kunjungan
          </div>
        </div>

        <div className="pv-surface border rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2 text-xs pv-text-muted">
            <span className="truncate">Log Audit Keamanan</span>
            <ShieldCheck className="w-4 h-4 pv-accent-text shrink-0" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-bold pv-heading tabular-nums">
            {auditLogs.length}
          </div>
          <div className="mt-1 text-[11px] text-[var(--pv-warn-accent)] font-medium tabular-nums">
            {revisiCount} jurnal dalam status revisi
          </div>
        </div>
      </div>

      {/* Interaction & Layered Security Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 pv-surface border rounded-2xl p-4 sm:p-6 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b pv-divider">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold pv-heading">
                Skema Relasional &amp; Interaksi 4 Peran
              </h2>
              <p className="text-xs pv-text-muted">
                Satu tabel autentikasi utama dipecah ke profil peran lalu diikat pada Penempatan PKL
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('siswa_bimbingan')}
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Kelola Database
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl pv-surface-subtle border">
              <div className="flex items-center gap-2 text-xs font-bold pv-heading">
                <Users className="w-4 h-4 pv-accent-text shrink-0" />
                <span>Siswa PKL</span>
              </div>
              <p className="mt-1.5 text-xs pv-text-secondary leading-relaxed">
                Terdaftar pada <span className="font-mono">siswa_profiles</span>. Mengisi absensi pagi/sore &amp; jurnal harian.
              </p>
            </div>
            <div className="p-4 rounded-xl pv-surface-subtle border">
              <div className="flex items-center gap-2 text-xs font-bold pv-heading">
                <UserCheck className="w-4 h-4 pv-accent-text shrink-0" />
                <span>Guru Pembimbing</span>
              </div>
              <p className="mt-1.5 text-xs pv-text-secondary leading-relaxed">
                Terdaftar pada <span className="font-mono">guru_profiles</span>. Memantau jurnal, kunjungan, nilai, &amp; chat.
              </p>
            </div>
            <div className="p-4 rounded-xl pv-surface-subtle border">
              <div className="flex items-center gap-2 text-xs font-bold pv-heading">
                <Building2 className="w-4 h-4 pv-accent-text shrink-0" />
                <span>Industri / DUDI</span>
              </div>
              <p className="mt-1.5 text-xs pv-text-secondary leading-relaxed">
                Terdaftar pada <span className="font-mono">dudi_profiles</span>. Verifikasi kehadiran &amp; evaluasi ringkas.
              </p>
            </div>
            <div className="p-4 rounded-xl pv-surface-subtle border">
              <div className="flex items-center gap-2 text-xs font-bold pv-heading">
                <ShieldCheck className="w-4 h-4 pv-accent-text shrink-0" />
                <span>Admin Sekolah</span>
              </div>
              <p className="mt-1.5 text-xs pv-text-secondary leading-relaxed">
                Terdaftar pada <span className="font-mono">admin_profiles</span>. Mengelola penempatan PKL, profil 4 peran, &amp; audit keamanan.
              </p>
            </div>
          </div>

          <div className="mt-4 p-4 rounded-xl border pv-divider pv-surface-subtle flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs pv-text-secondary min-w-0 flex-1">
              <MapPin className="w-4 h-4 pv-accent-text shrink-0 mt-0.5" />
              <span className="break-words">
                Semua relasi terikat pada <span className="font-mono font-semibold pv-heading">penempatan_pkl</span> dengan isolasi PII &amp; validasi timestamp server.
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('rekap')}
              className="text-xs font-semibold pv-accent-text hover:underline flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <span>Buka Rekap Laporan</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </button>
          </div>
        </div>

        {/* Layered Security Audit Trail */}
        <div className="lg:col-span-5 pv-surface border rounded-2xl overflow-hidden min-w-0">
          <div className="px-4 sm:px-5 py-4 border-b pv-divider flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold pv-heading truncate">
                Audit Keamanan Berlapis
              </h2>
              <p className="text-xs pv-text-muted">Rekaman aktivitas tak dapat diubah (append-only)</p>
            </div>
            <CalendarCheck2 className="w-4 h-4 pv-accent-text shrink-0" />
          </div>
          <div className="pv-divide max-h-[min(340px,45dvh)] overflow-y-auto">
            {auditLogs.length === 0 ? (
              <div className="p-6 text-center text-xs pv-text-muted">
                Belum ada catatan log audit.
              </div>
            ) : (
              auditLogs.slice(0, 8).map((log) => (
                <div key={log.id} className="p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold pv-heading">
                      {log.action}
                    </span>
                    <span className="text-[11px] pv-text-muted uppercase">
                      {log.actorRole}
                    </span>
                  </div>
                  <p className="mt-1 pv-text-secondary leading-relaxed">{log.summary}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
