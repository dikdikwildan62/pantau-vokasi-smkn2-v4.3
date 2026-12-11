import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { isBootstrapAdminEmail } from '../lib/firebase';
import { adminResetUserRole, getUserRoleLabel } from '../lib/pklService';
import {
  isRoleUnassigned,
  type AbsensiPKL,
  type AdminProfile,
  type DudiProfile,
  type GuruProfile,
  type JurnalHarian,
  type MasterSiswaPKL,
  type PenempatanPKL,
  type PenilaianPKL,
  type SecurityAuditLog,
  type SiswaProfile,
  type UserAuth,
  type UserRole,
} from '../types/pkl';

type RoleFilterValue = 'semua' | UserRole | 'unassigned';

interface UserPklImpact {
  penempatanCount: number;
  absensiCount: number;
  jurnalCount: number;
  penilaianCount: number;
  masterSiswaCount: number;
  totalActiveTransactions: number;
}

interface ResetAkunAdminViewProps {
  actorUid: string;
  actorName: string;
  users: UserAuth[];
  siswaProfiles: SiswaProfile[];
  guruProfiles: GuruProfile[];
  dudiProfiles: DudiProfile[];
  adminProfiles: AdminProfile[];
  masterSiswa: MasterSiswaPKL[];
  penempatan: PenempatanPKL[];
  absensi: AbsensiPKL[];
  jurnal: JurnalHarian[];
  penilaian: PenilaianPKL[];
  auditLogs: SecurityAuditLog[];
}

export const ResetAkunAdminView: React.FC<ResetAkunAdminViewProps> = ({
  actorUid,
  actorName,
  users,
  siswaProfiles,
  guruProfiles,
  dudiProfiles,
  adminProfiles,
  masterSiswa,
  penempatan,
  absensi,
  jurnal,
  penilaian,
  auditLogs,
}) => {
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilterValue>('semua');
  const [confirmTarget, setConfirmTarget] = useState<UserAuth | null>(null);
  const [resetReason, setResetReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const profileMetaByUid = useMemo(() => {
    const map = new Map<
      string,
      {
        identifierLabel: string;
        identifierValue: string;
        subtitle: string;
        profileStatus: 'verified' | 'incomplete' | 'unverified' | 'none';
      }
    >();

    for (const sp of siswaProfiles) {
      map.set(sp.uid, {
        identifierLabel: 'NISN',
        identifierValue: sp.nisn || '-',
        subtitle: `${sp.kelas} · ${sp.jurusan}`,
        profileStatus: sp.profileStatus || 'verified',
      });
    }
    for (const gp of guruProfiles) {
      const existing = map.get(gp.uid);
      if (!existing || existing.profileStatus === 'incomplete') {
        map.set(gp.uid, {
          identifierLabel: 'NIP/NUPTK',
          identifierValue: gp.nip || '-',
          subtitle: `${gp.bidangKeahlian} · ${gp.jabatan}`,
          profileStatus: gp.profileStatus || 'verified',
        });
      }
    }
    for (const dp of dudiProfiles) {
      const existing = map.get(dp.uid);
      if (!existing || existing.profileStatus === 'incomplete') {
        map.set(dp.uid, {
          identifierLabel: 'DU/DI',
          identifierValue: dp.namaPerusahaan || '-',
          subtitle: `${dp.jabatan} · ${dp.kota}`,
          profileStatus: dp.profileStatus || 'verified',
        });
      }
    }
    for (const ap of adminProfiles) {
      const existing = map.get(ap.uid);
      if (!existing || existing.profileStatus === 'incomplete') {
        map.set(ap.uid, {
          identifierLabel: 'NIP',
          identifierValue: ap.nip || '-',
          subtitle: `${ap.jabatan} · ${ap.unitKerja}`,
          profileStatus: ap.profileStatus || 'verified',
        });
      }
    }
    for (const ms of masterSiswa) {
      if (ms.siswaUid && !map.has(ms.siswaUid)) {
        map.set(ms.siswaUid, {
          identifierLabel: 'NISN',
          identifierValue: ms.nisNisn || '-',
          subtitle: `${ms.kelas} · ${ms.konsentrasi || ms.programKeahlian}`,
          profileStatus: 'verified',
        });
      }
    }
    return map;
  }, [siswaProfiles, guruProfiles, dudiProfiles, adminProfiles, masterSiswa]);

  const impactByUid = useMemo(() => {
    const map = new Map<string, UserPklImpact>();
    const ensure = (uid: string): UserPklImpact => {
      let item = map.get(uid);
      if (!item) {
        item = {
          penempatanCount: 0,
          absensiCount: 0,
          jurnalCount: 0,
          penilaianCount: 0,
          masterSiswaCount: 0,
          totalActiveTransactions: 0,
        };
        map.set(uid, item);
      }
      return item;
    };

    const touch = (uid: string | undefined, key: keyof Omit<UserPklImpact, 'totalActiveTransactions'>) => {
      if (!uid) return;
      const entry = ensure(uid);
      entry[key] += 1;
      entry.totalActiveTransactions += 1;
    };

    for (const p of penempatan) {
      touch(p.siswaUid, 'penempatanCount');
      touch(p.guruUid, 'penempatanCount');
      touch(p.dudiUid, 'penempatanCount');
    }
    for (const a of absensi) {
      touch(a.siswaUid, 'absensiCount');
      touch(a.guruUid, 'absensiCount');
      touch(a.dudiUid, 'absensiCount');
    }
    for (const j of jurnal) {
      touch(j.siswaUid, 'jurnalCount');
      touch(j.guruUid, 'jurnalCount');
      touch(j.dudiUid, 'jurnalCount');
    }
    for (const n of penilaian) {
      touch(n.siswaUid, 'penilaianCount');
      touch(n.guruUid, 'penilaianCount');
      touch(n.dudiUid, 'penilaianCount');
    }
    for (const ms of masterSiswa) {
      touch(ms.siswaUid, 'masterSiswaCount');
      touch(ms.guruUid, 'masterSiswaCount');
      touch(ms.dudiUid, 'masterSiswaCount');
    }

    return map;
  }, [penempatan, absensi, jurnal, penilaian, masterSiswa]);

  const roleStats = useMemo(() => {
    let unassigned = 0;
    let siswa = 0;
    let guru = 0;
    let dudi = 0;
    let admin = 0;
    for (const u of users) {
      if (isRoleUnassigned(u.role)) unassigned += 1;
      else if (u.role === 'siswa') siswa += 1;
      else if (u.role === 'guru') guru += 1;
      else if (u.role === 'dudi') dudi += 1;
      else if (u.role === 'admin') admin += 1;
    }
    return { total: users.length, unassigned, siswa, guru, dudi, admin };
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...users]
      .sort((a, b) => {
        const aUn = isRoleUnassigned(a.role) ? 0 : 1;
        const bUn = isRoleUnassigned(b.role) ? 0 : 1;
        if (aUn !== bUn) return aUn - bUn;
        return (a.displayName || '').localeCompare(b.displayName || '');
      })
      .filter((u) => {
        const isUnassigned = isRoleUnassigned(u.role);
        if (roleFilter === 'unassigned') {
          if (!isUnassigned) return false;
        } else if (roleFilter !== 'semua') {
          if (u.role !== roleFilter) return false;
        }
        if (!q) return true;
        const meta = profileMetaByUid.get(u.uid);
        return (
          (u.displayName || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.uid || '').toLowerCase().includes(q) ||
          (meta?.identifierValue || '').toLowerCase().includes(q) ||
          (meta?.subtitle || '').toLowerCase().includes(q) ||
          getUserRoleLabel(u.role).toLowerCase().includes(q)
        );
      });
  }, [users, search, roleFilter, profileMetaByUid]);

  const recentResetLogs = useMemo(
    () =>
      auditLogs
        .filter((l) => l.action === 'RESET_USER_ROLE' || l.action === 'REONBOARD_AFTER_RESET' || l.action === 'REONBOARD_CLAIM_MASTER_PROFILE')
        .slice(0, 8),
    [auditLogs]
  );

  const confirmTargetMeta = confirmTarget ? profileMetaByUid.get(confirmTarget.uid) : undefined;
  const confirmTargetImpact = confirmTarget
    ? impactByUid.get(confirmTarget.uid) || {
        penempatanCount: 0,
        absensiCount: 0,
        jurnalCount: 0,
        penilaianCount: 0,
        masterSiswaCount: 0,
        totalActiveTransactions: 0,
      }
    : null;

  const handleConfirmReset = async () => {
    if (!confirmTarget) return;
    if (confirmTarget.uid === actorUid) {
      setFeedback({
        type: 'error',
        text: 'Admin Sekolah tidak dapat mereset akunnya sendiri yang sedang aktif digunakan.',
      });
      setConfirmTarget(null);
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const oldLabel = getUserRoleLabel(confirmTarget.role);
      const { resetProfilesCount, unclaimedRegistryCount } = await adminResetUserRole({
        adminUid: actorUid,
        adminName: actorName,
        targetUser: confirmTarget,
        reason: resetReason,
      });

      const details: string[] = [];
      if (resetProfilesCount > 0) {
        details.push(`${resetProfilesCount} profil ditandai belum lengkap`);
      }
      if (unclaimedRegistryCount > 0) {
        details.push(`${unclaimedRegistryCount} klaim master dilepas`);
      }

      setFeedback({
        type: 'success',
        text: `Peran akun "${confirmTarget.displayName}" (${oldLabel}) berhasil direset. Pengguna akan diarahkan ke halaman Pemilihan Peran saat login berikutnya atau refresh halaman.${details.length > 0 ? ` (${details.join(', ')})` : ''}`,
      });
      setConfirmTarget(null);
      setResetReason('');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mereset peran pengguna.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & KPI Strip */}
      <div className="pv-surface border rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full pv-accent-soft text-[11px] font-bold tracking-wide uppercase">
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Pengaturan Sistem &amp; Akses · Manajemen Peran</span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold pv-heading">
              Reset Akun &amp; Pemilihan Ulang Peran
            </h2>
            <p className="text-xs pv-text-muted max-w-3xl leading-relaxed">
              Pulihkan akun pengguna yang salah memilih peran saat pendaftaran pertama. Setelah
              direset, peran lama dilepas dan pengguna diarahkan otomatis ke halaman Pemilihan Peran
              saat login ulang atau menyegarkan halaman tanpa menghapus histori transaksi PKL yang
              sudah tercatat.
            </p>
          </div>
          <div className="shrink-0 flex items-center gap-2 px-3.5 py-2.5 rounded-xl pv-surface-subtle border text-xs">
            <ShieldCheck className="w-4 h-4 pv-accent-text shrink-0" />
            <div>
              <div className="font-bold pv-heading">Proteksi Akun Aktif</div>
              <div className="text-[11px] pv-text-muted">Self-reset Admin diblokir sistem</div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="p-3.5 rounded-xl pv-surface-subtle border">
            <div className="text-[11px] pv-text-muted">Total Akun</div>
            <div className="text-xl font-bold pv-heading mt-0.5">{roleStats.total}</div>
          </div>
          <div className="p-3.5 rounded-xl pv-surface-subtle border">
            <div className="text-[11px] pv-text-muted">Menunggu Pilih Peran</div>
            <div className="text-xl font-bold text-amber-600 dark:text-amber-400 mt-0.5">{roleStats.unassigned}</div>
          </div>
          <div className="p-3.5 rounded-xl pv-surface-subtle border">
            <div className="text-[11px] pv-text-muted">Siswa PKL</div>
            <div className="text-xl font-bold pv-heading mt-0.5">{roleStats.siswa}</div>
          </div>
          <div className="p-3.5 rounded-xl pv-surface-subtle border">
            <div className="text-[11px] pv-text-muted">Guru Pembimbing</div>
            <div className="text-xl font-bold pv-heading mt-0.5">{roleStats.guru}</div>
          </div>
          <div className="p-3.5 rounded-xl pv-surface-subtle border">
            <div className="text-[11px] pv-text-muted">Pembimbing DU/DI</div>
            <div className="text-xl font-bold pv-heading mt-0.5">{roleStats.dudi}</div>
          </div>
          <div className="p-3.5 rounded-xl pv-surface-subtle border">
            <div className="text-[11px] pv-text-muted">Admin Sekolah</div>
            <div className="text-xl font-bold pv-heading mt-0.5">{roleStats.admin}</div>
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-xs flex items-start justify-between gap-3 ${
            feedback.type === 'success' ? 'pv-success-box' : 'pv-danger-box'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded-lg hover:bg-[var(--pv-surface-hover)] cursor-pointer shrink-0"
            aria-label="Tutup notifikasi"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search, Filter & Users Table */}
      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b pv-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 pv-text-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari berdasarkan Nama Pengguna, Email, NISN, NIP/NUPTK, atau ID..."
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border pv-input text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as RoleFilterValue)}
              className="min-h-[40px] px-3 py-2 rounded-xl border pv-input text-xs font-medium"
            >
              <option value="semua">Semua Peran ({users.length})</option>
              <option value="siswa">Siswa ({roleStats.siswa})</option>
              <option value="guru">Guru Pembimbing ({roleStats.guru})</option>
              <option value="dudi">Pembimbing Industri ({roleStats.dudi})</option>
              <option value="admin">Admin Sekolah ({roleStats.admin})</option>
              <option value="unassigned">Menunggu Pilih Peran ({roleStats.unassigned})</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="pv-surface-subtle border-b pv-border text-[11px] uppercase tracking-wider pv-text-muted">
                <th className="py-3.5 px-4 font-semibold">Nama Pengguna</th>
                <th className="py-3.5 px-4 font-semibold">Email / ID</th>
                <th className="py-3.5 px-4 font-semibold">Peran Saat Ini</th>
                <th className="py-3.5 px-4 font-semibold">Status Akun</th>
                <th className="py-3.5 px-4 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="pv-divide">
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 px-4 text-center pv-text-muted">
                    <Users className="w-7 h-7 mx-auto mb-2 opacity-50" />
                    Tidak ada akun pengguna yang sesuai dengan filter pencarian.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const meta = profileMetaByUid.get(u.uid);
                  const impact = impactByUid.get(u.uid);
                  const isSelf = u.uid === actorUid;
                  const isBootstrap = isBootstrapAdminEmail(u.email);
                  const isUnassigned = isRoleUnassigned(u.role);
                  const isIncomplete = meta?.profileStatus === 'incomplete';

                  const roleBadgeClass = isUnassigned
                    ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35'
                    : u.role === 'admin'
                      ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/30'
                      : u.role === 'guru'
                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                        : u.role === 'dudi'
                          ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30'
                          : 'pv-accent-soft border-emerald-500/30';

                  return (
                    <tr
                      key={u.uid}
                      className="hover:bg-[var(--pv-surface-hover)] transition-colors align-top"
                    >
                      <td className="py-3.5 px-4 min-w-[200px]">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold pv-heading">{u.displayName}</span>
                          {isSelf && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                              Anda
                            </span>
                          )}
                        </div>
                        {meta?.subtitle && (
                          <div className="text-[11px] pv-text-muted mt-0.5">{meta.subtitle}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 min-w-[210px]">
                        <div className="pv-text break-all">{u.email}</div>
                        <div className="text-[11px] pv-text-muted mt-0.5 font-mono">
                          {meta
                            ? `${meta.identifierLabel}: ${meta.identifierValue}`
                            : `ID: ${u.uid.slice(0, 14)}…`}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${roleBadgeClass}`}
                        >
                          {isUnassigned ? (
                            <Clock className="w-3 h-3" />
                          ) : (
                            <UserCheck className="w-3 h-3" />
                          )}
                          <span>{getUserRoleLabel(u.role)}</span>
                        </span>
                      </td>

                      <td className="py-3.5 px-4 min-w-[185px]">
                        <div className="flex flex-col gap-1">
                          {isUnassigned || isIncomplete ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {isUnassigned
                                  ? 'Belum Memilih Peran'
                                  : 'Profil Belum Lengkap'}
                              </span>
                            </span>
                          ) : !u.isActive ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              <span>Akun Ditangguhkan</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              <span>Aktif &amp; Terverifikasi</span>
                            </span>
                          )}

                          {impact && impact.totalActiveTransactions > 0 && (
                            <span className="text-[10px] pv-text-muted">
                              Terkait PKL: {impact.penempatanCount} penempatan ·{' '}
                              {impact.absensiCount} absensi · {impact.jurnalCount} jurnal
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {isSelf ? (
                          <span
                            title="Anda tidak dapat mereset akun Admin Sekolah yang sedang aktif digunakan."
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg pv-surface-subtle border text-[11px] font-semibold pv-text-muted"
                          >
                            <ShieldAlert className="w-3.5 h-3.5 pv-accent-text" />
                            <span>Akun Aktif Anda</span>
                          </span>
                        ) : isBootstrap ? (
                          <span
                            title="Akun Admin Sekolah Utama dilindungi dari reset."
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg pv-surface-subtle border text-[11px] font-semibold pv-text-muted"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 pv-accent-text" />
                            <span>Admin Utama</span>
                          </span>
                        ) : isUnassigned ? (
                          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg pv-surface-subtle border text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Menunggu Pilih Ulang</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setResetReason('');
                              setConfirmTarget(u);
                            }}
                            className="min-h-[34px] px-3 py-1.5 rounded-lg bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-200 border border-rose-500/35 font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Reset Peran</span>
                          </button>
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

      {/* Audit Log Panel for Role Reset Activity */}
      <div className="pv-surface border rounded-2xl overflow-hidden">
        <div className="px-4 sm:px-5 py-3.5 border-b pv-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 font-bold text-xs pv-heading">
            <Info className="w-4 h-4 pv-accent-text" />
            <span>Riwayat Aktivitas Reset Akun &amp; Pemilihan Ulang</span>
          </div>
          <span className="text-[11px] pv-text-muted">
            {recentResetLogs.length} catatan terbaru
          </span>
        </div>
        {recentResetLogs.length === 0 ? (
          <div className="p-5 text-xs pv-text-muted">
            Belum ada riwayat aktivitas reset peran akun yang tercatat.
          </div>
        ) : (
          <div className="pv-divide">
            {recentResetLogs.map((log) => (
              <div
                key={log.id}
                className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-semibold pv-heading">{log.summary}</div>
                  <div className="text-[11px] pv-text-muted mt-0.5">
                    Aktor: {log.actorName} · Aksi: <span className="font-mono">{log.action}</span>
                  </div>
                </div>
                <div className="text-[11px] pv-text-muted shrink-0">
                  {log.createdAt?.toDate
                    ? log.createdAt.toDate().toLocaleString('id-ID')
                    : 'Baru saja'}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      {confirmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-modal-title"
        >
          <div className="w-full max-w-lg pv-surface border rounded-2xl shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b pv-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                  <RotateCcw className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="reset-modal-title" className="text-sm font-bold pv-heading">
                    Konfirmasi Reset Peran Akun
                  </h3>
                  <p className="text-[11px] pv-text-muted">
                    Tindakan ini akan membuka kembali kunci peran pengguna
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmTarget(null)}
                className="p-1.5 rounded-lg hover:bg-[var(--pv-surface-hover)] pv-text-muted cursor-pointer disabled:opacity-50"
                aria-label="Tutup modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {/* Target User Card */}
              <div className="p-3.5 rounded-xl pv-surface-subtle border space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold pv-heading text-sm">
                    {confirmTarget.displayName}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-md pv-accent-soft text-[11px] font-bold">
                    {getUserRoleLabel(confirmTarget.role)}
                  </span>
                </div>
                <div className="pv-text-muted break-all">{confirmTarget.email}</div>
                {confirmTargetMeta && (
                  <div className="text-[11px] pv-text-muted">
                    {confirmTargetMeta.identifierLabel}: {confirmTargetMeta.identifierValue} ·{' '}
                    {confirmTargetMeta.subtitle}
                  </div>
                )}
              </div>

              {/* Core Role Removal Warning */}
              <div className="p-3.5 rounded-xl border pv-danger-box space-y-1.5">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Peran Lama Akan Dihapus</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Peran pengguna akan diubah menjadi kosong (<strong>unassigned</strong>) dan
                  status profil terkait ditandai sebagai <strong>belum terverifikasi / belum lengkap</strong>.
                  Pengguna akan langsung diminta memilih peran baru saat login berikutnya atau ketika
                  menyegarkan (refresh) halaman.
                </p>
              </div>

              {/* Edge Case Warning: Active PKL Transactions */}
              {confirmTargetImpact && confirmTargetImpact.totalActiveTransactions > 0 && (
                <div className="p-3.5 rounded-xl border pv-warn-box space-y-1.5">
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>Peringatan Data PKL Aktif Terdeteksi</span>
                  </div>
                  <p className="text-[11px] leading-relaxed">
                    Akun ini sudah terhubung dengan{' '}
                    <strong>{confirmTargetImpact.penempatanCount} Penempatan PKL</strong>,{' '}
                    <strong>{confirmTargetImpact.absensiCount} Absensi</strong>,{' '}
                    <strong>{confirmTargetImpact.jurnalCount} Jurnal Harian</strong>, dan{' '}
                    <strong>{confirmTargetImpact.penilaianCount} Penilaian</strong>. Untuk
                    mencegah <em>orphan data</em> dan error relasi, seluruh rekaman PKL historis
                    tetap dipertahankan dan hanya status peran/profil akun yang direset.
                  </p>
                </div>
              )}

              {/* Optional Reason Input */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold pv-heading">
                  Catatan / Alasan Reset (Opsional, tercatat di Log Audit)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={resetReason}
                  onChange={(e) => setResetReason(e.target.value)}
                  placeholder="Contoh: Salah memilih peran saat aktivasi pertama kali"
                  className="w-full min-h-[38px] px-3 py-2 rounded-xl border pv-input text-xs"
                />
              </div>
            </div>

            <div className="px-5 py-4 border-t pv-border pv-surface-subtle flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmTarget(null)}
                className="min-h-[38px] px-4 py-2 rounded-xl pv-btn-ghost font-semibold text-xs cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmReset()}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
              >
                <RotateCcw className={`w-3.5 h-3.5 ${submitting ? 'animate-spin' : ''}`} />
                <span>{submitting ? 'Memproses Reset...' : 'Ya, Reset Peran Sekarang'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
