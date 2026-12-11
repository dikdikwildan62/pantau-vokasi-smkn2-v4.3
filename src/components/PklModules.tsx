import { useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  Eye,
  FileSpreadsheet,
  FileWarning,
  GraduationCap,
  Lock,
  MapPin,
  MessageSquare,
  Navigation,
  PenLine,
  Plus,
  Printer,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  compressImageAssetToDataUrl,
  exportRekapNilaiRaporExcel,
} from '../lib/dokumenPkl';
import {
  getKompetensiListForJurusan,
  JURUSAN_KOMPETENSI_PKL,
  matchJurusanKompetensi,
} from '../lib/kompetensiPkl';
import {
  DEFAULT_ASPEK_NILAI,
  DEFAULT_PKL_SETTINGS,
  enrichMasterSiswa,
} from '../lib/pklMaster';
import {
  adminCreateManagedEntity,
  adminCreatePlacement,
  adminDeletePlacement,
  adminToggleUserActive,
  adminUpdatePlacementStatus,
  computePredikat,
  createJurnalHarian,
  createKunjunganLapangan,
  getUserRoleLabel,
  logExportAudit,
  resubmitRevisedJurnal,
  reviewJurnalHarian,
  todayLocalISO,
  updateKunjunganLapangan,
  upsertMasterRoleEntry,
  upsertPenilaianPKL,
  verifyAbsensi,
} from '../lib/pklService';
import {
  buildSafeGoogleMapsUrl,
  formatHariTanggalID,
  getStatusKehadiranLabel,
  getWorkweekDates,
  isSafeImageDataUrl,
  isWeekdayISO,
} from '../lib/presensiUtils';
import { sanitizeSpreadsheetExportCell } from '../lib/security';
import type {
  AbsensiPKL,
  AdminProfile,
  DudiProfile,
  GuruProfile,
  JurnalHarian,
  KunjunganLapangan,
  MasterRoleRegistry,
  MasterSiswaPKL,
  MitraDudi,
  PenempatanPKL,
  PenilaianPKL,
  PklSettings,
  SecurityAuditLog,
  SiswaProfile,
  UserAuth,
  UserRole,
} from '../types/pkl';
import { PresensiCameraPanel } from './PresensiCameraPanel';

// 1. DAFTAR SISWA BIMBINGAN (+ Admin Relational DB & Layered Security Console)
interface SiswaBimbinganViewProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  actualRole: UserRole;
  placements: PenempatanPKL[];
  users: UserAuth[];
  siswaProfiles: SiswaProfile[];
  guruProfiles: GuruProfile[];
  dudiProfiles: DudiProfile[];
  adminProfiles: AdminProfile[];
  mitraDudi?: MitraDudi[];
  pklSettings?: PklSettings;
  masterRoleRegistry?: MasterRoleRegistry[];
  auditLogs: SecurityAuditLog[];
  onOpenChatForPlacement: (placementId: string) => void;
}

export function SiswaBimbinganView({
  actorUid,
  actorName,
  effectiveRole,
  actualRole,
  placements,
  users,
  siswaProfiles,
  guruProfiles,
  dudiProfiles,
  adminProfiles,
  mitraDudi = [],
  pklSettings = DEFAULT_PKL_SETTINGS,
  masterRoleRegistry = [],
  auditLogs,
  onOpenChatForPlacement,
}: SiswaBimbinganViewProps) {
  const isAdminMode = effectiveRole === 'admin' && actualRole === 'admin';
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'semua' | 'aktif' | 'selesai' | 'ditangguhkan'>('semua');
  const [adminTab, setAdminTab] = useState<'penempatan' | 'profil' | 'keamanan'>('penempatan');
  const [auditFilter, setAuditFilter] = useState<
    'semua' | 'penilaian' | 'ekspor_backup' | 'hapus' | 'pengaturan'
  >('semua');

  const activeGelombang =
    pklSettings.gelombangList?.find((g) => g.aktif) || pklSettings.gelombangList?.[0];

  // Admin: New placement binding form (supports single & group multi-select)
  const [showPlacementForm, setShowPlacementForm] = useState(false);
  const [selSiswaIds, setSelSiswaIds] = useState<string[]>([]);
  const [siswaSearchFilter, setSiswaSearchFilter] = useState('');
  const [selGuruId, setSelGuruId] = useState('');
  const [selDudiId, setSelDudiId] = useState('');
  const [periodeMulai, setPeriodeMulai] = useState(
    activeGelombang?.tanggalMulai || '2026-09-01'
  );
  const [periodeSelesai, setPeriodeSelesai] = useState(
    activeGelombang?.tanggalSelesai || '2027-02-28'
  );
  const [placementError, setPlacementError] = useState('');
  const [savingPlacement, setSavingPlacement] = useState(false);

  // Admin: New profile form
  const [showProfileForm, setShowProfileForm] = useState(false);
  const [newRole, setNewRole] = useState<UserRole>('siswa');
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newExtra1, setNewExtra1] = useState('');
  const [newExtra2, setNewExtra2] = useState('');
  const [newKota, setNewKota] = useState('Bandung');
  const [savingProfile, setSavingProfile] = useState(false);

  // Admin: Unclaimed Master Role Registry entry form (Siswa / Guru Pembimbing without email upfront)
  const [showMasterEntryForm, setShowMasterEntryForm] = useState(false);
  const [masterRoleType, setMasterRoleType] = useState<'siswa' | 'guru'>('siswa');
  const [masterFullName, setMasterFullName] = useState('');
  const [masterIdNum, setMasterIdNum] = useState('');
  const [masterField1, setMasterField1] = useState('');
  const [masterField2, setMasterField2] = useState('');
  const [masterAngkatan, setMasterAngkatan] = useState('2026');
  const [masterEntryError, setMasterEntryError] = useState('');
  const [savingMasterEntry, setSavingMasterEntry] = useState(false);
  const [masterFilter, setMasterFilter] = useState<
    'semua' | 'siswa' | 'guru' | 'unclaimed' | 'verified'
  >('semua');

  const filteredPlacements = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return placements.filter((p) => {
      if (statusFilter !== 'semua' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.siswaName.toLowerCase().includes(q) ||
        p.perusahaanName.toLowerCase().includes(q) ||
        p.guruName.toLowerCase().includes(q) ||
        p.siswaJurusan.toLowerCase().includes(q)
      );
    });
  }, [placements, searchTerm, statusFilter]);

  const placedSiswaUids = useMemo(
    () =>
      new Set(
        placements
          .filter((p) => p.status !== 'ditangguhkan')
          .map((p) => p.siswaUid)
      ),
    [placements]
  );

  const guruLoadMap = useMemo(() => {
    const counts: Record<string, number> = {};
    placements
      .filter((p) => p.status !== 'ditangguhkan')
      .forEach((p) => {
        counts[p.guruUid] = (counts[p.guruUid] || 0) + 1;
      });
    return counts;
  }, [placements]);

  const dudiLoadMap = useMemo(() => {
    const counts: Record<string, number> = {};
    placements
      .filter((p) => p.status !== 'ditangguhkan')
      .forEach((p) => {
        const key = (p.perusahaanName || '').trim().toLowerCase();
        if (key) counts[key] = (counts[key] || 0) + 1;
      });
    return counts;
  }, [placements]);

  const mitraByCompany = useMemo(() => {
    const map = new Map<string, MitraDudi>();
    mitraDudi.forEach((m) => {
      const key = m.namaPerusahaan.trim().toLowerCase();
      if (key) map.set(key, m);
    });
    return map;
  }, [mitraDudi]);

  const filteredSiswaOptions = useMemo(() => {
    const q = siswaSearchFilter.trim().toLowerCase();
    return siswaProfiles.filter((s) => {
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.kelas.toLowerCase().includes(q) ||
        s.jurusan.toLowerCase().includes(q)
      );
    });
  }, [siswaProfiles, siswaSearchFilter]);

  const toggleSiswaPick = (id: string) => {
    setPlacementError('');
    setSelSiswaIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleCreatePlacement = async (e: React.FormEvent) => {
    e.preventDefault();
    setPlacementError('');
    if (periodeSelesai < periodeMulai) {
      setPlacementError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.');
      return;
    }
    const selectedStudents = siswaProfiles.filter((s) => selSiswaIds.includes(s.id));
    const guru = guruProfiles.find((g) => g.id === selGuruId);
    const dudi = dudiProfiles.find((d) => d.id === selDudiId);
    if (selectedStudents.length === 0 || !guru || !dudi) {
      setPlacementError('Pilih minimal 1 siswa, 1 guru pembimbing, dan 1 mitra DU/DI.');
      return;
    }

    setSavingPlacement(true);
    try {
      for (const siswa of selectedStudents) {
        await adminCreatePlacement({
          adminUid: actorUid,
          adminName: actorName,
          siswa,
          guru,
          dudi,
          periodeMulai,
          periodeSelesai,
        });
      }
      setSelSiswaIds([]);
      setSiswaSearchFilter('');
      setSelGuruId('');
      setSelDudiId('');
      setShowPlacementForm(false);
    } finally {
      setSavingPlacement(false);
    }
  };

  const handleCreateManagedProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim()) return;
    setSavingProfile(true);
    try {
      await adminCreateManagedEntity({
        adminUid: actorUid,
        adminName: actorName,
        role: newRole,
        email: newEmail.trim(),
        fullName: newName.trim(),
        siswaData:
          newRole === 'siswa'
            ? {
                nisn: newCode || '0089000100',
                kelas: newExtra1 || 'XII RPL 1',
                jurusan: newExtra2 || 'Rekayasa Perangkat Lunak',
                angkatan: '2026',
              }
            : undefined,
        guruData:
          newRole === 'guru'
            ? {
                nip: newCode || '198701012015011002',
                bidangKeahlian: newExtra1 || 'Teknologi Informasi',
                jabatan: newExtra2 || 'Guru Pembimbing PKL',
              }
            : undefined,
        dudiData:
          newRole === 'dudi'
            ? {
                namaPerusahaan: newExtra1 || 'PT Mitra Teknologi Vokasi',
                bidangUsaha: newExtra2 || 'Teknologi Informasi',
                jabatan: newCode || 'Supervisor Industri',
                kota: newKota || 'Bandung',
              }
            : undefined,
        adminData:
          newRole === 'admin'
            ? {
                nip: newCode || 'ADM-002',
                unitKerja: newExtra1 || 'SMK Vokasi — Pokja PKL',
                jabatan: newExtra2 || 'Admin Sekolah',
              }
            : undefined,
      });
      setNewName('');
      setNewEmail('');
      setNewCode('');
      setNewExtra1('');
      setNewExtra2('');
      setShowProfileForm(false);
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="space-y-6">
      {isAdminMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 pv-surface border rounded-2xl p-3">
          <div className="flex flex-wrap items-center gap-1 p-1 pv-surface-subtle border rounded-xl w-full sm:w-auto">
            {[
              { id: 'penempatan' as const, label: 'Penempatan PKL' },
              { id: 'profil' as const, label: 'Tabel Profil Terpisah' },
              { id: 'keamanan' as const, label: 'Autentikasi & Keamanan Berlapis' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAdminTab(tab.id)}
                className={`min-h-[38px] px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  adminTab === tab.id
                    ? 'pv-btn-primary shadow-xs'
                    : 'pv-text-secondary hover:text-[var(--pv-text-heading)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {adminTab === 'penempatan' && (
            <button
              type="button"
              onClick={() => setShowPlacementForm((v) => !v)}
              className="min-h-[40px] w-full sm:w-auto justify-center px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>Ikat Penempatan PKL</span>
            </button>
          )}
          {adminTab === 'profil' && (
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setShowMasterEntryForm((v) => !v);
                  setShowProfileForm(false);
                }}
                className="min-h-[40px] flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl pv-btn-primary text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Daftarkan Master Klaim</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowProfileForm((v) => !v);
                  setShowMasterEntryForm(false);
                }}
                className="min-h-[40px] flex-1 sm:flex-none justify-center px-3.5 py-2 rounded-xl pv-btn-accent text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span>Tambah Profil Peran</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Admin: Create Penempatan Form (Single or Group Ploting with Quota Indicators) */}
      {isAdminMode && adminTab === 'penempatan' && showPlacementForm && (
        <form
          onSubmit={handleCreatePlacement}
          className="pv-surface border rounded-2xl p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-sm font-bold pv-heading">
                Ploting Siswa &amp; Pembimbing PKL (Tunggal / Kelompok)
              </h3>
              <p className="text-[11px] pv-text-muted">
                Pilih 1 atau beberapa siswa sekaligus untuk ditempatkan bersama pada DUDI dan Guru Pembimbing yang sama.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setSelSiswaIds(
                  siswaProfiles
                    .filter((s) => !placedSiswaUids.has(s.uid))
                    .slice(0, 10)
                    .map((s) => s.id)
                )
              }
              className="min-h-[34px] px-3 py-1 rounded-xl pv-btn-ghost text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 pv-accent-text" />
              <span>Pilih Siswa Belum Ploting</span>
            </button>
          </div>

          <div className="rounded-xl pv-surface-subtle border p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold pv-heading">
                Daftar Siswa ({selSiswaIds.length} dipilih)
              </label>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 pv-text-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={siswaSearchFilter}
                  onChange={(e) => setSiswaSearchFilter(e.target.value)}
                  placeholder="Filter nama / kelas / jurusan..."
                  className="w-full min-h-[34px] pl-8 pr-2.5 py-1 text-xs rounded-lg pv-input border"
                />
              </div>
            </div>

            <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pr-0.5">
              {filteredSiswaOptions.map((s) => {
                const picked = selSiswaIds.includes(s.id);
                const alreadyPlaced = placedSiswaUids.has(s.uid);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={picked}
                    onClick={() => toggleSiswaPick(s.id)}
                    className={`min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      picked
                        ? 'pv-btn-primary border-transparent'
                        : 'pv-surface pv-text hover:bg-[var(--pv-surface-hover)]'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold truncate">{s.fullName}</span>
                      <span
                        className={`block text-[10px] truncate ${
                          picked ? 'opacity-90' : 'pv-text-muted'
                        }`}
                      >
                        {s.kelas} · {s.jurusan}
                      </span>
                    </span>
                    <span
                      className={`text-[10px] font-mono shrink-0 ${
                        picked
                          ? 'text-[var(--pv-on-primary)]'
                          : alreadyPlaced
                            ? 'pv-text-muted'
                            : 'pv-accent-text font-semibold'
                      }`}
                    >
                      {picked ? '✓' : alreadyPlaced ? 'Sudah' : 'Belum'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Guru Pembimbing (Beban / Kuota Maksimal)
              </label>
              <select
                required
                value={selGuruId}
                onChange={(e) => setSelGuruId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              >
                <option value="">Pilih Guru...</option>
                {guruProfiles.map((g) => {
                  const load = guruLoadMap[g.uid] || 0;
                  const maxKuota = g.kuotaMaksimal ?? 15;
                  return (
                    <option key={g.id} value={g.id}>
                      {g.fullName} ({load}/{maxKuota} siswa{load >= maxKuota ? ' - Penuh' : ''})
                    </option>
                  );
                })}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Pembimbing Industri / DUDI (Terisi / Kuota)
              </label>
              <select
                required
                value={selDudiId}
                onChange={(e) => setSelDudiId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 text-xs rounded-xl pv-input border"
              >
                <option value="">Pilih DUDI...</option>
                {dudiProfiles.map((d) => {
                  const key = d.namaPerusahaan.trim().toLowerCase();
                  const occupied = dudiLoadMap[key] || 0;
                  const mitraMatch = mitraByCompany.get(key);
                  const cap = mitraMatch?.kuotaSiswa;
                  return (
                    <option key={d.id} value={d.id}>
                      {d.namaPerusahaan} ({d.namaPembimbing})
                      {cap ? ` — ${occupied}/${cap} kursi` : ` — ${occupied} siswa`}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Tanggal Mulai {activeGelombang ? `(${activeGelombang.nama})` : ''}
              </label>
              <input
                type="date"
                required
                value={periodeMulai}
                onChange={(e) => {
                  setPeriodeMulai(e.target.value);
                  setPlacementError('');
                }}
                className="w-full min-h-[40px] px-3 py-2 text-xs font-mono rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Tanggal Selesai
              </label>
              <input
                type="date"
                required
                value={periodeSelesai}
                onChange={(e) => {
                  setPeriodeSelesai(e.target.value);
                  setPlacementError('');
                }}
                className="w-full min-h-[40px] px-3 py-2 text-xs font-mono rounded-xl pv-input border"
              />
            </div>
          </div>
          {placementError && (
            <div className="p-3 rounded-xl border pv-danger-box text-xs">
              {placementError}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setPlacementError('');
                setShowPlacementForm(false);
              }}
              className="px-4 py-2 rounded-xl pv-btn-ghost text-xs font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingPlacement || selSiswaIds.length === 0}
              className="px-4 py-2 rounded-xl pv-btn-accent text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingPlacement
                ? 'Menyimpan...'
                : `Simpan Penempatan (${selSiswaIds.length} Siswa)`}
            </button>
          </div>
        </form>
      )}

      {/* Admin: Create Managed Entity Form */}
      {isAdminMode && adminTab === 'profil' && showProfileForm && (
        <form
          onSubmit={handleCreateManagedProfile}
          className="pv-surface border rounded-2xl p-5 space-y-4"
        >
          <h3 className="font-display text-sm font-bold pv-heading">
            Registrasi Tabel Auth Utama + Profil Terpisah
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Tipe Peran
              </label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              >
                <option value="siswa">Siswa (siswa_profiles)</option>
                <option value="guru">Guru Pembimbing (guru_profiles)</option>
                <option value="dudi">Pembimbing DUDI (dudi_profiles)</option>
                <option value="admin">Admin Sekolah (admin_profiles)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Nama Lengkap
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Email Akun Google
              </label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                {newRole === 'siswa'
                  ? 'NISN'
                  : newRole === 'guru'
                    ? 'NIP'
                    : newRole === 'admin'
                      ? 'NIP / Kode Admin'
                      : 'Jabatan'}
              </label>
              <input
                type="text"
                required
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                {newRole === 'siswa'
                  ? 'Kelas'
                  : newRole === 'guru'
                    ? 'Bidang Keahlian'
                    : newRole === 'admin'
                      ? 'Unit Kerja / Sekolah'
                      : 'Nama Perusahaan'}
              </label>
              <input
                type="text"
                required
                value={newExtra1}
                onChange={(e) => setNewExtra1(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                {newRole === 'siswa'
                  ? 'Jurusan'
                  : newRole === 'guru'
                    ? 'Jabatan'
                    : newRole === 'admin'
                      ? 'Jabatan Admin'
                      : 'Bidang Usaha'}
              </label>
              <input
                type="text"
                required
                value={newExtra2}
                onChange={(e) => setNewExtra2(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
          </div>
          {newRole === 'dudi' && (
            <div className="max-w-xs">
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Kota Lokasi DUDI
              </label>
              <input
                type="text"
                value={newKota}
                onChange={(e) => setNewKota(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
          )}
          {newRole === 'admin' && (
            <div className="p-3 rounded-xl border pv-info-box text-xs leading-relaxed">
              Menyimpan formulir ini akan langsung mencatat profil <span className="font-semibold">Admin Sekolah</span> ke direktori sekolah tanpa perlu undangan atau persetujuan terpisah.
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowProfileForm(false)}
              className="px-4 py-2 rounded-xl pv-btn-ghost text-xs font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingProfile}
              className="px-4 py-2 rounded-xl pv-btn-accent text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingProfile ? 'Menyimpan...' : 'Simpan Profil'}
            </button>
          </div>
        </form>
      )}

      {/* Main View by Tab */}
      {(!isAdminMode || adminTab === 'penempatan') && (
        <div className="pv-surface border rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b pv-divider flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 w-full sm:max-w-sm">
              <Search className="w-4 h-4 pv-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari siswa, perusahaan, jurusan..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 pv-surface-subtle border rounded-xl w-full sm:w-auto self-start">
              {(['semua', 'aktif', 'selesai', 'ditangguhkan'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg capitalize whitespace-nowrap cursor-pointer ${
                    statusFilter === st
                      ? 'pv-btn-primary shadow-xs'
                      : 'pv-text-secondary hover:text-[var(--pv-text-heading)]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* Compact Mobile Card Layout (< md) */}
          <div className="md:hidden pv-divide">
            {filteredPlacements.length === 0 ? (
              <div className="p-6 text-center text-xs pv-text-muted">
                Tidak ada data penempatan PKL yang sesuai filter.
              </div>
            ) : (
              filteredPlacements.map((p) => (
                <div key={p.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold pv-heading break-words">{p.siswaName}</div>
                      <div className="text-[11px] pv-text-muted break-words">
                        {p.siswaKelas} · {p.siswaJurusan}
                      </div>
                    </div>
                    {!isAdminMode && (
                      <span
                        className={`shrink-0 font-semibold capitalize ${
                          p.status === 'aktif'
                            ? 'pv-accent-text'
                            : p.status === 'selesai'
                              ? 'pv-heading'
                              : 'text-[var(--pv-warn-accent)]'
                        }`}
                      >
                        {p.status}
                      </span>
                    )}
                  </div>

                  <div className="pv-text-secondary space-y-1">
                    <div className="break-words">
                      <span className="pv-text-muted">Industri:</span>{' '}
                      <span className="font-medium pv-text">{p.perusahaanName}</span> ({p.kota})
                    </div>
                    <div className="break-words">
                      <span className="pv-text-muted">DUDI:</span> {p.dudiName} ·{' '}
                      <span className="pv-text-muted">Guru:</span> {p.guruName}
                    </div>
                    <div className="font-mono tabular-nums text-[11px] pv-text-muted">
                      {p.periodeMulai} s/d {p.periodeSelesai}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {isAdminMode && (
                      <select
                        value={p.status}
                        onChange={(e) =>
                          adminUpdatePlacementStatus({
                            placementId: p.id,
                            status: e.target.value as 'aktif' | 'selesai' | 'ditangguhkan',
                            adminUid: actorUid,
                            adminName: actorName,
                            placement: p,
                          })
                        }
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg pv-input border text-xs font-medium"
                      >
                        <option value="aktif">Aktif</option>
                        <option value="selesai">Selesai</option>
                        <option value="ditangguhkan">Ditangguhkan</option>
                      </select>
                    )}
                    <div className="flex flex-wrap items-center gap-2 ml-auto">
                      {(effectiveRole === 'guru' ||
                        effectiveRole === 'siswa' ||
                        effectiveRole === 'admin') && (
                        <button
                          type="button"
                          onClick={() => onOpenChatForPlacement(p.id)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg pv-btn-ghost font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 pv-accent-text" />
                          <span>Chat</span>
                        </button>
                      )}
                      {isAdminMode && (
                        <button
                          type="button"
                          onClick={() =>
                            adminDeletePlacement({
                              placementId: p.id,
                              adminUid: actorUid,
                              adminName: actorName,
                            })
                          }
                          title="Hapus penempatan"
                          className="min-h-[38px] min-w-[38px] p-2 rounded-lg pv-btn-ghost pv-text-muted hover:text-[var(--pv-danger-text)] inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Tablet/Desktop Table (md+) */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
                <tr>
                  <th className="py-3 px-4 font-semibold">Siswa PKL</th>
                  <th className="py-3 px-4 font-semibold">Guru Pembimbing</th>
                  <th className="py-3 px-4 font-semibold">Industri / DUDI</th>
                  <th className="py-3 px-4 font-semibold">Periode</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="pv-divide">
                {filteredPlacements.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center pv-text-muted">
                      Tidak ada data penempatan PKL yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredPlacements.map((p) => (
                    <tr key={p.id} className="hover:bg-[var(--pv-surface-subtle)] transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold pv-heading">{p.siswaName}</div>
                        <div className="text-[11px] pv-text-muted">
                          {p.siswaKelas} · {p.siswaJurusan}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 pv-text-secondary">{p.guruName}</td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium pv-text">{p.perusahaanName}</div>
                        <div className="text-[11px] pv-text-muted">
                          Pembimbing: {p.dudiName} ({p.kota})
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums pv-text-secondary whitespace-nowrap">
                        {p.periodeMulai} s/d {p.periodeSelesai}
                      </td>
                      <td className="py-3.5 px-4">
                        {isAdminMode ? (
                          <select
                            value={p.status}
                            onChange={(e) =>
                              adminUpdatePlacementStatus({
                                placementId: p.id,
                                status: e.target.value as 'aktif' | 'selesai' | 'ditangguhkan',
                                adminUid: actorUid,
                                adminName: actorName,
                                placement: p,
                              })
                            }
                            className="px-2.5 py-1 rounded-lg pv-input border text-xs font-medium"
                          >
                            <option value="aktif">Aktif</option>
                            <option value="selesai">Selesai</option>
                            <option value="ditangguhkan">Ditangguhkan</option>
                          </select>
                        ) : (
                          <span
                            className={`font-semibold capitalize ${
                              p.status === 'aktif'
                                ? 'pv-accent-text'
                                : p.status === 'selesai'
                                  ? 'pv-heading'
                                  : 'text-[var(--pv-warn-accent)]'
                            }`}
                          >
                            {p.status}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {(effectiveRole === 'guru' ||
                            effectiveRole === 'siswa' ||
                            effectiveRole === 'admin') && (
                            <button
                              type="button"
                              onClick={() => onOpenChatForPlacement(p.id)}
                              className="px-2.5 py-1.5 rounded-lg pv-btn-ghost font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                            >
                              <MessageSquare className="w-3.5 h-3.5 pv-accent-text" />
                              <span>Chat</span>
                            </button>
                          )}
                          {isAdminMode && (
                            <button
                              type="button"
                              onClick={() =>
                                adminDeletePlacement({
                                  placementId: p.id,
                                  adminUid: actorUid,
                                  adminName: actorName,
                                })
                              }
                              title="Hapus penempatan"
                              className="p-1.5 rounded-lg pv-text-muted hover:text-[var(--pv-danger-text)] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {isAdminMode && adminTab === 'profil' && showMasterEntryForm && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setMasterEntryError('');
            if (masterFullName.trim().length < 2 || masterIdNum.trim().length < 4) {
              setMasterEntryError(
                'Nama Lengkap minimal 2 karakter dan NISN/NIP minimal 4 karakter.'
              );
              return;
            }
            setSavingMasterEntry(true);
            try {
              await upsertMasterRoleEntry({
                adminUid: actorUid,
                adminName: actorName,
                role: masterRoleType,
                fullName: masterFullName.trim(),
                identifierNumber: masterIdNum.trim(),
                kelas: masterRoleType === 'siswa' ? masterField1.trim() || 'XII RPL 1' : '',
                jurusan:
                  masterRoleType === 'siswa'
                    ? masterField2.trim() || 'Rekayasa Perangkat Lunak'
                    : '',
                angkatan: masterRoleType === 'siswa' ? masterAngkatan.trim() || '2026' : '',
                bidangKeahlian:
                  masterRoleType === 'guru'
                    ? masterField1.trim() || 'Teknologi Informasi'
                    : '',
                jabatan:
                  masterRoleType === 'guru'
                    ? masterField2.trim() || 'Guru Pembimbing PKL'
                    : '',
              });
              setMasterFullName('');
              setMasterIdNum('');
              setMasterField1('');
              setMasterField2('');
              setShowMasterEntryForm(false);
            } catch (err: unknown) {
              setMasterEntryError(
                err instanceof Error ? err.message : 'Gagal menyimpan data master.'
              );
            } finally {
              setSavingMasterEntry(false);
            }
          }}
          className="pv-surface border rounded-2xl p-5 space-y-4"
        >
          <div>
            <h3 className="font-display text-sm font-bold pv-heading">
              Pendaftaran Master Verifikasi Onboarding (Siswa PKL &amp; Guru Pembimbing)
            </h3>
            <p className="text-xs pv-text-muted mt-0.5">
              Daftarkan identitas resmi siswa atau guru tanpa memerlukan alamat email terlebih dahulu agar dapat diklaim saat login Google pertama kali.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Peran Master
              </label>
              <select
                value={masterRoleType}
                onChange={(e) => setMasterRoleType(e.target.value as 'siswa' | 'guru')}
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              >
                <option value="siswa">Siswa PKL</option>
                <option value="guru">Guru Pembimbing</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Nama Lengkap (Sesuai Database)
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={masterFullName}
                onChange={(e) => setMasterFullName(e.target.value)}
                placeholder={
                  masterRoleType === 'siswa' ? 'Budi Santoso' : 'Drs. Ahmad Fauzi'
                }
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                {masterRoleType === 'siswa' ? 'NISN' : 'NIP / NUPTK'}
              </label>
              <input
                type="text"
                required
                minLength={4}
                value={masterIdNum}
                onChange={(e) => setMasterIdNum(e.target.value)}
                placeholder={
                  masterRoleType === 'siswa' ? '0084519210' : '198805122015021003'
                }
                className="w-full px-3 py-2 text-xs font-mono rounded-xl pv-input border"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                {masterRoleType === 'siswa' ? 'Kelas' : 'Bidang Keahlian'}
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={masterField1}
                onChange={(e) => setMasterField1(e.target.value)}
                placeholder={
                  masterRoleType === 'siswa' ? 'XII RPL 1' : 'Teknologi Informasi'
                }
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                {masterRoleType === 'siswa'
                  ? 'Konsentrasi Keahlian / Jurusan'
                  : 'Jabatan Pembimbingan'}
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={masterField2}
                onChange={(e) => setMasterField2(e.target.value)}
                placeholder={
                  masterRoleType === 'siswa'
                    ? 'Rekayasa Perangkat Lunak'
                    : 'Guru Pembimbing PKL'
                }
                className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            {masterRoleType === 'siswa' && (
              <div>
                <label className="block text-xs font-medium pv-text-secondary mb-1">
                  Tahun Angkatan
                </label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={masterAngkatan}
                  onChange={(e) => setMasterAngkatan(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl pv-input border"
                />
              </div>
            )}
          </div>

          {masterEntryError && (
            <div className="p-3 rounded-xl border pv-danger-box text-xs">
              {masterEntryError}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowMasterEntryForm(false)}
              className="px-4 py-2 rounded-xl pv-btn-ghost text-xs font-medium cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingMasterEntry}
              className="px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingMasterEntry ? 'Menyimpan...' : 'Simpan ke Indeks Master'}
            </button>
          </div>
        </form>
      )}

      {isAdminMode && adminTab === 'profil' && (
        <div className="space-y-6">
          <div className="pv-surface border rounded-2xl overflow-hidden min-w-0">
            <div className="px-4 sm:px-5 py-3.5 border-b pv-divider flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold pv-heading">
                  Indeks Master Verifikasi Klaim Akun ({masterRoleRegistry.length})
                </h3>
                <p className="text-xs pv-text-muted">
                  Referensi pencarian case-insensitive &amp; anti-duplikasi klaim saat Siswa PKL atau Guru Pembimbing melengkapi profil.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'semua', label: 'Semua' },
                    { id: 'siswa', label: 'Siswa' },
                    { id: 'guru', label: 'Guru' },
                    { id: 'unclaimed', label: 'Belum Diklaim' },
                    { id: 'verified', label: 'Terverifikasi' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setMasterFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                      masterFilter === f.id ? 'pv-btn-primary' : 'pv-btn-ghost'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="pv-divide max-h-[300px] overflow-y-auto">
              {(() => {
                const filtered = masterRoleRegistry.filter((item) => {
                  if (masterFilter === 'siswa' || masterFilter === 'guru') {
                    return item.role === masterFilter;
                  }
                  if (masterFilter === 'unclaimed' || masterFilter === 'verified') {
                    return item.verifiedStatus === masterFilter;
                  }
                  return true;
                });
                if (filtered.length === 0) {
                  return (
                    <div className="p-5 text-center text-xs pv-text-muted">
                      Belum ada entri master verifikasi yang sesuai filter.
                    </div>
                  );
                }
                return filtered.map((m) => (
                  <div
                    key={m.id}
                    className="px-4 sm:px-5 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold pv-heading flex flex-wrap items-center gap-2">
                        <span>{m.fullName}</span>
                        <span className="text-[11px] font-mono pv-text-muted">
                          ({m.role === 'siswa' ? 'Siswa' : 'Guru'} · {m.identifierNumber})
                        </span>
                      </div>
                      <div className="text-[11px] pv-text-muted mt-0.5 break-words">
                        {m.role === 'siswa'
                          ? `${m.kelas} · ${m.jurusan} · Angkatan ${m.angkatan}`
                          : `${m.bidangKeahlian} · ${m.jabatan}`}
                      </div>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 border ${
                        m.verifiedStatus === 'verified'
                          ? 'pv-accent-soft border-transparent'
                          : 'pv-surface-subtle pv-text-muted'
                      }`}
                    >
                      {m.verifiedStatus === 'verified'
                        ? 'Terverifikasi'
                        : 'Belum Diklaim'}
                    </span>
                  </div>
                ));
              })()}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
          <div className="pv-surface border rounded-2xl p-4 min-w-0">
            <h3 className="font-display text-sm font-bold pv-heading pb-3 border-b pv-divider">
              Profil Siswa ({siswaProfiles.length})
            </h3>
            <div className="pv-divide mt-1">
              {siswaProfiles.map((s) => (
                <div key={s.id} className="py-3 text-xs min-w-0">
                  <div className="font-semibold pv-heading break-words">{s.fullName}</div>
                  <div className="pv-text-muted mt-0.5 break-words">
                    NISN <span className="font-mono">{s.nisn}</span> · {s.kelas}
                  </div>
                  <div className="pv-text-muted break-words">{s.jurusan}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="pv-surface border rounded-2xl p-4 min-w-0">
            <h3 className="font-display text-sm font-bold pv-heading pb-3 border-b pv-divider">
              Profil Guru Pembimbing ({guruProfiles.length})
            </h3>
            <div className="pv-divide mt-1">
              {guruProfiles.map((g) => (
                <div key={g.id} className="py-3 text-xs min-w-0">
                  <div className="font-semibold pv-heading break-words">{g.fullName}</div>
                  <div className="pv-text-muted mt-0.5 break-words">
                    NIP <span className="font-mono">{g.nip}</span>
                  </div>
                  <div className="pv-text-muted break-words">
                    {g.bidangKeahlian} · {g.jabatan}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pv-surface border rounded-2xl p-4 min-w-0">
            <h3 className="font-display text-sm font-bold pv-heading pb-3 border-b pv-divider">
              Profil Pembimbing DUDI ({dudiProfiles.length})
            </h3>
            <div className="pv-divide mt-1">
              {dudiProfiles.map((d) => (
                <div key={d.id} className="py-3 text-xs min-w-0">
                  <div className="font-semibold pv-heading break-words">{d.namaPerusahaan}</div>
                  <div className="pv-text-muted mt-0.5 break-words">
                    Pembimbing: {d.namaPembimbing} ({d.jabatan})
                  </div>
                  <div className="pv-text-muted break-words">
                    {d.bidangUsaha} · {d.kota}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pv-surface border rounded-2xl p-4 min-w-0">
            <h3 className="font-display text-sm font-bold pv-heading pb-3 border-b pv-divider">
              Profil Admin Sekolah ({adminProfiles.length})
            </h3>
            <div className="pv-divide mt-1">
              {adminProfiles.map((a) => (
                <div key={a.id} className="py-3 text-xs min-w-0">
                  <div className="font-semibold pv-heading break-words">{a.fullName}</div>
                  <div className="pv-text-muted mt-0.5 break-words">
                    NIP/Kode <span className="font-mono">{a.nip}</span>
                  </div>
                  <div className="pv-text-muted break-words">
                    {a.unitKerja} · {a.jabatan}
                  </div>
                </div>
              ))}
            </div>
          </div>
          </div>
        </div>
      )}

      {isAdminMode && adminTab === 'keamanan' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 pv-surface border rounded-2xl overflow-hidden min-w-0">
            <div className="px-4 sm:px-5 py-4 border-b pv-divider flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="font-display text-sm font-bold pv-heading">
                  Tabel Autentikasi Utama &amp; Kontrol Akses
                </h3>
                <p className="text-xs pv-text-muted break-words">
                  Isolasi PII + kendali aktivasi akun lintas 4 peran
                </p>
              </div>
              <ShieldCheck className="w-4 h-4 pv-accent-text shrink-0" />
            </div>
            <div className="pv-divide">
              {users.map((u) => (
                <div
                  key={u.uid}
                  className="px-4 sm:px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold pv-heading truncate">
                      {u.displayName}
                    </div>
                    <div className="pv-text-muted break-all sm:truncate">
                      {u.email} · Peran:{' '}
                      <span className="font-semibold uppercase pv-heading">
                        {getUserRoleLabel(u.role)}
                      </span>
                    </div>
                  </div>
                  {u.role !== 'admin' ? (
                    <button
                      type="button"
                      onClick={() =>
                        adminToggleUserActive({
                          targetUser: u,
                          isActive: !u.isActive,
                          adminUid: actorUid,
                          adminName: actorName,
                        })
                      }
                      className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 whitespace-nowrap cursor-pointer border ${
                        u.isActive
                          ? 'pv-accent-soft border-transparent'
                          : 'pv-danger-box'
                      }`}
                    >
                      {u.isActive ? 'Aktif' : 'Ditangguhkan'}
                    </button>
                  ) : (
                    <span className="text-xs font-semibold pv-heading flex items-center gap-1 shrink-0 whitespace-nowrap">
                      <Lock className="w-3.5 h-3.5 pv-accent-text" />
                      Admin Sekolah
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-6 min-w-0">
            <div className="pv-surface border rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 pv-accent-text" />
                <h3 className="font-display text-sm font-bold pv-heading">
                  Lapisan Proteksi Database PKL
                </h3>
              </div>
              <ul className="space-y-2.5 text-xs pv-text-secondary">
                <li className="p-3 rounded-xl pv-surface-subtle border">
                  <span className="font-semibold pv-heading">Lapisan 1 — Gerbang Admin &amp; Kaptcha:</span>{' '}
                  Wajib email terverifikasi Google serta verifikasi Username, Password, dan Kaptcha Admin Sekolah sebelum membuka dasbor.
                </li>
                <li className="p-3 rounded-xl pv-surface-subtle border">
                  <span className="font-semibold pv-heading">Lapisan 2 — Isolasi PII &amp; Skema Ketat:</span>{' '}
                  Data email hanya dapat dibaca pemilik atau Admin; penolakan otomatis field tak dikenal.
                </li>
                <li className="p-3 rounded-xl pv-surface-subtle border">
                  <span className="font-semibold pv-heading">Lapisan 3 — Pengikatan Penempatan &amp; Audit:</span>{' '}
                  Setiap absensi, jurnal, kunjungan, dan nilai terikat ke <span className="font-mono">penempatan_pkl</span> serta tercatat di {auditLogs.length} log audit.
                </li>
              </ul>
            </div>

            <div className="pv-surface border rounded-2xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b pv-divider space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-bold pv-heading">
                    Jejak Audit Aktivitas Kritis
                  </h3>
                  <span className="font-mono text-[11px] pv-text-muted tabular-nums">
                    {auditLogs.length} log
                  </span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: 'semua', label: 'Semua' },
                      { id: 'penilaian', label: 'Penilaian' },
                      { id: 'ekspor_backup', label: 'Ekspor/Backup' },
                      { id: 'hapus', label: 'Hapus' },
                      { id: 'pengaturan', label: 'Pengaturan/Akses' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setAuditFilter(f.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer ${
                        auditFilter === f.id
                          ? 'pv-btn-primary'
                          : 'pv-btn-ghost'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pv-divide max-h-[340px] overflow-y-auto">
                {(() => {
                  const filteredAudit = auditLogs.filter((log) => {
                    const act = log.action.toUpperCase();
                    if (auditFilter === 'penilaian') {
                      return (
                        act.includes('PENILAIAN') ||
                        act.includes('GURU_UPDATE') ||
                        act.includes('DUDI_UPDATE')
                      );
                    }
                    if (auditFilter === 'ekspor_backup') {
                      return (
                        act.includes('EXPORT') ||
                        act.includes('IMPORT') ||
                        act.includes('BACKUP') ||
                        act.includes('RESTORE')
                      );
                    }
                    if (auditFilter === 'hapus') {
                      return act.includes('DELETE');
                    }
                    if (auditFilter === 'pengaturan') {
                      return (
                        act.includes('SETTINGS') ||
                        act.includes('ADMIN') ||
                        act.includes('USER') ||
                        act.includes('CREATE')
                      );
                    }
                    return true;
                  });
                  if (filteredAudit.length === 0) {
                    return (
                      <div className="p-5 text-center text-xs pv-text-muted">
                        Belum ada catatan audit pada kategori ini.
                      </div>
                    );
                  }
                  return filteredAudit.slice(0, 40).map((log) => (
                    <div key={log.id} className="p-3.5 text-xs space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-semibold pv-accent-text">
                          {log.action}
                        </span>
                        <span className="text-[11px] pv-text-muted">
                          {log.actorName} ({log.actorRole})
                        </span>
                      </div>
                      <p className="pv-text-secondary leading-relaxed break-words">
                        {log.summary}
                      </p>
                    </div>
                  ));
                })()}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 2. MONITORING ABSENSI (Senin–Jumat, GPS Maps, Swafoto Thumbnail & Zoom Lightbox)
interface MonitoringAbsensiViewProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  placements: PenempatanPKL[];
  absensiList: AbsensiPKL[];
  mitraDudi?: MitraDudi[];
  masterSiswa?: MasterSiswaPKL[];
}

interface PhotoLightboxState {
  url: string;
  title: string;
  subtitle: string;
  mapsUrl: string | null;
}

export function MonitoringAbsensiView({
  actorUid,
  actorName,
  effectiveRole,
  placements,
  absensiList,
  mitraDudi = [],
  masterSiswa = [],
}: MonitoringAbsensiViewProps) {
  const [filterStatus, setFilterStatus] = useState<
    'semua' | 'menunggu' | 'terverifikasi' | 'ditolak'
  >('semua');
  const [filterKehadiran, setFilterKehadiran] = useState<
    'semua' | AbsensiPKL['statusKehadiran']
  >('semua');
  const [filterKelas, setFilterKelas] = useState('semua');
  const [filterGuru, setFilterGuru] = useState('semua');
  const [filterPerusahaan, setFilterPerusahaan] = useState('semua');
  const [filterJurusan, setFilterJurusan] = useState('semua');
  const [workdaysOnly, setWorkdaysOnly] = useState(true);
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDateFilter, setSelectedDateFilter] = useState<string>('');
  const [lightbox, setLightbox] = useState<PhotoLightboxState | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const canStudentCheckIn = effectiveRole === 'siswa';
  const canVerify =
    effectiveRole === 'dudi' ||
    effectiveRole === 'guru' ||
    effectiveRole === 'admin';
  const showGlobalFilters = effectiveRole === 'admin' || effectiveRole === 'guru';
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
  const todayRecord = absensiList.find(
    (a) => a.penempatanId === activePlacement?.id && a.tanggal === today
  );

  const placementById = useMemo(() => {
    const map = new Map<string, PenempatanPKL>();
    placements.forEach((p) => map.set(p.id, p));
    return map;
  }, [placements]);

  const filterOptions = useMemo(() => {
    const kelasSet = new Set<string>();
    const guruSet = new Set<string>();
    const dudiSet = new Set<string>();
    const jurSet = new Set<string>();
    placements.forEach((p) => {
      if (p.siswaKelas.trim()) kelasSet.add(p.siswaKelas.trim());
      if (p.guruName.trim()) guruSet.add(p.guruName.trim());
      if (p.perusahaanName.trim()) dudiSet.add(p.perusahaanName.trim());
      if (p.siswaJurusan.trim()) jurSet.add(p.siswaJurusan.trim());
    });
    masterSiswa.forEach((s) => {
      if (s.kelas.trim()) kelasSet.add(s.kelas.trim());
      if (s.guruPembimbing.trim()) guruSet.add(s.guruPembimbing.trim());
      if (s.namaPerusahaan.trim()) dudiSet.add(s.namaPerusahaan.trim());
      if (s.programKeahlian.trim()) jurSet.add(s.programKeahlian.trim());
    });
    return {
      kelas: Array.from(kelasSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
      guru: Array.from(guruSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
      perusahaan: Array.from(dudiSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
      jurusan: Array.from(jurSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
    };
  }, [placements, masterSiswa]);

  const workweekDays = useMemo(() => getWorkweekDates(weekOffset), [weekOffset]);

  const filtered = useMemo(() => {
    return absensiList.filter((a) => {
      if (workdaysOnly && !isWeekdayISO(a.tanggal)) return false;
      if (selectedDateFilter && a.tanggal !== selectedDateFilter) return false;
      if (filterStatus !== 'semua' && a.verifikasiDudi !== filterStatus) {
        return false;
      }
      if (
        filterKehadiran !== 'semua' &&
        a.statusKehadiran !== filterKehadiran
      ) {
        return false;
      }
      if (
        filterKelas !== 'semua' ||
        filterGuru !== 'semua' ||
        filterPerusahaan !== 'semua' ||
        filterJurusan !== 'semua'
      ) {
        const p = placementById.get(a.penempatanId);
        const m = masterSiswa.find(
          (s) =>
            (s.siswaUid && a.siswaUid && s.siswaUid === a.siswaUid) ||
            s.namaSiswa.trim().toLowerCase() === a.siswaName.trim().toLowerCase()
        );
        const kelas = (p?.siswaKelas || m?.kelas || '').trim();
        const guru = (p?.guruName || m?.guruPembimbing || '').trim();
        const dudi = (a.perusahaanName || p?.perusahaanName || m?.namaPerusahaan || '').trim();
        const jur = (p?.siswaJurusan || m?.programKeahlian || '').trim();
        if (filterKelas !== 'semua' && kelas !== filterKelas) return false;
        if (filterGuru !== 'semua' && guru !== filterGuru) return false;
        if (filterPerusahaan !== 'semua' && dudi !== filterPerusahaan) return false;
        if (filterJurusan !== 'semua' && jur !== filterJurusan) return false;
      }
      return true;
    });
  }, [
    absensiList,
    workdaysOnly,
    selectedDateFilter,
    filterStatus,
    filterKehadiran,
    filterKelas,
    filterGuru,
    filterPerusahaan,
    filterJurusan,
    placementById,
    masterSiswa,
  ]);

  const attendancePct = useMemo(() => {
    if (filtered.length === 0) return 0;
    const hadirLike = filtered.filter(
      (a) => a.statusKehadiran === 'hadir' || a.statusKehadiran === 'terlambat'
    ).length;
    return Math.round((hadirLike / filtered.length) * 100);
  }, [filtered]);

  const findMasterRecord = (a: AbsensiPKL) =>
    masterSiswa.find(
      (s) =>
        (s.siswaUid && a.siswaUid && s.siswaUid === a.siswaUid) ||
        s.namaSiswa.trim().toLowerCase() === a.siswaName.trim().toLowerCase()
    );

  const handleVerifyRow = async (
    a: AbsensiPKL,
    decision: 'terverifikasi' | 'ditolak'
  ) => {
    if (verifyingId) return;
    setVerifyingId(a.id);
    try {
      await verifyAbsensi(a.id, decision, {
        previousVerifikasi: a.verifikasiDudi,
        statusKehadiran: a.statusKehadiran,
        tanggal: a.tanggal,
        masterSiswaRecord: findMasterRecord(a),
        actorUid,
        actorRole: effectiveRole,
      });
    } finally {
      setVerifyingId(null);
    }
  };

  const statusBadgeClass = (st: AbsensiPKL['statusKehadiran']) => {
    if (st === 'hadir') return 'pv-accent-soft';
    if (st === 'terlambat') return 'pv-warn-box';
    if (st === 'alpha') return 'pv-danger-box';
    return 'pv-info-box';
  };

  const openPhotoLightbox = (
    url: string,
    title: string,
    a: AbsensiPKL,
    lat?: number | null,
    lng?: number | null
  ) => {
    if (!isSafeImageDataUrl(url)) return;
    const jam =
      title.includes('Pulang')
        ? a.jamPulang || '-'
        : a.jamMasuk || '-';
    setLightbox({
      url,
      title,
      subtitle: `${a.siswaName} · ${a.perusahaanName} · ${formatHariTanggalID(
        a.tanggal
      )} (${jam} WIB)`,
      mapsUrl: buildSafeGoogleMapsUrl(lat, lng),
    });
  };

  return (
    <div className="space-y-6">
      {canStudentCheckIn && (
        <PresensiCameraPanel
          actorUid={actorUid}
          actorName={actorName}
          effectiveRole={effectiveRole}
          activePlacement={activePlacement}
          latestPlacement={latestPlacement}
          todayRecord={todayRecord}
          mitraDudi={mitraDudi}
          masterSiswa={masterSiswa}
        />
      )}

      {/* Kalender Presensi Hari Kerja (Senin - Jumat) */}
      <div className="pv-surface border rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl pv-accent-soft flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold pv-heading">
                Kalender Presensi Hari Kerja (Senin–Jumat)
              </h2>
              <p className="text-[11px] pv-text-muted">
                Sabtu &amp; Minggu otomatis dikecualikan dari jadwal PKL reguler. Klik tanggal untuk memfilter riwayat.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w - 1)}
              aria-label="Minggu sebelumnya"
              className="min-h-[36px] min-w-[36px] p-2 rounded-xl pv-btn-ghost flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setWeekOffset(0);
                setSelectedDateFilter('');
              }}
              className="min-h-[36px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold cursor-pointer"
            >
              Minggu Ini
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w + 1)}
              aria-label="Minggu berikutnya"
              className="min-h-[36px] min-w-[36px] p-2 rounded-xl pv-btn-ghost flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setWorkdaysOnly((v) => !v)}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-semibold border cursor-pointer ${
                workdaysOnly ? 'pv-accent-soft border-transparent' : 'pv-btn-ghost'
              }`}
            >
              {workdaysOnly ? 'Sen–Jum Saja' : 'Semua Hari'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
          {workweekDays.map((day) => {
            const countOnDay = absensiList.filter(
              (a) => a.tanggal === day.tanggal
            ).length;
            const isSelected = selectedDateFilter === day.tanggal;
            return (
              <button
                key={day.tanggal}
                type="button"
                onClick={() =>
                  setSelectedDateFilter((prev) =>
                    prev === day.tanggal ? '' : day.tanggal
                  )
                }
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'pv-btn-primary border-transparent'
                    : day.isToday
                      ? 'pv-accent-soft border-[var(--pv-accent-text)]'
                      : 'pv-surface-subtle hover:border-[var(--pv-border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold">
                  <span>{day.hariFull}</span>
                  {day.isToday && (
                    <span
                      className={`text-[10px] font-mono ${
                        isSelected ? 'opacity-90' : 'pv-accent-text'
                      }`}
                    >
                      Hari Ini
                    </span>
                  )}
                </div>
                <div className="mt-1 font-mono text-xs font-bold tabular-nums">
                  {day.labelShort}
                </div>
                <div
                  className={`mt-1 text-[11px] font-mono tabular-nums ${
                    isSelected ? 'opacity-90' : 'pv-text-muted'
                  }`}
                >
                  {countOnDay} catatan
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Riwayat & Verifikasi Absensi PKL */}
      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b pv-divider space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold pv-heading">
                  Riwayat &amp; Verifikasi Absensi PKL
                </h2>
                {filtered.length > 0 && (
                  <span className="px-2 py-0.5 rounded-lg pv-accent-soft font-mono text-[11px] font-bold">
                    {attendancePct}% Hadir ({filtered.length} catatan)
                  </span>
                )}
              </div>
              <p className="text-xs pv-text-muted break-words">
                {selectedDateFilter
                  ? `Menampilkan catatan tanggal ${formatHariTanggalID(selectedDateFilter)} · `
                  : ''}
                Klik thumbnail swafoto untuk memperbesar &amp; memeriksa watermark GPS.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {selectedDateFilter && (
                <button
                  type="button"
                  onClick={() => setSelectedDateFilter('')}
                  className="min-h-[34px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Reset Tanggal</span>
                </button>
              )}

              <select
                value={filterKehadiran}
                onChange={(e) =>
                  setFilterKehadiran(
                    e.target.value as 'semua' | AbsensiPKL['statusKehadiran']
                  )
                }
                aria-label="Filter Status Kehadiran"
                className="min-h-[36px] px-3 py-1.5 text-xs rounded-xl pv-input border"
              >
                <option value="semua">Semua Kehadiran</option>
                <option value="hadir">Hadir</option>
                <option value="terlambat">Terlambat</option>
                <option value="izin">Izin</option>
                <option value="sakit">Sakit</option>
                <option value="tugas_luar">Tugas Luar</option>
                <option value="alpha">Alpa</option>
              </select>

              <div className="flex flex-wrap items-center gap-1 p-1 pv-surface-subtle border rounded-xl w-full sm:w-auto">
                {(
                  ['semua', 'menunggu', 'terverifikasi', 'ditolak'] as const
                ).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setFilterStatus(st)}
                    className={`min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg capitalize whitespace-nowrap cursor-pointer ${
                      filterStatus === st
                        ? 'pv-btn-primary shadow-xs'
                        : 'pv-text-secondary hover:text-[var(--pv-text-heading)]'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {showGlobalFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
              <select
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                aria-label="Filter Kelas Absensi"
                className="min-h-[36px] px-3 py-1.5 text-xs rounded-xl pv-input border"
              >
                <option value="semua">Semua Kelas</option>
                {filterOptions.kelas.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <select
                value={filterGuru}
                onChange={(e) => setFilterGuru(e.target.value)}
                aria-label="Filter Guru Pembimbing Absensi"
                className="min-h-[36px] px-3 py-1.5 text-xs rounded-xl pv-input border"
              >
                <option value="semua">Semua Guru Pembimbing</option>
                {filterOptions.guru.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <select
                value={filterPerusahaan}
                onChange={(e) => setFilterPerusahaan(e.target.value)}
                aria-label="Filter Nama Perusahaan Absensi"
                className="min-h-[36px] px-3 py-1.5 text-xs rounded-xl pv-input border"
              >
                <option value="semua">Semua Mitra DU/DI</option>
                {filterOptions.perusahaan.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                value={filterJurusan}
                onChange={(e) => setFilterJurusan(e.target.value)}
                aria-label="Filter Program Jurusan Absensi"
                className="min-h-[36px] px-3 py-1.5 text-xs rounded-xl pv-input border"
              >
                <option value="semua">Semua Jurusan</option>
                {filterOptions.jurusan.map((j) => (
                  <option key={j} value={j}>
                    {j}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Compact Mobile Card Layout (< md) */}
        <div className="md:hidden pv-divide">
          {filtered.length === 0 ? (
            <div className="p-6 text-center text-xs pv-text-muted">
              Belum ada catatan absensi hari kerja pada filter ini.
            </div>
          ) : (
            filtered.map((a) => {
              const masukMaps = buildSafeGoogleMapsUrl(a.masukLat, a.masukLng);
              const pulangMaps = buildSafeGoogleMapsUrl(a.pulangLat, a.pulangLng);
              return (
                <div key={a.id} className="p-4 space-y-3 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[11px] font-semibold pv-accent-text">
                        {formatHariTanggalID(a.tanggal)}
                      </div>
                      <div className="font-semibold pv-heading break-words mt-0.5">
                        {a.siswaName}
                      </div>
                      <div className="text-[11px] pv-text-muted break-words">
                        {a.perusahaanName} · {a.catatanLokasi}
                      </div>
                      {a.alasanKetidakhadiran && (
                        <div className="mt-1 text-[11px] pv-text-secondary italic break-words">
                          Alasan: {a.alasanKetidakhadiran}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${statusBadgeClass(
                          a.statusKehadiran
                        )}`}
                      >
                        {getStatusKehadiranLabel(a.statusKehadiran)}
                      </span>
                      <span
                        className={`text-[11px] font-semibold capitalize ${
                          a.verifikasiDudi === 'terverifikasi'
                            ? 'pv-accent-text'
                            : a.verifikasiDudi === 'ditolak'
                              ? 'text-[var(--pv-danger-text)]'
                              : 'text-[var(--pv-warn-accent)]'
                        }`}
                      >
                        {a.verifikasiDudi}
                      </span>
                    </div>
                  </div>

                  {/* Jam, Thumbnails & Google Maps GPS Links */}
                  <div className="flex flex-wrap items-center gap-3 pv-surface-subtle border rounded-xl p-2.5">
                    <div className="flex items-center gap-2">
                      {isSafeImageDataUrl(a.fotoMasukUrl) && (
                        <button
                          type="button"
                          onClick={() =>
                            openPhotoLightbox(
                              a.fotoMasukUrl!,
                              'Swafoto Masuk',
                              a,
                              a.masukLat,
                              a.masukLng
                            )
                          }
                          aria-label={`Lihat swafoto masuk ${a.siswaName}`}
                          className="relative w-12 h-12 rounded-lg overflow-hidden border shrink-0 cursor-pointer group"
                        >
                          <img
                            src={a.fotoMasukUrl}
                            alt={`Swafoto masuk ${a.siswaName}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                      <div>
                        <div className="text-[10px] pv-text-muted">Masuk</div>
                        <div className="font-mono font-bold pv-heading tabular-nums">
                          {a.jamMasuk || '--:--'}
                        </div>
                        {typeof a.masukJarakMeter === 'number' && (
                          <div className="text-[10px] font-mono pv-text-muted">
                            {a.masukJarakMeter} m
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isSafeImageDataUrl(a.fotoPulangUrl) && (
                        <button
                          type="button"
                          onClick={() =>
                            openPhotoLightbox(
                              a.fotoPulangUrl!,
                              'Swafoto Pulang',
                              a,
                              a.pulangLat,
                              a.pulangLng
                            )
                          }
                          aria-label={`Lihat swafoto pulang ${a.siswaName}`}
                          className="relative w-12 h-12 rounded-lg overflow-hidden border shrink-0 cursor-pointer"
                        >
                          <img
                            src={a.fotoPulangUrl}
                            alt={`Swafoto pulang ${a.siswaName}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                      {isSafeImageDataUrl(a.buktiIzinUrl) && (
                        <button
                          type="button"
                          onClick={() =>
                            openPhotoLightbox(
                              a.buktiIzinUrl!,
                              'Bukti Izin / Tugas Luar',
                              a,
                              a.masukLat,
                              a.masukLng
                            )
                          }
                          aria-label={`Lihat bukti izin ${a.siswaName}`}
                          className="relative w-12 h-12 rounded-lg overflow-hidden border shrink-0 cursor-pointer"
                        >
                          <img
                            src={a.buktiIzinUrl}
                            alt={`Bukti izin ${a.siswaName}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      )}
                      <div>
                        <div className="text-[10px] pv-text-muted">Pulang</div>
                        <div className="font-mono font-bold pv-heading tabular-nums">
                          {a.jamPulang || '--:--'}
                        </div>
                        {typeof a.pulangJarakMeter === 'number' && (
                          <div className="text-[10px] font-mono pv-text-muted">
                            {a.pulangJarakMeter} m
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 ml-auto">
                      {masukMaps && (
                        <a
                          href={masukMaps}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg pv-surface border text-[11px] font-semibold pv-accent-text inline-flex items-center gap-1"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Maps Masuk</span>
                        </a>
                      )}
                      {pulangMaps && (
                        <a
                          href={pulangMaps}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg pv-surface border text-[11px] font-semibold pv-accent-text inline-flex items-center gap-1"
                        >
                          <Navigation className="w-3 h-3" />
                          <span>Maps Pulang</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {canVerify && a.verifikasiDudi === 'menunggu' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={verifyingId === a.id}
                        onClick={() => void handleVerifyRow(a, 'terverifikasi')}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg pv-btn-accent font-semibold whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        Verifikasi
                      </button>
                      <button
                        type="button"
                        disabled={verifyingId === a.id}
                        onClick={() => void handleVerifyRow(a, 'ditolak')}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-lg pv-btn-ghost font-medium whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        Tolak
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Tablet/Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
              <tr>
                <th className="py-3 px-4 font-semibold">Hari &amp; Tanggal</th>
                <th className="py-3 px-4 font-semibold">Siswa, DU/DI &amp; GPS</th>
                <th className="py-3 px-4 font-semibold">Masuk &amp; Swafoto</th>
                <th className="py-3 px-4 font-semibold">Pulang &amp; Bukti</th>
                <th className="py-3 px-4 font-semibold">Kehadiran</th>
                <th className="py-3 px-4 font-semibold">Verifikasi DU/DI</th>
                {canVerify && (
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                )}
              </tr>
            </thead>
            <tbody className="pv-divide">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={canVerify ? 7 : 6}
                    className="p-8 text-center pv-text-muted"
                  >
                    Belum ada catatan absensi hari kerja pada filter ini.
                  </td>
                </tr>
              ) : (
                filtered.map((a) => {
                  const masukMaps = buildSafeGoogleMapsUrl(a.masukLat, a.masukLng);
                  const pulangMaps = buildSafeGoogleMapsUrl(
                    a.pulangLat,
                    a.pulangLng
                  );
                  return (
                    <tr
                      key={a.id}
                      className="hover:bg-[var(--pv-surface-subtle)] transition-colors align-top"
                    >
                      <td className="py-3.5 px-4 font-mono tabular-nums pv-text-secondary whitespace-nowrap">
                        <div className="font-semibold pv-heading">
                          {formatHariTanggalID(a.tanggal)}
                        </div>
                        <div className="text-[11px] pv-text-muted">
                          {a.tanggal}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 min-w-[210px]">
                        <div className="font-semibold pv-heading">
                          {a.siswaName}
                        </div>
                        <div className="text-[11px] pv-text-muted">
                          {a.perusahaanName} · {a.catatanLokasi}
                        </div>
                        {a.alasanKetidakhadiran && (
                          <div className="mt-1 text-[11px] pv-text-secondary italic">
                            Alasan: {a.alasanKetidakhadiran}
                          </div>
                        )}
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {masukMaps && (
                            <a
                              href={masukMaps}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold pv-accent-text hover:underline"
                            >
                              <Navigation className="w-3 h-3" />
                              <span>
                                Maps Masuk
                                {typeof a.masukJarakMeter === 'number'
                                  ? ` (${a.masukJarakMeter}m)`
                                  : ''}
                              </span>
                            </a>
                          )}
                          {pulangMaps && (
                            <a
                              href={pulangMaps}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold pv-accent-text hover:underline"
                            >
                              <Navigation className="w-3 h-3" />
                              <span>
                                Maps Pulang
                                {typeof a.pulangJarakMeter === 'number'
                                  ? ` (${a.pulangJarakMeter}m)`
                                  : ''}
                              </span>
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          {isSafeImageDataUrl(a.fotoMasukUrl) ? (
                            <button
                              type="button"
                              onClick={() =>
                                openPhotoLightbox(
                                  a.fotoMasukUrl!,
                                  'Swafoto Masuk',
                                  a,
                                  a.masukLat,
                                  a.masukLng
                                )
                              }
                              title="Klik untuk memperbesar swafoto masuk"
                              className="relative w-11 h-11 rounded-lg overflow-hidden border shrink-0 cursor-pointer group"
                            >
                              <img
                                src={a.fotoMasukUrl}
                                alt={`Swafoto masuk ${a.siswaName}`}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute inset-0 bg-slate-950/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                <Eye className="w-3.5 h-3.5" />
                              </span>
                            </button>
                          ) : null}
                          <div className="font-mono tabular-nums pv-text-secondary">
                            <div className="font-semibold pv-heading">
                              {a.jamMasuk || '--:--'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          {isSafeImageDataUrl(a.fotoPulangUrl) && (
                            <button
                              type="button"
                              onClick={() =>
                                openPhotoLightbox(
                                  a.fotoPulangUrl!,
                                  'Swafoto Pulang',
                                  a,
                                  a.pulangLat,
                                  a.pulangLng
                                )
                              }
                              title="Klik untuk memperbesar swafoto pulang"
                              className="relative w-11 h-11 rounded-lg overflow-hidden border shrink-0 cursor-pointer group"
                            >
                              <img
                                src={a.fotoPulangUrl}
                                alt={`Swafoto pulang ${a.siswaName}`}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute inset-0 bg-slate-950/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                <Eye className="w-3.5 h-3.5" />
                              </span>
                            </button>
                          )}
                          {isSafeImageDataUrl(a.buktiIzinUrl) && (
                            <button
                              type="button"
                              onClick={() =>
                                openPhotoLightbox(
                                  a.buktiIzinUrl!,
                                  'Bukti Izin / Tugas Luar',
                                  a,
                                  a.masukLat,
                                  a.masukLng
                                )
                              }
                              title="Klik untuk melihat lampiran bukti izin"
                              className="relative w-11 h-11 rounded-lg overflow-hidden border shrink-0 cursor-pointer group"
                            >
                              <img
                                src={a.buktiIzinUrl}
                                alt={`Bukti izin ${a.siswaName}`}
                                className="w-full h-full object-cover"
                              />
                              <span className="absolute inset-0 bg-slate-950/35 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
                                <Eye className="w-3.5 h-3.5" />
                              </span>
                            </button>
                          )}
                          <div className="font-mono tabular-nums pv-text-secondary">
                            <div className="font-semibold pv-heading">
                              {a.jamPulang || '--:--'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-block px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${statusBadgeClass(
                            a.statusKehadiran
                          )}`}
                        >
                          {getStatusKehadiranLabel(a.statusKehadiran)}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`font-semibold capitalize ${
                            a.verifikasiDudi === 'terverifikasi'
                              ? 'pv-accent-text'
                              : a.verifikasiDudi === 'ditolak'
                                ? 'text-[var(--pv-danger-text)]'
                                : 'text-[var(--pv-warn-accent)]'
                          }`}
                        >
                          {a.verifikasiDudi}
                        </span>
                      </td>
                      {canVerify && (
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          {a.verifikasiDudi === 'menunggu' ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={verifyingId === a.id}
                                onClick={() =>
                                  void handleVerifyRow(a, 'terverifikasi')
                                }
                                className="px-3 py-1.5 rounded-lg pv-btn-accent font-semibold cursor-pointer disabled:opacity-60"
                              >
                                Verifikasi
                              </button>
                              <button
                                type="button"
                                disabled={verifyingId === a.id}
                                onClick={() => void handleVerifyRow(a, 'ditolak')}
                                className="px-3 py-1.5 rounded-lg pv-btn-ghost font-medium cursor-pointer disabled:opacity-60"
                              >
                                Tolak
                              </button>
                            </div>
                          ) : (
                            <span className="pv-text-muted">Selesai</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* PHOTO ZOOM LIGHTBOX MODAL */}
      {lightbox && isSafeImageDataUrl(lightbox.url) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="photo-lightbox-title"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
          onClick={() => setLightbox(null)}
        >
          <div
            className="w-full max-w-lg pv-surface-elevated border rounded-2xl overflow-hidden flex flex-col max-h-[92dvh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b pv-divider flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="photo-lightbox-title"
                  className="font-display text-sm sm:text-base font-bold pv-heading"
                >
                  {lightbox.title}
                </h3>
                <p className="text-[11px] pv-text-muted truncate">
                  {lightbox.subtitle}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Tutup pratinjau foto"
                className="p-2 rounded-xl pv-btn-ghost cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 bg-slate-950 flex items-center justify-center overflow-auto">
              <img
                src={lightbox.url}
                alt={lightbox.title}
                className="max-h-[65dvh] w-auto rounded-xl object-contain"
              />
            </div>

            <div className="px-5 py-3.5 border-t pv-divider flex flex-wrap items-center justify-between gap-2">
              {lightbox.mapsUrl ? (
                <a
                  href={lightbox.mapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold pv-accent-text inline-flex items-center gap-1.5"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Buka Titik GPS di Google Maps</span>
                </a>
              ) : (
                <span className="text-[11px] pv-text-muted">
                  Watermark lokasi &amp; waktu tersemat pada foto
                </span>
              )}
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer ml-auto"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// 3. REVIEW JURNAL HARIAN (+ Auto-Notifikasi Revisi)
interface ReviewJurnalViewProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  placements: PenempatanPKL[];
  jurnalList: JurnalHarian[];
}

export function ReviewJurnalView({
  actorUid,
  actorName,
  effectiveRole,
  placements,
  jurnalList,
}: ReviewJurnalViewProps) {
  const [filterReview, setFilterReview] = useState<
    'semua' | 'menunggu' | 'perlu_revisi' | 'disetujui'
  >('semua');
  const [searchTerm, setSearchTerm] = useState('');
  const [jurusanFilter, setJurusanFilter] = useState('semua');
  const [kelasFilter, setKelasFilter] = useState('semua');
  const [guruFilter, setGuruFilter] = useState('semua');
  const [perusahaanFilter, setPerusahaanFilter] = useState('semua');

  const activePlacement = placements[0] || null;
  const detectedJurusanItem = useMemo(
    () => matchJurusanKompetensi(activePlacement?.siswaJurusan),
    [activePlacement?.siswaJurusan]
  );

  const [judul, setJudul] = useState('');
  const [uraian, setUraian] = useState('');
  const [selectedJurusan, setSelectedJurusan] = useState<string>(
    detectedJurusanItem?.namaJurusan || ''
  );
  const [jurusanTouched, setJurusanTouched] = useState(false);
  const [selectedKompetensi, setSelectedKompetensi] = useState<string[]>([]);
  const [useManualKompetensi, setUseManualKompetensi] = useState(false);
  const [manualKompetensi, setManualKompetensi] = useState('');
  const [formError, setFormError] = useState('');
  const [tanggal, setTanggal] = useState(todayLocalISO());
  const [submitting, setSubmitting] = useState(false);

  // Student editing a draft or 'perlu_revisi' journal
  const [editingJurnal, setEditingJurnal] = useState<JurnalHarian | null>(null);

  // Mentor revision feedback input
  const [revisiTargetId, setRevisiTargetId] = useState<string | null>(null);
  const [catatanRevisi, setCatatanRevisi] = useState('');

  useEffect(() => {
    if (!editingJurnal && !jurusanTouched) {
      setSelectedJurusan(detectedJurusanItem?.namaJurusan || '');
    }
  }, [detectedJurusanItem, editingJurnal, jurusanTouched]);

  const placementById = useMemo(() => {
    const map = new Map<string, PenempatanPKL>();
    placements.forEach((p) => map.set(p.id, p));
    return map;
  }, [placements]);

  const availableKompetensi = useMemo(
    () => getKompetensiListForJurusan(selectedJurusan),
    [selectedJurusan]
  );

  const isStudentView = effectiveRole === 'siswa';
  const canReview =
    effectiveRole === 'guru' || effectiveRole === 'dudi' || effectiveRole === 'admin';
  const showGlobalFilters = effectiveRole === 'admin' || effectiveRole === 'guru';

  const historyFilterOptions = useMemo(() => {
    const jurSet = new Set<string>();
    const kelasSet = new Set<string>();
    const guruSet = new Set<string>();
    const dudiSet = new Set<string>();
    jurnalList.forEach((j) => {
      const p = placementById.get(j.penempatanId);
      const jur = (j.jurusan || p?.siswaJurusan || '').trim();
      const kelas = (p?.siswaKelas || '').trim();
      const guru = (j.guruName || p?.guruName || '').trim();
      const dudi = (j.perusahaanName || p?.perusahaanName || '').trim();
      if (jur) jurSet.add(jur);
      if (kelas) kelasSet.add(kelas);
      if (guru) guruSet.add(guru);
      if (dudi) dudiSet.add(dudi);
    });
    return {
      jurusan: Array.from(jurSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
      kelas: Array.from(kelasSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
      guru: Array.from(guruSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
      perusahaan: Array.from(dudiSet).sort((a, b) => a.localeCompare(b, 'id-ID')),
    };
  }, [jurnalList, placementById]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return jurnalList.filter((j) => {
      if (filterReview !== 'semua' && j.statusReview !== filterReview) return false;
      const p = placementById.get(j.penempatanId);
      const resolvedJur = (j.jurusan || p?.siswaJurusan || '').trim();
      const resolvedKelas = (p?.siswaKelas || '').trim();
      const resolvedGuru = (j.guruName || p?.guruName || '').trim();
      const resolvedDudi = (j.perusahaanName || p?.perusahaanName || '').trim();
      if (jurusanFilter !== 'semua' && resolvedJur !== jurusanFilter) return false;
      if (kelasFilter !== 'semua' && resolvedKelas !== kelasFilter) return false;
      if (guruFilter !== 'semua' && resolvedGuru !== guruFilter) return false;
      if (perusahaanFilter !== 'semua' && resolvedDudi !== perusahaanFilter) return false;
      if (!q) return true;
      const cpJoined = (j.capaianKompetensi || []).join(' ').toLowerCase();
      return (
        j.judulKegiatan.toLowerCase().includes(q) ||
        j.uraianKegiatan.toLowerCase().includes(q) ||
        j.siswaName.toLowerCase().includes(q) ||
        j.perusahaanName.toLowerCase().includes(q) ||
        j.kompetensi.toLowerCase().includes(q) ||
        resolvedJur.toLowerCase().includes(q) ||
        cpJoined.includes(q) ||
        (j.kompetensiManual || '').toLowerCase().includes(q)
      );
    });
  }, [
    jurnalList,
    filterReview,
    jurusanFilter,
    kelasFilter,
    guruFilter,
    perusahaanFilter,
    searchTerm,
    placementById,
  ]);

  const handleSelectJurusan = (nextJurusan: string) => {
    setJurusanTouched(true);
    setSelectedJurusan(nextJurusan);
    const validSet = new Set(getKompetensiListForJurusan(nextJurusan));
    setSelectedKompetensi((prev) => prev.filter((item) => validSet.has(item)));
    setFormError('');
  };

  const toggleKompetensiItem = (item: string) => {
    setFormError('');
    setSelectedKompetensi((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const resetFormFields = () => {
    setJudul('');
    setUraian('');
    setSelectedKompetensi([]);
    setUseManualKompetensi(false);
    setManualKompetensi('');
    setFormError('');
    setJurusanTouched(false);
    setSelectedJurusan(detectedJurusanItem?.namaJurusan || '');
  };

  const handleSubmitJurnal = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const manualTrimmed = useManualKompetensi ? manualKompetensi.trim() : '';

    if (useManualKompetensi && manualTrimmed.length < 2) {
      setFormError('Isi kompetensi manual minimal 2 karakter atau nonaktifkan opsi manual.');
      return;
    }

    const combinedItems = Array.from(
      new Set([
        ...selectedKompetensi.map((k) => k.trim()).filter(Boolean),
        ...(manualTrimmed ? [manualTrimmed] : []),
      ])
    );

    if (combinedItems.length === 0) {
      setFormError(
        'Pilih minimal 1 Capaian Pembelajaran / Kompetensi atau isi melalui opsi "Lainnya (Input Manual)".'
      );
      return;
    }

    if (!judul.trim() || !uraian.trim()) return;

    const resolvedJurusan =
      selectedJurusan.trim() || activePlacement?.siswaJurusan || '';
    const kompetensiSummary = combinedItems.join(', ');

    setSubmitting(true);
    try {
      if (editingJurnal) {
        await resubmitRevisedJurnal({
          jurnal: editingJurnal,
          actorUid,
          actorName,
          judulKegiatan: judul,
          uraianKegiatan: uraian,
          kompetensi: kompetensiSummary,
          jurusan: resolvedJurusan,
          capaianKompetensi: selectedKompetensi,
          kompetensiManual: manualTrimmed,
        });
        setEditingJurnal(null);
      } else if (activePlacement) {
        await createJurnalHarian({
          placement: activePlacement,
          actorUid,
          actorName,
          tanggal,
          judulKegiatan: judul,
          uraianKegiatan: uraian,
          kompetensi: kompetensiSummary,
          jurusan: resolvedJurusan,
          capaianKompetensi: selectedKompetensi,
          kompetensiManual: manualTrimmed,
        });
      }
      resetFormFields();
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartEditRevision = (j: JurnalHarian) => {
    setEditingJurnal(j);
    setJudul(j.judulKegiatan);
    setUraian(j.uraianKegiatan);
    setTanggal(j.tanggal);
    setFormError('');

    const rawJurusan = j.jurusan || placementById.get(j.penempatanId)?.siswaJurusan || '';
    const matched = matchJurusanKompetensi(rawJurusan);
    const resolvedJurusanName = matched ? matched.namaJurusan : '';
    setJurusanTouched(true);
    setSelectedJurusan(resolvedJurusanName);

    const presetSet = new Set(getKompetensiListForJurusan(resolvedJurusanName));
    const existingList =
      j.capaianKompetensi && j.capaianKompetensi.length > 0
        ? j.capaianKompetensi
        : j.kompetensi
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

    const matchedPresets = existingList.filter((item) => presetSet.has(item));
    const leftoverManual = existingList.filter((item) => !presetSet.has(item));
    const explicitManual = (j.kompetensiManual || '').trim();
    const combinedManual = explicitManual || leftoverManual.join(', ');

    setSelectedKompetensi(matchedPresets);
    setUseManualKompetensi(Boolean(combinedManual));
    setManualKompetensi(combinedManual);
  };

  const handleMentorReview = async (
    jurnal: JurnalHarian,
    statusReview: 'disetujui' | 'perlu_revisi',
    note: string
  ) => {
    const roleForReview: 'guru' | 'dudi' | 'admin' =
      effectiveRole === 'dudi' ? 'dudi' : effectiveRole === 'guru' ? 'guru' : 'admin';
    await reviewJurnalHarian({
      jurnal,
      actorUid,
      actorName,
      actorRole: roleForReview,
      statusReview,
      catatanRevisi: note,
    });
    setRevisiTargetId(null);
    setCatatanRevisi('');
  };

  const totalSelectedCount =
    selectedKompetensi.length + (useManualKompetensi && manualKompetensi.trim() ? 1 : 0);

  return (
    <div className="space-y-6">
      {isStudentView && activePlacement && (
        <form
          onSubmit={handleSubmitJurnal}
          className="pv-surface border rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold pv-heading">
                {editingJurnal
                  ? editingJurnal.statusReview === 'perlu_revisi'
                    ? 'Perbaiki Jurnal (Revisi Diminta Pembimbing)'
                    : 'Ubah Draf Jurnal Harian (Sebelum Disetujui)'
                  : 'Catat Jurnal Harian Baru'}
              </h2>
              <p className="text-xs pv-text-muted break-words">
                {activePlacement.perusahaanName} · Pembimbing: {activePlacement.guruName}
              </p>
            </div>
            {editingJurnal && (
              <button
                type="button"
                onClick={() => {
                  setEditingJurnal(null);
                  resetFormFields();
                }}
                className="min-h-[36px] text-xs font-medium pv-text-muted hover:text-[var(--pv-text-heading)] whitespace-nowrap cursor-pointer"
              >
                Batal Edit
              </button>
            )}
          </div>

          {editingJurnal && editingJurnal.catatanRevisi && (
            <div className="p-3 rounded-xl pv-warn-box border text-xs">
              Catatan Pembimbing: {editingJurnal.catatanRevisi}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Judul Aktivitas Harian
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
                placeholder="Contoh: Pemeriksaan & Kalibrasi Sistem Rem ABS"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Tanggal
              </label>
              <input
                type="date"
                required
                disabled={Boolean(editingJurnal)}
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono rounded-xl pv-input border"
              />
            </div>
          </div>

          {/* Jurusan Filter & Multi-Select Capaian Pembelajaran / Kompetensi */}
          <div className="rounded-xl pv-surface-subtle border p-4 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="min-w-0">
                <label
                  htmlFor="jurnal-jurusan-select"
                  className="text-xs font-semibold pv-heading flex items-center gap-1.5"
                >
                  <GraduationCap className="w-4 h-4 pv-accent-text shrink-0" />
                  <span>Jurusan / Konsentrasi Keahlian</span>
                </label>
                <p className="text-[11px] pv-text-muted mt-0.5">
                  {detectedJurusanItem && !jurusanTouched
                    ? `Terdeteksi otomatis dari profil siswa (${activePlacement.siswaJurusan}) — dapat disesuaikan bila perlu.`
                    : 'Pilih jurusan untuk menampilkan daftar Capaian Pembelajaran (CP) / Kompetensi standar industri.'}
                </p>
              </div>
              <div className="text-[11px] font-mono tabular-nums font-semibold pv-accent-text shrink-0">
                {totalSelectedCount} kompetensi dipilih
              </div>
            </div>

            <select
              id="jurnal-jurusan-select"
              value={selectedJurusan}
              onChange={(e) => handleSelectJurusan(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 text-xs sm:text-sm font-medium rounded-xl pv-input border"
            >
              <option value="">-- Pilih Jurusan / Konsentrasi Keahlian --</option>
              {JURUSAN_KOMPETENSI_PKL.map((jur) => (
                <option key={jur.id} value={jur.namaJurusan}>
                  {jur.namaJurusan}
                </option>
              ))}
            </select>

            <div className="space-y-2">
              <div className="text-xs font-medium pv-text-secondary">
                Pilih Capaian Pembelajaran (CP) / Kompetensi yang Dikerjakan (boleh lebih dari 1)
              </div>

              {availableKompetensi.length === 0 ? (
                <div className="p-3 rounded-xl pv-surface border text-xs pv-text-muted">
                  Pilih Jurusan Keahlian pada dropdown di atas terlebih dahulu, atau gunakan opsi{' '}
                  <span className="font-semibold pv-text">Lainnya (Input Manual)</span> di bawah ini.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {availableKompetensi.map((item) => {
                    const checked = selectedKompetensi.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleKompetensiItem(item)}
                        className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-left text-xs font-medium flex items-center gap-2.5 transition-colors cursor-pointer ${
                          checked
                            ? 'pv-btn-primary border-transparent shadow-xs'
                            : 'pv-surface pv-text hover:bg-[var(--pv-surface-hover)]'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded-sm border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'border-white/70 bg-white/20 text-[var(--pv-on-primary)]'
                              : 'border-[var(--pv-border-strong)] bg-transparent'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span className="leading-snug break-words">{item}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Opsi Input Manual */}
              <div className="pt-1">
                <button
                  type="button"
                  aria-pressed={useManualKompetensi}
                  onClick={() => {
                    setFormError('');
                    setUseManualKompetensi((prev) => !prev);
                  }}
                  className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
                    useManualKompetensi
                      ? 'pv-accent-soft border-[var(--pv-accent-text)]'
                      : 'pv-surface pv-text-secondary hover:text-[var(--pv-text-heading)]'
                  }`}
                >
                  <PenLine className="w-3.5 h-3.5 shrink-0" />
                  <span>Lainnya (Input Manual)</span>
                </button>
              </div>

              {useManualKompetensi && (
                <div className="pt-1 space-y-1">
                  <label
                    htmlFor="jurnal-manual-kompetensi"
                    className="block text-[11px] font-medium pv-text-secondary"
                  >
                    Tuliskan Kompetensi / Kegiatan Spesifik Lainnya
                  </label>
                  <input
                    id="jurnal-manual-kompetensi"
                    type="text"
                    maxLength={160}
                    value={manualKompetensi}
                    onChange={(e) => {
                      setFormError('');
                      setManualKompetensi(e.target.value);
                    }}
                    placeholder="Contoh: Kalibrasi Sensor Ultrasonik pada Lini Produksi B"
                    className="w-full min-h-[44px] px-3.5 py-2 text-sm rounded-xl pv-input border"
                  />
                </div>
              )}
            </div>

            {formError && (
              <div className="p-3 rounded-xl pv-danger-box border text-xs font-medium">
                {formError}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium pv-text-secondary mb-1">
              Uraian Langkah Kerja &amp; Hasil
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={uraian}
              onChange={(e) => setUraian(e.target.value)}
              placeholder="Tuliskan kegiatan teknis yang dilakukan hari ini secara jelas..."
              className="w-full px-3.5 py-2.5 text-sm rounded-xl pv-input border"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[46px] px-5 py-2.5 rounded-xl pv-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            {submitting
              ? 'Menyimpan...'
              : editingJurnal
                ? 'Kirim Ulang Hasil Revisi'
                : 'Kirim Jurnal Harian'}
          </button>
        </form>
      )}

      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b pv-divider space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold pv-heading">
                Riwayat &amp; Review Jurnal Harian PKL
              </h2>
              <p className="text-xs pv-text-muted break-words">
                Menampilkan jurusan, capaian kompetensi pilihan maupun manual, serta status review pembimbing
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 pv-surface-subtle border rounded-xl w-full sm:w-auto">
              {(
                [
                  { id: 'semua', label: 'Semua' },
                  { id: 'menunggu', label: 'Menunggu' },
                  { id: 'perlu_revisi', label: 'Perlu Revisi' },
                  { id: 'disetujui', label: 'Disetujui' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilterReview(f.id)}
                  className={`min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap cursor-pointer ${
                    filterReview === f.id
                      ? 'pv-btn-primary shadow-xs'
                      : 'pv-text-secondary hover:text-[var(--pv-text-heading)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="relative flex-1 w-full sm:max-w-sm">
                <Search className="w-4 h-4 pv-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari siswa, judul kegiatan, jurusan, kompetensi..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-2 text-xs rounded-xl pv-input border"
                />
              </div>

              {historyFilterOptions.jurusan.length > 0 && (
                <select
                  value={jurusanFilter}
                  onChange={(e) => setJurusanFilter(e.target.value)}
                  aria-label="Filter jurusan pada riwayat jurnal"
                  className="w-full sm:w-auto min-h-[40px] px-3 py-2 text-xs font-medium pv-input border rounded-xl"
                >
                  <option value="semua">Semua Jurusan</option>
                  {historyFilterOptions.jurusan.map((jur) => (
                    <option key={jur} value={jur}>
                      {jur}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {showGlobalFilters && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={kelasFilter}
                  onChange={(e) => setKelasFilter(e.target.value)}
                  aria-label="Filter kelas pada riwayat jurnal"
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium pv-input border rounded-xl"
                >
                  <option value="semua">Semua Kelas</option>
                  {historyFilterOptions.kelas.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
                <select
                  value={guruFilter}
                  onChange={(e) => setGuruFilter(e.target.value)}
                  aria-label="Filter guru pembimbing pada riwayat jurnal"
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium pv-input border rounded-xl"
                >
                  <option value="semua">Semua Guru Pembimbing</option>
                  {historyFilterOptions.guru.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <select
                  value={perusahaanFilter}
                  onChange={(e) => setPerusahaanFilter(e.target.value)}
                  aria-label="Filter mitra perusahaan pada riwayat jurnal"
                  className="min-h-[38px] px-3 py-1.5 text-xs font-medium pv-input border rounded-xl"
                >
                  <option value="semua">Semua Mitra DU/DI</option>
                  {historyFilterOptions.perusahaan.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        <div className="pv-divide">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs pv-text-muted">
              Belum ada jurnal yang sesuai filter saat ini.
            </div>
          ) : (
            filtered.map((j) => {
              const isRevisi = j.statusReview === 'perlu_revisi';
              const isApproved = j.statusReview === 'disetujui';
              const resolvedJurusan = (
                j.jurusan ||
                placementById.get(j.penempatanId)?.siswaJurusan ||
                ''
              ).trim();
              const manualLabel = (j.kompetensiManual || '').trim();
              const presetBadges =
                j.capaianKompetensi && j.capaianKompetensi.length > 0
                  ? j.capaianKompetensi
                  : j.kompetensi
                      .split(',')
                      .map((s) => s.trim())
                      .filter((s) => Boolean(s) && s !== manualLabel);

              return (
                <div key={j.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs pv-text-muted">
                        <span className="font-mono tabular-nums">{j.tanggal}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold pv-text break-words">{j.siswaName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="break-words">{j.perusahaanName}</span>
                        {resolvedJurusan && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium pv-heading break-words">
                              {resolvedJurusan}
                            </span>
                          </>
                        )}
                      </div>

                      <h3 className="mt-1.5 font-display text-base font-bold pv-heading break-words">
                        {j.judulKegiatan}
                      </h3>
                      <p className="mt-1.5 text-sm pv-text-secondary leading-relaxed break-words">
                        {j.uraianKegiatan}
                      </p>

                      {(presetBadges.length > 0 || manualLabel) && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                          {presetBadges.map((cp) => (
                            <span
                              key={cp}
                              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium pv-surface-subtle border pv-text break-words"
                            >
                              {cp}
                            </span>
                          ))}
                          {manualLabel && (
                            <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium pv-accent-soft border border-[var(--pv-accent-text)]/30 break-words">
                              <PenLine className="w-3 h-3 shrink-0" />
                              <span>Manual: {manualLabel}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 text-xs font-semibold">
                      {isApproved ? (
                        <span className="pv-accent-text inline-flex items-center gap-1 whitespace-nowrap">
                          <CheckCircle2 className="w-4 h-4" />
                          Disetujui
                        </span>
                      ) : isRevisi ? (
                        <span className="text-[var(--pv-warn-accent)] inline-flex items-center gap-1 whitespace-nowrap">
                          <FileWarning className="w-4 h-4" />
                          Perlu Revisi
                        </span>
                      ) : (
                        <span className="text-[var(--pv-info-text)] inline-flex items-center gap-1 whitespace-nowrap">
                          <BookOpenCheck className="w-4 h-4" />
                          Menunggu Review
                        </span>
                      )}
                    </div>
                  </div>

                  {j.catatanRevisi && (
                    <div className="p-3 rounded-xl pv-warn-box border text-xs break-words">
                      <span className="font-semibold">Catatan Revisi:</span> {j.catatanRevisi}
                    </div>
                  )}

                  {isStudentView && !isApproved && (
                    <div>
                      <button
                        type="button"
                        onClick={() => handleStartEditRevision(j)}
                        className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                          isRevisi
                            ? 'bg-amber-700 hover:bg-amber-800 text-white'
                            : 'pv-btn-ghost border'
                        }`}
                      >
                        {isRevisi ? 'Perbaiki & Kirim Ulang Jurnal' : 'Ubah Draf Jurnal'}
                      </button>
                    </div>
                  )}

                  {canReview && !isApproved && (
                    <div className="pt-1">
                      {revisiTargetId === j.id ? (
                        <div className="space-y-2 max-w-xl">
                          <input
                            type="text"
                            value={catatanRevisi}
                            onChange={(e) => setCatatanRevisi(e.target.value)}
                            placeholder="Tuliskan instruksi revisi untuk siswa..."
                            className="w-full min-h-[40px] px-3.5 py-2 text-xs rounded-xl pv-input border"
                          />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={!catatanRevisi.trim()}
                              onClick={() =>
                                handleMentorReview(j, 'perlu_revisi', catatanRevisi.trim())
                              }
                              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold disabled:opacity-50 whitespace-nowrap cursor-pointer"
                            >
                              Kirim Revisi &amp; Notifikasi Otomatis
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setRevisiTargetId(null);
                                setCatatanRevisi('');
                              }}
                              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs whitespace-nowrap cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleMentorReview(j, 'disetujui', '')}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-xl pv-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Setujui Jurnal
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRevisiTargetId(j.id);
                              setCatatanRevisi(j.catatanRevisi || '');
                            }}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-xl border pv-warn-box text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            Minta Revisi
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

// 4. CATATAN KUNJUNGAN / MONITORING LAPANGAN
interface KunjunganLapanganViewProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  placements: PenempatanPKL[];
  kunjunganList: KunjunganLapangan[];
}

export function KunjunganLapanganView({
  actorUid,
  actorName,
  effectiveRole,
  placements,
  kunjunganList,
}: KunjunganLapanganViewProps) {
  const canCreate = effectiveRole === 'guru' || effectiveRole === 'admin';
  const canUpdateFollowUp =
    effectiveRole === 'guru' || effectiveRole === 'dudi' || effectiveRole === 'admin';

  const [placementId, setPlacementId] = useState(placements[0]?.id || '');
  const [tanggalKunjungan, setTanggalKunjungan] = useState(todayLocalISO());
  const [metode, setMetode] = useState<'luring' | 'daring'>('luring');
  const [temuan, setTemuan] = useState('');
  const [rekomendasi, setRekomendasi] = useState('');
  const [beritaAcara, setBeritaAcara] = useState('');
  const [fotoBuktiUrl, setFotoBuktiUrl] = useState('');
  const [fotoError, setFotoError] = useState('');
  const [saving, setSaving] = useState(false);

  // Inline berita acara / foto edit for existing kunjungan
  const [editingKunjunganId, setEditingKunjunganId] = useState<string | null>(null);
  const [editBeritaAcara, setEditBeritaAcara] = useState('');
  const [editFotoBuktiUrl, setEditFotoBuktiUrl] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const activePlacementId = placements.some((p) => p.id === placementId)
    ? placementId
    : placements[0]?.id || '';

  const compliance = useMemo(() => {
    const visitedIds = new Set(kunjunganList.map((k) => k.penempatanId));
    const visited = placements.filter((p) => visitedIds.has(p.id));
    const unvisited = placements.filter((p) => !visitedIds.has(p.id));
    const pct = placements.length > 0 ? Math.round((visited.length / placements.length) * 100) : 0;
    return { visited, unvisited, pct };
  }, [placements, kunjunganList]);

  const handlePhotoUpload = async (
    file: File | undefined,
    onDone: (dataUrl: string) => void
  ) => {
    if (!file) return;
    setFotoError('');
    try {
      const compressed = await compressImageAssetToDataUrl(file, {
        maxWidth: 640,
        maxBytes: 85 * 1024,
      });
      onDone(compressed.dataUrl);
    } catch (err) {
      setFotoError(err instanceof Error ? err.message : 'Gagal memproses foto bukti kunjungan.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = placements.find((p) => p.id === activePlacementId);
    if (!target || !temuan.trim()) return;
    setSaving(true);
    try {
      await createKunjunganLapangan({
        placement: target,
        actorUid,
        actorName,
        tanggalKunjungan,
        metode,
        ringkasanTemuan: temuan,
        rekomendasi,
        statusTindakLanjut: 'tercatat',
        fotoBuktiUrl,
        beritaAcara,
      });
      setTemuan('');
      setRekomendasi('');
      setBeritaAcara('');
      setFotoBuktiUrl('');
      setFotoError('');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBeritaAcara = async (k: KunjunganLapangan) => {
    if (savingEdit) return;
    setSavingEdit(true);
    try {
      await updateKunjunganLapangan(k.id, {
        actorUid,
        rekomendasi: k.rekomendasi,
        statusTindakLanjut: k.statusTindakLanjut,
        beritaAcara: editBeritaAcara,
        fotoBuktiUrl: editFotoBuktiUrl,
      });
      setEditingKunjunganId(null);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Rekap Kepatuhan Monitoring & Kunjungan Guru */}
      <div className="pv-surface border rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-bold pv-heading">
              Rekap Kepatuhan Kunjungan &amp; Monitoring Guru
            </h2>
            <p className="text-xs pv-text-muted mt-0.5">
              Cakupan penempatan yang sudah memiliki laporan kunjungan / koordinasi pembimbingan.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="font-mono text-lg font-bold pv-accent-text tabular-nums">
                {compliance.visited.length} / {placements.length}
              </div>
              <div className="text-[11px] pv-text-muted font-mono tabular-nums">
                {compliance.pct}% tercakup · {kunjunganList.length} laporan
              </div>
            </div>
          </div>
        </div>
        {compliance.unvisited.length > 0 && (
          <div className="p-3 rounded-xl pv-warn-box border text-xs">
            <span className="font-semibold">
              {compliance.unvisited.length} penempatan belum memiliki catatan kunjungan:
            </span>{' '}
            {compliance.unvisited
              .slice(0, 5)
              .map((p) => `${p.siswaName} (${p.perusahaanName})`)
              .join(', ')}
            {compliance.unvisited.length > 5 ? ` +${compliance.unvisited.length - 5} lainnya` : ''}
          </div>
        )}
      </div>

      {canCreate && placements.length > 0 && (
        <form
          onSubmit={handleSubmit}
          className="pv-surface border rounded-2xl p-5 space-y-4"
        >
          <h2 className="font-display text-base font-bold pv-heading">
            Catat Kunjungan / Monitoring Lapangan
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Penempatan Siswa &amp; DUDI
              </label>
              <select
                value={activePlacementId}
                onChange={(e) => setPlacementId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-xs rounded-xl pv-input border"
              >
                {placements.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.siswaName} — {p.perusahaanName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Tanggal Monitoring
              </label>
              <input
                type="date"
                required
                value={tanggalKunjungan}
                onChange={(e) => setTanggalKunjungan(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-xs font-mono rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Metode Pelaksanaan
              </label>
              <select
                value={metode}
                onChange={(e) => setMetode(e.target.value as 'luring' | 'daring')}
                className="w-full min-h-[42px] px-3 py-2 text-xs rounded-xl pv-input border"
              >
                <option value="luring">Luring (Kunjungan Lokasi)</option>
                <option value="daring">Daring (Koordinasi Jarak Jauh)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Ringkasan Temuan Lapangan
              </label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={temuan}
                onChange={(e) => setTemuan(e.target.value)}
                placeholder="Hasil observasi lingkungan kerja, kedisiplinan, dan kesesuaian tugas..."
                className="w-full px-3.5 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Rekomendasi / Tindak Lanjut
              </label>
              <textarea
                rows={3}
                value={rekomendasi}
                onChange={(e) => setRekomendasi(e.target.value)}
                placeholder="Arahan perbaikan atau target kompetensi berikutnya..."
                className="w-full px-3.5 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
            <div>
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Berita Acara Kunjungan (Opsional)
              </label>
              <textarea
                rows={2}
                value={beritaAcara}
                onChange={(e) => setBeritaAcara(e.target.value)}
                placeholder="Ringkasan berita acara pertemuan dengan PIC/pembimbing industri..."
                className="w-full px-3.5 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-medium pv-text-secondary">
                Bukti Foto Kunjungan (Otomatis Dikompresi)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[38px] px-3 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Camera className="w-3.5 h-3.5 pv-accent-text" />
                  <span>Unggah Foto Bukti</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      void handlePhotoUpload(f, setFotoBuktiUrl);
                    }}
                  />
                </label>
                {isSafeImageDataUrl(fotoBuktiUrl) && (
                  <button
                    type="button"
                    onClick={() => setFotoBuktiUrl('')}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg pv-btn-ghost text-[11px] text-[var(--pv-danger-text)] cursor-pointer"
                  >
                    Hapus Foto
                  </button>
                )}
              </div>
              {isSafeImageDataUrl(fotoBuktiUrl) && (
                <img
                  src={fotoBuktiUrl}
                  alt="Pratinjau bukti kunjungan"
                  className="w-32 h-20 object-cover rounded-xl border"
                />
              )}
              {fotoError && <p className="text-[11px] text-[var(--pv-danger-text)]">{fotoError}</p>}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {saving ? 'Menyimpan...' : 'Simpan Catatan Kunjungan'}
          </button>
        </form>
      )}

      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b pv-divider">
          <h3 className="font-display text-base font-bold pv-heading">
            Arsip Catatan Kunjungan &amp; Monitoring Lapangan
          </h3>
        </div>
        <div className="pv-divide">
          {kunjunganList.length === 0 ? (
            <div className="p-8 text-center text-xs pv-text-muted">
              Belum ada catatan kunjungan lapangan.
            </div>
          ) : (
            kunjunganList.map((k) => {
              const isEditingThis = editingKunjunganId === k.id;
              return (
                <div key={k.id} className="p-4 sm:p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs pv-text-muted min-w-0 flex-1">
                      <MapPin className="w-3.5 h-3.5 pv-accent-text shrink-0" />
                      <span className="font-mono">{k.tanggalKunjungan}</span>
                      <span aria-hidden="true">·</span>
                      <span className="uppercase font-semibold pv-heading">{k.metode}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold pv-heading break-words">{k.siswaName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="break-words">{k.perusahaanName}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canUpdateFollowUp && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isEditingThis) {
                              setEditingKunjunganId(null);
                            } else {
                              setEditingKunjunganId(k.id);
                              setEditBeritaAcara(k.beritaAcara || '');
                              setEditFotoBuktiUrl(k.fotoBuktiUrl || '');
                            }
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg pv-btn-ghost text-[11px] font-semibold cursor-pointer"
                        >
                          {isEditingThis ? 'Tutup Edit' : 'Berita Acara & Foto'}
                        </button>
                      )}
                      {canUpdateFollowUp ? (
                        <select
                          value={k.statusTindakLanjut}
                          onChange={(e) =>
                            updateKunjunganLapangan(k.id, {
                              actorUid,
                              rekomendasi: k.rekomendasi,
                              statusTindakLanjut: e.target.value as
                                | 'tercatat'
                                | 'ditindaklanjuti'
                                | 'selesai',
                            })
                          }
                          className="min-h-[38px] px-2.5 py-1 rounded-lg pv-input border text-xs font-semibold shrink-0"
                        >
                          <option value="tercatat">Tercatat</option>
                          <option value="ditindaklanjuti">Ditindaklanjuti</option>
                          <option value="selesai">Selesai</option>
                        </select>
                      ) : (
                        <span className="text-xs font-semibold capitalize pv-accent-text shrink-0">
                          {k.statusTindakLanjut}
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-sm pv-text break-words">{k.ringkasanTemuan}</p>
                  {k.rekomendasi && (
                    <p className="text-xs pv-text-secondary pv-surface-subtle p-3 rounded-xl border break-words">
                      <span className="font-semibold pv-heading">Rekomendasi:</span>{' '}
                      {k.rekomendasi}
                    </p>
                  )}
                  {(k.beritaAcara || isSafeImageDataUrl(k.fotoBuktiUrl)) && !isEditingThis && (
                    <div className="flex flex-wrap items-start gap-3 pv-surface-subtle p-3 rounded-xl border">
                      {isSafeImageDataUrl(k.fotoBuktiUrl) && (
                        <img
                          src={k.fotoBuktiUrl}
                          alt={`Bukti kunjungan ${k.siswaName}`}
                          className="w-28 h-20 object-cover rounded-lg border shrink-0"
                        />
                      )}
                      {k.beritaAcara && (
                        <div className="text-xs pv-text-secondary flex-1 min-w-[200px] break-words">
                          <span className="font-semibold pv-heading block mb-0.5">
                            Berita Acara Monitoring:
                          </span>
                          {k.beritaAcara}
                        </div>
                      )}
                    </div>
                  )}

                  {isEditingThis && (
                    <div className="p-3.5 rounded-xl pv-surface-subtle border space-y-3">
                      <div>
                        <label className="block text-[11px] font-medium pv-text-secondary mb-1">
                          Berita Acara Kunjungan
                        </label>
                        <textarea
                          rows={2}
                          value={editBeritaAcara}
                          onChange={(e) => setEditBeritaAcara(e.target.value)}
                          placeholder="Catatan berita acara hasil monitoring..."
                          className="w-full px-3 py-2 text-xs rounded-xl pv-input border"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="min-h-[36px] px-3 py-1.5 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                            <Camera className="w-3.5 h-3.5 pv-accent-text" />
                            <span>Ganti / Unggah Foto</span>
                            <input
                              type="file"
                              accept="image/*"
                              className="sr-only"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                void handlePhotoUpload(f, setEditFotoBuktiUrl);
                              }}
                            />
                          </label>
                          {isSafeImageDataUrl(editFotoBuktiUrl) && (
                            <img
                              src={editFotoBuktiUrl}
                              alt="Pratinjau foto"
                              className="w-16 h-11 object-cover rounded-lg border"
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={savingEdit}
                          onClick={() => void handleSaveBeritaAcara(k)}
                          className="min-h-[36px] px-4 py-1.5 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {savingEdit ? 'Menyimpan...' : 'Simpan Berita Acara'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

// 5. PENILAIAN PKL
interface PenilaianPklViewProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  placements: PenempatanPKL[];
  penilaianList: PenilaianPKL[];
  pklSettings?: PklSettings;
}

export function PenilaianPklView({
  actorUid,
  actorName,
  effectiveRole,
  placements,
  penilaianList,
  pklSettings = DEFAULT_PKL_SETTINGS,
}: PenilaianPklViewProps) {
  const canGrade = effectiveRole === 'guru' || effectiveRole === 'dudi' || effectiveRole === 'admin';
  const [selectedPlacementId, setSelectedPlacementId] = useState(placements[0]?.id || '');

  const activePlacement =
    placements.find((p) => p.id === selectedPlacementId) || placements[0] || null;
  const existingEval = penilaianList.find(
    (n) => n.penempatanId === activePlacement?.id
  );

  const [disiplin, setDisiplin] = useState(existingEval?.nilaiDisiplin ?? 88);
  const [kompetensi, setKompetensi] = useState(existingEval?.nilaiKompetensi ?? 88);
  const [kerjasama, setKerjasama] = useState(existingEval?.nilaiKerjasama ?? 88);
  const [inisiatif, setInisiatif] = useState(existingEval?.nilaiInisiatif ?? 85);
  const [laporan, setLaporan] = useState(existingEval?.nilaiLaporan ?? 86);
  const [catatan, setCatatan] = useState(existingEval?.catatanPenilai ?? '');
  const [statusFinal, setStatusFinal] = useState<'draft' | 'final'>(
    existingEval?.statusFinal ?? 'draft'
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (existingEval) {
      setDisiplin(existingEval.nilaiDisiplin);
      setKompetensi(existingEval.nilaiKompetensi);
      setKerjasama(existingEval.nilaiKerjasama);
      setInisiatif(existingEval.nilaiInisiatif);
      setLaporan(existingEval.nilaiLaporan);
      setCatatan(existingEval.catatanPenilai);
      setStatusFinal(existingEval.statusFinal);
    } else {
      setDisiplin(88);
      setKompetensi(88);
      setKerjasama(88);
      setInisiatif(85);
      setLaporan(86);
      setCatatan('');
      setStatusFinal('draft');
    }
  }, [activePlacement?.id, existingEval?.id, existingEval?.updatedAt]);

  const handleSelectPlacement = (id: string) => {
    setSelectedPlacementId(id);
  };

  const aspekWeights = pklSettings.aspekNilai || DEFAULT_ASPEK_NILAI;
  const totalWeight =
    aspekWeights.disiplin +
    aspekWeights.kompetensi +
    aspekWeights.kerjasama +
    aspekWeights.inisiatif +
    aspekWeights.laporan;
  const previewAvg =
    totalWeight > 0
      ? Number(
          (
            (disiplin * aspekWeights.disiplin +
              kompetensi * aspekWeights.kompetensi +
              kerjasama * aspekWeights.kerjasama +
              inisiatif * aspekWeights.inisiatif +
              laporan * aspekWeights.laporan) /
            totalWeight
          ).toFixed(1)
        )
      : Number(((disiplin + kompetensi + kerjasama + inisiatif + laporan) / 5).toFixed(1));
  const previewPredikat = computePredikat(previewAvg);
  const locked =
    existingEval?.statusFinal === 'final' && effectiveRole !== 'admin';
  const lockIndustryScores =
    locked || (Boolean(existingEval) && effectiveRole === 'guru');
  const lockLaporanScore =
    locked || (Boolean(existingEval) && effectiveRole === 'dudi');

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlacement || locked) return;
    setSaving(true);
    try {
      await upsertPenilaianPKL({
        existingId: existingEval?.id,
        placement: activePlacement,
        actorUid,
        actorName,
        actorRole: effectiveRole,
        nilaiDisiplin: lockIndustryScores && existingEval ? existingEval.nilaiDisiplin : disiplin,
        nilaiKompetensi: lockIndustryScores && existingEval ? existingEval.nilaiKompetensi : kompetensi,
        nilaiKerjasama: lockIndustryScores && existingEval ? existingEval.nilaiKerjasama : kerjasama,
        nilaiInisiatif: lockIndustryScores && existingEval ? existingEval.nilaiInisiatif : inisiatif,
        nilaiLaporan: lockLaporanScore && existingEval ? existingEval.nilaiLaporan : laporan,
        catatanPenilai: catatan,
        statusFinal,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {canGrade && activePlacement && (
        <form
          onSubmit={handleSave}
          className="pv-surface border rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-bold pv-heading">
                  Instrumen Penilaian PKL
                </h2>
                <span className="px-2 py-0.5 rounded-lg pv-surface-subtle border font-mono text-[11px] pv-text-secondary">
                  Bobot DU/DI {pklSettings.bobotDudi}% · Sekolah {pklSettings.bobotSekolah}% · KKM{' '}
                  {pklSettings.nilaiKkm}
                </span>
              </div>
              <p className="text-xs pv-text-muted break-words mt-0.5">
                {effectiveRole === 'guru' && existingEval
                  ? 'Guru Pembimbing mengisi Nilai Laporan & catatan; 4 aspek industri dikunci untuk Pembimbing DU/DI.'
                  : effectiveRole === 'dudi' && existingEval
                    ? 'Pembimbing DU/DI mengisi 4 aspek industri; Nilai Laporan dikunci untuk Guru Pembimbing.'
                    : `Aspek bobot aktif: Disiplin ${aspekWeights.disiplin}%, Kompetensi ${aspekWeights.kompetensi}%, Kerjasama ${aspekWeights.kerjasama}%, Inisiatif ${aspekWeights.inisiatif}%, Laporan ${aspekWeights.laporan}%`}
              </p>
            </div>
            <select
              value={activePlacement.id}
              onChange={(e) => handleSelectPlacement(e.target.value)}
              className="w-full sm:w-auto max-w-full min-h-[40px] px-3.5 py-2 text-xs font-medium rounded-xl pv-input border"
            >
              {placements.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.siswaName} — {p.perusahaanName}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-3">
            {[
              { label: 'Disiplin', val: disiplin, set: setDisiplin, isDisabled: lockIndustryScores },
              { label: 'Kompetensi', val: kompetensi, set: setKompetensi, isDisabled: lockIndustryScores },
              { label: 'Kerjasama', val: kerjasama, set: setKerjasama, isDisabled: lockIndustryScores },
              { label: 'Inisiatif', val: inisiatif, set: setInisiatif, isDisabled: lockIndustryScores },
              { label: 'Laporan PKL', val: laporan, set: setLaporan, isDisabled: lockLaporanScore },
            ].map((item) => (
              <div key={item.label} className="min-w-0">
                <label className="block text-xs font-medium pv-text-secondary mb-1 truncate">
                  {item.label} (0–100)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  disabled={item.isDisabled}
                  value={item.val}
                  onChange={(e) =>
                    item.set(Math.min(100, Math.max(0, Number(e.target.value) || 0)))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono tabular-nums rounded-xl pv-input border disabled:opacity-60"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium pv-text-secondary mb-1">
                Catatan Evaluasi Penilai
              </label>
              <textarea
                rows={2}
                disabled={locked}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Catatan penguatan kompetensi atau etika kerja..."
                className="w-full px-3.5 py-2 text-xs rounded-xl pv-input border"
              />
            </div>
            <div className="p-4 rounded-xl pv-surface-subtle border flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs pv-text-muted">Nilai Akhir</div>
                <div className="font-mono text-2xl font-bold pv-heading tabular-nums">
                  {previewAvg}
                </div>
                <div className="text-xs font-semibold pv-accent-text">
                  {previewPredikat}
                </div>
              </div>
              <div>
                <label className="block text-[11px] pv-text-muted mb-1">Status</label>
                <select
                  disabled={locked}
                  value={statusFinal}
                  onChange={(e) => setStatusFinal(e.target.value as 'draft' | 'final')}
                  className="min-h-[38px] px-2.5 py-1.5 rounded-lg pv-input border text-xs font-semibold"
                >
                  <option value="draft">Draft</option>
                  <option value="final">Final (Kunci)</option>
                </select>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            {locked ? (
              <span className="text-xs text-[var(--pv-warn-accent)] font-medium flex items-center gap-1.5 break-words">
                <Lock className="w-3.5 h-3.5 shrink-0" />
                <span>Nilai telah difinalisasi. Hubungi Admin Sekolah untuk perubahan.</span>
              </span>
            ) : (
              <span className="text-xs pv-text-muted break-words">
                Menyimpan penilaian baru otomatis mengirim notifikasi ke siswa.
              </span>
            )}
            <button
              type="submit"
              disabled={locked || saving}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-xl pv-btn-primary text-xs font-semibold disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Penilaian'}
            </button>
          </div>
        </form>
      )}

      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b pv-divider flex items-center gap-2">
          <ClipboardCheck className="w-4 h-4 pv-accent-text shrink-0" />
          <h3 className="font-display text-base font-bold pv-heading">
            Daftar Nilai PKL
          </h3>
        </div>

        {/* Compact Mobile Card Layout (< md) */}
        <div className="md:hidden pv-divide">
          {penilaianList.length === 0 ? (
            <div className="p-6 text-center text-xs pv-text-muted">
              Belum ada nilai PKL yang tercatat.
            </div>
          ) : (
            penilaianList.map((n) => (
              <div key={n.id} className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold pv-heading break-words">{n.siswaName}</div>
                    <div className="text-[11px] pv-text-muted break-words">{n.perusahaanName}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-lg font-bold pv-heading tabular-nums">
                      {n.nilaiAkhir}
                    </div>
                    <div className="text-[11px] font-semibold pv-accent-text">
                      {n.predikat} ({n.statusFinal})
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-1.5 pt-1 text-center pv-surface-subtle border rounded-xl p-2">
                  {[
                    { k: 'Disiplin', v: n.nilaiDisiplin },
                    { k: 'Komp', v: n.nilaiKompetensi },
                    { k: 'Kerja', v: n.nilaiKerjasama },
                    { k: 'Inisiatif', v: n.nilaiInisiatif },
                    { k: 'Laporan', v: n.nilaiLaporan },
                  ].map((item) => (
                    <div key={item.k} className="min-w-0">
                      <div className="text-[10px] pv-text-muted truncate">{item.k}</div>
                      <div className="font-mono font-semibold pv-text tabular-nums">
                        {item.v}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Tablet/Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
              <tr>
                <th className="py-3 px-4 font-semibold">Siswa</th>
                <th className="py-3 px-4 font-semibold">DUDI</th>
                <th className="py-3 px-4 font-semibold text-right">Disiplin</th>
                <th className="py-3 px-4 font-semibold text-right">Kompetensi</th>
                <th className="py-3 px-4 font-semibold text-right">Kerjasama</th>
                <th className="py-3 px-4 font-semibold text-right">Inisiatif</th>
                <th className="py-3 px-4 font-semibold text-right">Laporan</th>
                <th className="py-3 px-4 font-semibold text-right">Akhir</th>
                <th className="py-3 px-4 font-semibold">Predikat</th>
              </tr>
            </thead>
            <tbody className="pv-divide">
              {penilaianList.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center pv-text-muted">
                    Belum ada nilai PKL yang tercatat.
                  </td>
                </tr>
              ) : (
                penilaianList.map((n) => (
                  <tr key={n.id} className="hover:bg-[var(--pv-surface-subtle)] transition-colors">
                    <td className="py-3 px-4 font-semibold pv-heading">
                      {n.siswaName}
                    </td>
                    <td className="py-3 px-4 pv-text-secondary">{n.perusahaanName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums pv-text">
                      {n.nilaiDisiplin}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums pv-text">
                      {n.nilaiKompetensi}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums pv-text">
                      {n.nilaiKerjasama}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums pv-text">
                      {n.nilaiInisiatif}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums pv-text">
                      {n.nilaiLaporan}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold pv-heading tabular-nums">
                      {n.nilaiAkhir}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold pv-accent-text">
                        {n.predikat}
                      </span>{' '}
                      <span className="text-[11px] pv-text-muted">
                        ({n.statusFinal})
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// 6. LAPORAN / REKAP
interface LaporanRekapViewProps {
  actorUid: string;
  actorName: string;
  effectiveRole: UserRole;
  placements: PenempatanPKL[];
  absensiList: AbsensiPKL[];
  jurnalList: JurnalHarian[];
  kunjunganList: KunjunganLapangan[];
  penilaianList: PenilaianPKL[];
  masterSiswa?: MasterSiswaPKL[];
  pklSettings?: PklSettings;
}

export function LaporanRekapView({
  actorUid,
  actorName,
  effectiveRole,
  placements,
  absensiList,
  jurnalList,
  kunjunganList,
  penilaianList,
  masterSiswa = [],
  pklSettings = DEFAULT_PKL_SETTINGS,
}: LaporanRekapViewProps) {
  const rows = useMemo(() => {
    return placements.map((p) => {
      const pAbs = absensiList.filter((a) => a.penempatanId === p.id);
      const pJrn = jurnalList.filter((j) => j.penempatanId === p.id);
      const pKnj = kunjunganList.filter((k) => k.penempatanId === p.id);
      const pNilai = penilaianList.find((n) => n.penempatanId === p.id);
      return {
        placement: p,
        absensiTotal: pAbs.length,
        absensiVerified: pAbs.filter((a) => a.verifikasiDudi === 'terverifikasi').length,
        jurnalTotal: pJrn.length,
        jurnalApproved: pJrn.filter((j) => j.statusReview === 'disetujui').length,
        jurnalRevisi: pJrn.filter((j) => j.statusReview === 'perlu_revisi').length,
        kunjunganTotal: pKnj.length,
        nilaiAkhir: pNilai?.nilaiAkhir ?? null,
        predikat: pNilai?.predikat ?? '-',
      };
    });
  }, [placements, absensiList, jurnalList, kunjunganList, penilaianList]);

  const handleDownloadCsv = () => {
    const headers = [
      'Nama Siswa',
      'Kelas',
      'Jurusan',
      'Guru Pembimbing',
      'Perusahaan DUDI',
      'Absensi Hadir',
      'Absensi Terverifikasi',
      'Jurnal Total',
      'Jurnal Disetujui',
      'Jurnal Revisi',
      'Kunjungan',
      'Nilai Akhir',
      'Predikat',
    ];
    const lines = rows.map((r) =>
      [
        r.placement.siswaName,
        r.placement.siswaKelas,
        r.placement.siswaJurusan,
        r.placement.guruName,
        r.placement.perusahaanName,
        r.absensiTotal,
        r.absensiVerified,
        r.jurnalTotal,
        r.jurnalApproved,
        r.jurnalRevisi,
        r.kunjunganTotal,
        r.nilaiAkhir ?? '-',
        r.predikat,
      ]
        .map((cell) => {
          const safe = sanitizeSpreadsheetExportCell(cell);
          return `"${safe.replace(/"/g, '""')}"`;
        })
        .join(',')
    );
    const csv = [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `rekap-pkl-pantauvokasi-${todayLocalISO()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    void logExportAudit({
      actorUid,
      actorName,
      actorRole: effectiveRole,
      action: 'EXPORT_CSV_REKAP',
      summary: `Mengunduh rekapitulasi CSV (${rows.length} baris penempatan PKL).`,
    });
  };

  const handleExportNilaiRapor = () => {
    const computed = enrichMasterSiswa(masterSiswa, pklSettings);
    if (computed.length === 0) return;
    exportRekapNilaiRaporExcel({
      siswaRows: computed,
      settings: pklSettings,
    });
    void logExportAudit({
      actorUid,
      actorName,
      actorRole: effectiveRole,
      action: 'EXPORT_RAPOR_EXCEL',
      summary: `Mengekspor rekap nilai akhir siap rapor (.xlsx) untuk ${computed.length} siswa PKL.`,
    });
  };

  return (
    <div className="space-y-6">
      <div className="pv-surface border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-base font-bold pv-heading">
            Laporan &amp; Rekapitulasi Monitoring PKL
          </h2>
          <p className="text-xs pv-text-muted break-words">
            Ringkasan kumulatif absensi, review jurnal, kunjungan lapangan, dan penilaian akhir
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Cetak</span>
          </button>
          {effectiveRole === 'admin' && masterSiswa.length > 0 && (
            <button
              type="button"
              onClick={handleExportNilaiRapor}
              className="min-h-[40px] px-3.5 py-2 rounded-xl pv-btn-accent text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Ekspor Nilai Rapor (.xlsx)</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={rows.length === 0}
            className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 text-[var(--pv-accent-icon-on-primary)]" />
            <span>Unduh Rekap CSV</span>
          </button>
        </div>
      </div>

      <div className="pv-surface border rounded-2xl overflow-hidden">
        {/* Compact Mobile Card Layout (< md) */}
        <div className="md:hidden pv-divide">
          {rows.length === 0 ? (
            <div className="p-6 text-center text-xs pv-text-muted">
              Belum ada data rekapitulasi yang tersedia.
            </div>
          ) : (
            rows.map((r) => (
              <div key={r.placement.id} className="p-4 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold pv-heading break-words">
                      {r.placement.siswaName}
                    </div>
                    <div className="text-[11px] pv-text-muted break-words">
                      {r.placement.siswaKelas} · {r.placement.siswaJurusan}
                    </div>
                    <div className="text-[11px] pv-text-secondary mt-0.5 break-words">
                      {r.placement.perusahaanName} (Guru: {r.placement.guruName})
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-base font-bold pv-heading tabular-nums">
                      {r.nilaiAkhir ?? '-'}
                    </div>
                    <div className="text-[11px] font-semibold pv-accent-text">{r.predikat}</div>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-center pv-surface-subtle border rounded-xl p-2">
                  <div>
                    <div className="text-[10px] pv-text-muted">Absensi</div>
                    <div className="font-mono font-semibold pv-text tabular-nums">
                      {r.absensiVerified}/{r.absensiTotal}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] pv-text-muted">Jurnal OK</div>
                    <div className="font-mono font-semibold pv-accent-text tabular-nums">
                      {r.jurnalApproved}/{r.jurnalTotal}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] pv-text-muted">Revisi</div>
                    <div className="font-mono font-semibold text-[var(--pv-warn-accent)] tabular-nums">
                      {r.jurnalRevisi}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] pv-text-muted">Kunjungan</div>
                    <div className="font-mono font-semibold pv-text tabular-nums">
                      {r.kunjunganTotal}
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Tablet/Desktop Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="pv-surface-subtle pv-text-muted border-b pv-divider">
              <tr>
                <th className="py-3 px-4 font-semibold">Siswa &amp; Kompetensi</th>
                <th className="py-3 px-4 font-semibold">DUDI &amp; Pembimbing</th>
                <th className="py-3 px-4 font-semibold text-right">Absensi</th>
                <th className="py-3 px-4 font-semibold text-right">Jurnal OK</th>
                <th className="py-3 px-4 font-semibold text-right">Revisi</th>
                <th className="py-3 px-4 font-semibold text-right">Kunjungan</th>
                <th className="py-3 px-4 font-semibold text-right">Nilai Akhir</th>
                <th className="py-3 px-4 font-semibold">Predikat</th>
              </tr>
            </thead>
            <tbody className="pv-divide">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center pv-text-muted">
                    Belum ada data rekapitulasi yang tersedia.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.placement.id} className="hover:bg-[var(--pv-surface-subtle)] transition-colors">
                    <td className="py-3.5 px-4">
                      <div className="font-semibold pv-heading">
                        {r.placement.siswaName}
                      </div>
                      <div className="text-[11px] pv-text-muted">
                        {r.placement.siswaKelas} · {r.placement.siswaJurusan}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium pv-text">
                        {r.placement.perusahaanName}
                      </div>
                      <div className="text-[11px] pv-text-muted">
                        Guru: {r.placement.guruName}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums pv-text">
                      {r.absensiVerified}/{r.absensiTotal}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums pv-accent-text font-semibold">
                      {r.jurnalApproved}/{r.jurnalTotal}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[var(--pv-warn-accent)] font-semibold">
                      {r.jurnalRevisi}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums pv-text">
                      {r.kunjunganTotal}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold pv-heading">
                      {r.nilaiAkhir ?? '-'}
                    </td>
                    <td className="py-3.5 px-4 font-semibold pv-accent-text">
                      {r.predikat}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
