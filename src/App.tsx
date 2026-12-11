import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Award,
  Bell,
  BookOpenCheck,
  Building2,
  CalendarCheck2,
  Compass,
  Database,
  FileBarChart2,
  FileText,
  GraduationCap,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  QrCode,
  RotateCcw,
  Send,
  Settings2,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  CertificateVerificationModal,
  CetakSuratAdminView,
  PengajuanDudiView,
  PengaturanSistemAdminView,
  SertifikatPklView,
} from './components/AdminCommandViews';
import { AdminSecurityGate } from './components/AdminSecurityGate';
import { AuthGate } from './components/AuthGate';
import { BrandLogo } from './components/BrandLogo';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InternalChatPanel } from './components/InternalChatPanel';
import { MasterDataPklView } from './components/MasterDataPklView';
import { NotificationDrawer } from './components/NotificationDrawer';
import {
  GuruPembimbingView,
  PembimbingDudiView,
} from './components/PembimbingDirectoryViews';
import { ResetAkunAdminView } from './components/ResetAkunAdminView';
import { SplashScreen } from './components/SplashScreen';
import { ThemeSwitcher } from './components/ThemeSwitcher';
import { WelcomeCoverScreen } from './components/WelcomeCoverScreen';
import { ThemeProvider } from './context/ThemeContext';
import {
  KunjunganLapanganView,
  LaporanRekapView,
  MonitoringAbsensiView,
  PenilaianPklView,
  ReviewJurnalView,
  SiswaBimbinganView,
} from './components/PklModules';
import {
  AdminControlDashboard,
  DudiConciseDashboard,
  GuruInteractiveDashboard,
  SiswaMobileDashboard,
} from './components/RoleDashboards';
import { auth, isBootstrapAdminEmail } from './lib/firebase';
import { DEFAULT_PKL_SETTINGS } from './lib/pklMaster';
import {
  bootstrapAdminUser,
  ensureBootstrapAdminProfile,
  fetchUserAuth,
  loadCachedPublicBranding,
  seedInitialPklData,
  seedSampleMasterDatabase,
  subscribeAbsensi,
  subscribeAdminRegistry,
  subscribeChatMessages,
  subscribeCurrentUserAuth,
  subscribeJurnal,
  subscribeKunjungan,
  subscribeLaporanKendala,
  subscribeMasterDatabasePkl,
  subscribeMasterRoleRegistry,
  subscribeMitraDudi,
  subscribeNotifications,
  subscribePengajuanDudi,
  subscribePenilaian,
  subscribePklSettings,
  subscribePlacements,
  subscribePublicSchoolBranding,
  subscribeSertifikatPkl,
  syncMissingMasterRoleRegistry,
  syncPublicSchoolBranding,
} from './lib/pklService';
import {
  isRoleUnassigned,
  type AbsensiPKL,
  type AdminProfile,
  type ChatMessage,
  type DudiProfile,
  type GuruProfile,
  type JurnalHarian,
  type KunjunganLapangan,
  type LaporanKendala,
  type MasterRoleRegistry,
  type MasterSiswaPKL,
  type MenuId,
  type MitraDudi,
  type NotificationItem,
  type PenempatanPKL,
  type PengajuanDudi,
  type PenilaianPKL,
  type PklSettings,
  type PublicSchoolBranding,
  type SecurityAuditLog,
  type SertifikatPkl,
  type SiswaProfile,
  type UserAuth,
  type UserRole,
} from './types/pkl';

interface MenuItemConfig {
  id: MenuId;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  adminOnly?: boolean;
  allowedRoles?: UserRole[];
  section?: 'utama' | 'eksternal';
  groupLabel: string;
}

const MENU_ITEMS: MenuItemConfig[] = [
  {
    id: 'dashboard',
    label: 'Ringkasan Eksekutif',
    shortLabel: 'Beranda',
    icon: LayoutDashboard,
    section: 'utama',
    groupLabel: 'Ringkasan Dasbor Eksekutif',
  },
  {
    id: 'master_pkl',
    label: 'Data Siswa, Jurusan & Excel',
    shortLabel: 'Master',
    icon: Database,
    section: 'utama',
    groupLabel: 'Manajemen Data Induk',
  },
  {
    id: 'guru_pembimbing',
    label: 'Data Guru Pembimbing',
    shortLabel: 'Guru',
    icon: GraduationCap,
    adminOnly: true,
    section: 'utama',
    groupLabel: 'Manajemen Data Induk',
  },
  {
    id: 'pembimbing_dudi',
    label: 'Mitra DU/DI & Instruktur',
    shortLabel: 'DUDI',
    icon: Building2,
    adminOnly: true,
    section: 'eksternal',
    groupLabel: 'Manajemen Data Induk',
  },
  {
    id: 'pengajuan_dudi',
    label: 'Pengajuan DUDI Mandiri',
    shortLabel: 'Ajuan',
    icon: Send,
    allowedRoles: ['admin', 'siswa'],
    section: 'utama',
    groupLabel: 'Pengelolaan Penempatan',
  },
  {
    id: 'siswa_bimbingan',
    label: 'Ploting Siswa & Pembimbing',
    shortLabel: 'Ploting',
    icon: Users,
    section: 'utama',
    groupLabel: 'Pengelolaan Penempatan',
  },
  {
    id: 'cetak_surat',
    label: 'Cetak Surat Administrasi',
    shortLabel: 'Surat',
    icon: FileText,
    adminOnly: true,
    section: 'utama',
    groupLabel: 'Pengelolaan Penempatan',
  },
  {
    id: 'absensi',
    label: 'Monitoring Absensi',
    shortLabel: 'Absensi',
    icon: CalendarCheck2,
    section: 'utama',
    groupLabel: 'Pemantauan & Rekapitulasi',
  },
  {
    id: 'jurnal',
    label: 'Review Jurnal Harian',
    shortLabel: 'Jurnal',
    icon: BookOpenCheck,
    section: 'utama',
    groupLabel: 'Pemantauan & Rekapitulasi',
  },
  {
    id: 'kunjungan',
    label: 'Catatan Kunjungan/Monitoring Lapangan',
    shortLabel: 'Kunjungan',
    icon: Compass,
    section: 'utama',
    groupLabel: 'Pemantauan & Rekapitulasi',
  },
  {
    id: 'penilaian',
    label: 'Penilaian PKL',
    shortLabel: 'Nilai',
    icon: Award,
    section: 'utama',
    groupLabel: 'Nilai & Sertifikat',
  },
  {
    id: 'rekap',
    label: 'Rekap Nilai & Ekspor Rapor',
    shortLabel: 'Rekap',
    icon: FileBarChart2,
    section: 'utama',
    groupLabel: 'Nilai & Sertifikat',
  },
  {
    id: 'sertifikat_pkl',
    label: 'Generator Sertifikat PKL',
    shortLabel: 'Sertifikat',
    icon: QrCode,
    allowedRoles: ['admin', 'siswa'],
    section: 'utama',
    groupLabel: 'Nilai & Sertifikat',
  },
  {
    id: 'pengaturan_sistem',
    label: 'Pengaturan Sistem & Akses',
    shortLabel: 'Sistem',
    icon: Settings2,
    adminOnly: true,
    section: 'utama',
    groupLabel: 'Pengaturan Sistem & Akses',
  },
  {
    id: 'reset_akun',
    label: 'Reset Akun',
    shortLabel: 'Reset',
    icon: RotateCcw,
    adminOnly: true,
    section: 'utama',
    groupLabel: 'Pengaturan Sistem & Akses',
  },
];

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin Sekolah',
  guru: 'Guru Pembimbing',
  dudi: 'Pembimbing Industri / DUDI',
  siswa: 'Siswa PKL',
};

const ROLE_META: Record<
  UserRole,
  {
    label: string;
    dashboardTitle: string;
    icon: typeof ShieldCheck;
  }
> = {
  admin: {
    label: 'Admin Sekolah',
    dashboardTitle: 'Dasbor Admin Sekolah',
    icon: ShieldCheck,
  },
  guru: {
    label: 'Guru Pembimbing',
    dashboardTitle: 'Dasbor Guru Pembimbing',
    icon: GraduationCap,
  },
  dudi: {
    label: 'Pembimbing Industri / DUDI',
    dashboardTitle: 'Dasbor Pembimbing Industri / DUDI',
    icon: Building2,
  },
  siswa: {
    label: 'Siswa PKL',
    dashboardTitle: 'Dasbor Siswa PKL',
    icon: UserCheck,
  },
};

function PantauVokasiApp() {
  const [showSplashScreen, setShowSplashScreen] = useState(true);
  const [showWelcomeCover, setShowWelcomeCover] = useState(true);
  const handleSplashComplete = useCallback(() => {
    setShowSplashScreen(false);
  }, []);
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userAuth, setUserAuth] = useState<UserAuth | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [wasRoleReset, setWasRoleReset] = useState(false);
  const [initError, setInitError] = useState('');
  const pendingLoginRoleRef = useRef<UserRole | null>(null);
  const [intendedOnboardingRole, setIntendedOnboardingRole] = useState<UserRole | null>(null);
  const [roleConflictError, setRoleConflictError] = useState('');

  // Admin security gate Bearer token (kept in memory only)
  const [adminGateToken, setAdminGateToken] = useState<string | null>(null);

  // Admin can inspect all 4 role experiences cleanly
  const [previewRole, setPreviewRole] = useState<UserRole>('admin');
  const [activeMenu, setActiveMenu] = useState<MenuId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [selectedPlacementId, setSelectedPlacementId] = useState('');
  const [seeding, setSeeding] = useState(false);

  // Live Firestore collections
  const [placements, setPlacements] = useState<PenempatanPKL[]>([]);
  const [absensiList, setAbsensiList] = useState<AbsensiPKL[]>([]);
  const [jurnalList, setJurnalList] = useState<JurnalHarian[]>([]);
  const [kunjunganList, setKunjunganList] = useState<KunjunganLapangan[]>([]);
  const [penilaianList, setPenilaianList] = useState<PenilaianPKL[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  // Admin registry & master PKL collections
  const [users, setUsers] = useState<UserAuth[]>([]);
  const [siswaProfiles, setSiswaProfiles] = useState<SiswaProfile[]>([]);
  const [guruProfiles, setGuruProfiles] = useState<GuruProfile[]>([]);
  const [dudiProfiles, setDudiProfiles] = useState<DudiProfile[]>([]);
  const [adminProfiles, setAdminProfiles] = useState<AdminProfile[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLog[]>([]);
  const [masterSiswa, setMasterSiswa] = useState<MasterSiswaPKL[]>([]);
  const [masterRoleRegistry, setMasterRoleRegistry] = useState<MasterRoleRegistry[]>([]);
  const [mitraDudi, setMitraDudi] = useState<MitraDudi[]>([]);
  const [pklSettings, setPklSettings] = useState<PklSettings>(DEFAULT_PKL_SETTINGS);
  const [publicBranding, setPublicBranding] = useState<PublicSchoolBranding | null>(() =>
    loadCachedPublicBranding()
  );
  const syncedBrandingSigRef = useRef('');
  const [pengajuanList, setPengajuanList] = useState<PengajuanDudi[]>([]);
  const [laporanKendalaList, setLaporanKendalaList] = useState<LaporanKendala[]>([]);
  const [sertifikatList, setSertifikatList] = useState<SertifikatPkl[]>([]);
  const [syncedMasterSig, setSyncedMasterSig] = useState('');
  const [verifyCertId, setVerifyCertId] = useState<string | null>(() => {
    try {
      return new URLSearchParams(window.location.search).get('verify');
    } catch {
      return null;
    }
  });

  const resolveUserProfile = async (fbUser: User) => {
    setInitError('');
    if (!fbUser.emailVerified) {
      pendingLoginRoleRef.current = null;
      setUserAuth(null);
      setAdminGateToken(null);
      setNeedsOnboarding(false);
      setInitError(
        'Alamat email akun Anda belum terverifikasi. Silakan gunakan akun Google yang terverifikasi.'
      );
      setAuthReady(true);
      return;
    }
    const intendedRole = pendingLoginRoleRef.current;
    try {
      let profile = await fetchUserAuth(fbUser.uid);

      if (
        profile &&
        !isRoleUnassigned(profile.role) &&
        intendedRole &&
        profile.role !== intendedRole
      ) {
        const permanentRole = profile.role as UserRole;
        pendingLoginRoleRef.current = null;
        setIntendedOnboardingRole(null);
        setWasRoleReset(false);
        setUserAuth(null);
        setNeedsOnboarding(false);
        setAdminGateToken(null);
        setRoleConflictError(
          `Akses ditolak: Alamat email ${fbUser.email || profile.email || 'Google Anda'} sudah terdaftar secara permanen pada peran ${ROLE_LABELS[permanentRole]} dan tidak dapat digunakan untuk masuk atau mengakses peran ${ROLE_LABELS[intendedRole]}. Silakan pilih peran ${ROLE_LABELS[permanentRole]} untuk masuk, atau gunakan alamat email Google lain yang belum terdaftar.`
        );
        await signOut(auth);
        return;
      }

      if (
        !profile &&
        isBootstrapAdminEmail(fbUser.email) &&
        fbUser.emailVerified &&
        fbUser.email &&
        (!intendedRole || intendedRole === 'admin')
      ) {
        profile = await bootstrapAdminUser(
          fbUser.uid,
          fbUser.email,
          fbUser.displayName || 'Admin Sekolah'
        );
        await seedInitialPklData(
          fbUser.uid,
          fbUser.displayName || 'Admin Sekolah'
        );
      } else if (profile && isBootstrapAdminEmail(fbUser.email) && fbUser.emailVerified && profile.role === 'admin') {
        void ensureBootstrapAdminProfile(fbUser.uid, fbUser.displayName || profile.displayName);
      }

      if (!profile || isRoleUnassigned(profile.role)) {
        pendingLoginRoleRef.current = null;
        setIntendedOnboardingRole(intendedRole);
        setWasRoleReset(Boolean(profile && isRoleUnassigned(profile.role)));
        setUserAuth(null);
        setAdminGateToken(null);
        setNeedsOnboarding(true);
      } else {
        const assignedRole = profile.role as UserRole;
        pendingLoginRoleRef.current = null;
        setIntendedOnboardingRole(null);
        setWasRoleReset(false);
        setRoleConflictError('');
        setUserAuth(profile);
        setPreviewRole(assignedRole);
        setNeedsOnboarding(false);
      }
    } catch (err) {
      pendingLoginRoleRef.current = null;
      setInitError(
        err instanceof Error
          ? err.message
          : 'Gagal terhubung ke server database. Silakan coba lagi.'
      );
    } finally {
      setAuthReady(true);
    }
  };

  useEffect(() => {
    return subscribePublicSchoolBranding(setPublicBranding);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        setUserAuth(null);
        setAdminGateToken(null);
        setNeedsOnboarding(false);
        setWasRoleReset(false);
        setInitError('');
        setAuthReady(true);
        return;
      }
      await resolveUserProfile(fbUser);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    return subscribeCurrentUserAuth(firebaseUser.uid, (liveProfile) => {
      if (liveProfile && isRoleUnassigned(liveProfile.role)) {
        setWasRoleReset(true);
        setUserAuth(null);
        setAdminGateToken(null);
        setNeedsOnboarding(true);
      }
    });
  }, [firebaseUser]);

  useEffect(() => {
    if (!firebaseUser || !userAuth || isRoleUnassigned(userAuth.role)) return;
    if (userAuth.role === 'admin' && !adminGateToken) return;

    let cancelled = false;
    if (userAuth.role === 'admin' && adminGateToken) {
      void fetch('/api/admin-gate/session', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminGateToken}` },
        cache: 'no-store',
      })
        .then((res) => {
          if (!res.ok && !cancelled) {
            setAdminGateToken(null);
          }
        })
        .catch(() => {});
    }

    const uid = userAuth.uid;
    const role = userAuth.role as UserRole;
    const email = firebaseUser.email;
    const isBootstrap = isBootstrapAdminEmail(email);

    const unsubs = [
      subscribePlacements(uid, role, email, (items) => {
        setPlacements(items);
        if (items.length > 0) {
          setSelectedPlacementId((prev) => prev || items[0].id);
        }
      }),
      subscribeAbsensi(uid, role, email, setAbsensiList),
      subscribeJurnal(uid, role, email, setJurnalList),
      subscribeKunjungan(uid, role, email, setKunjunganList),
      subscribePenilaian(uid, role, email, setPenilaianList),
      subscribeNotifications(uid, role, email, setNotifications),
      subscribeChatMessages(uid, role, email, setChatMessages),
      subscribePklSettings(setPklSettings),
      subscribeMasterDatabasePkl(uid, role, email, setMasterSiswa),
      subscribeMasterRoleRegistry(role, setMasterRoleRegistry),
      subscribeMitraDudi(uid, role, email, setMitraDudi),
      subscribePengajuanDudi(uid, role, setPengajuanList),
      subscribeLaporanKendala(uid, role, setLaporanKendalaList),
      subscribeSertifikatPkl(uid, role, setSertifikatList),
      ...subscribeAdminRegistry(uid, role, isBootstrap, {
        onUsers: setUsers,
        onSiswaProfiles: setSiswaProfiles,
        onGuruProfiles: setGuruProfiles,
        onDudiProfiles: setDudiProfiles,
        onAdminProfiles: setAdminProfiles,
        onAuditLogs: setAuditLogs,
      }),
    ];

    return () => {
      cancelled = true;
      unsubs.forEach((u) => u());
    };
  }, [firebaseUser, userAuth, adminGateToken]);

  useEffect(() => {
    if (!userAuth || userAuth.role !== 'admin' || !adminGateToken) return;
    const totalSources =
      masterSiswa.length +
      siswaProfiles.length +
      guruProfiles.length +
      masterRoleRegistry.length;
    if (totalSources === 0) return;

    const sig = `${userAuth.uid}:${masterSiswa.length}:${siswaProfiles.length}:${guruProfiles.length}:${masterRoleRegistry.length}`;
    if (sig === syncedMasterSig) return;

    const existingIds = new Set(masterRoleRegistry.map((m) => m.id));
    setSyncedMasterSig(sig);
    void syncMissingMasterRoleRegistry({
      adminUid: userAuth.uid,
      masterSiswa,
      siswaProfiles,
      guruProfiles,
      existingRegistryIds: existingIds.size > 0 ? existingIds : undefined,
      existingRegistryItems: masterRoleRegistry,
    }).catch(() => {});
  }, [
    userAuth,
    adminGateToken,
    masterSiswa,
    siswaProfiles,
    guruProfiles,
    masterRoleRegistry,
    syncedMasterSig,
  ]);

  useEffect(() => {
    if (!userAuth || userAuth.role !== 'admin' || !adminGateToken) return;
    if (pklSettings.updatedByUid === 'system') return;
    const kop = pklSettings.kopSurat;
    if (!kop) return;

    const desiredName = (kop.namaSekolah || '').trim();
    const desiredSub = (kop.subJudul || '').trim();
    const desiredLogo = kop.logoDataUrl || '';
    const sig = `${desiredName}|${desiredSub}|${desiredLogo.length}:${desiredLogo.slice(0, 24)}`;

    const matchesPublic =
      publicBranding &&
      (publicBranding.namaSekolah || '').trim() === desiredName &&
      (publicBranding.subJudul || '').trim() === desiredSub &&
      (publicBranding.logoDataUrl || '') === desiredLogo;

    if (matchesPublic || syncedBrandingSigRef.current === sig) return;
    syncedBrandingSigRef.current = sig;
    void syncPublicSchoolBranding(kop).catch(() => {});
  }, [userAuth, adminGateToken, pklSettings, publicBranding]);

  const effectiveBranding = useMemo<PublicSchoolBranding | null>(() => {
    if (
      firebaseUser &&
      userAuth &&
      pklSettings.updatedByUid !== 'system' &&
      pklSettings.kopSurat
    ) {
      return {
        namaSekolah: pklSettings.kopSurat.namaSekolah,
        subJudul: pklSettings.kopSurat.subJudul,
        logoDataUrl: pklSettings.kopSurat.logoDataUrl,
      };
    }
    return publicBranding;
  }, [firebaseUser, userAuth, pklSettings, publicBranding]);

  const effectiveRole: UserRole =
    userAuth?.role === 'admin'
      ? previewRole
      : userAuth?.role && userAuth.role !== 'unassigned'
        ? userAuth.role
        : 'siswa';

  useEffect(() => {
    const item = MENU_ITEMS.find((m) => m.id === activeMenu);
    if (!item) return;
    if (item.adminOnly && effectiveRole !== 'admin') {
      setActiveMenu('dashboard');
      return;
    }
    if (item.allowedRoles && !item.allowedRoles.includes(effectiveRole)) {
      setActiveMenu('dashboard');
    }
  }, [effectiveRole, activeMenu]);

  // Scope previewed data when Admin inspects Siswa/Guru/DUDI perspectives
  const scopedPlacements = useMemo(() => {
    if (!userAuth || userAuth.role !== 'admin' || effectiveRole === 'admin') {
      return placements;
    }
    if (effectiveRole === 'siswa') {
      const target =
        placements.find((p) => p.id === selectedPlacementId) || placements[0];
      return target ? [target] : [];
    }
    return placements;
  }, [placements, userAuth, effectiveRole, selectedPlacementId]);

  const scopedPlacementIds = useMemo(
    () => new Set(scopedPlacements.map((p) => p.id)),
    [scopedPlacements]
  );

  const scopedAbsensi = useMemo(() => {
    if (userAuth?.role !== 'admin' || effectiveRole !== 'siswa') return absensiList;
    return absensiList.filter((a) => scopedPlacementIds.has(a.penempatanId));
  }, [absensiList, userAuth, effectiveRole, scopedPlacementIds]);

  const scopedJurnal = useMemo(() => {
    if (userAuth?.role !== 'admin' || effectiveRole !== 'siswa') return jurnalList;
    return jurnalList.filter((j) => scopedPlacementIds.has(j.penempatanId));
  }, [jurnalList, userAuth, effectiveRole, scopedPlacementIds]);

  const scopedKunjungan = useMemo(() => {
    if (userAuth?.role !== 'admin' || effectiveRole !== 'siswa') return kunjunganList;
    return kunjunganList.filter((k) => scopedPlacementIds.has(k.penempatanId));
  }, [kunjunganList, userAuth, effectiveRole, scopedPlacementIds]);

  const scopedPenilaian = useMemo(() => {
    if (userAuth?.role !== 'admin' || effectiveRole !== 'siswa') return penilaianList;
    return penilaianList.filter((n) => scopedPlacementIds.has(n.penempatanId));
  }, [penilaianList, userAuth, effectiveRole, scopedPlacementIds]);

  const scopedPengajuanList = useMemo(() => {
    if (userAuth?.role !== 'admin' || effectiveRole !== 'siswa') return pengajuanList;
    const targetPlacement =
      placements.find((p) => p.id === selectedPlacementId) || placements[0];
    if (!targetPlacement) return [];
    return pengajuanList.filter((pg) => pg.siswaUid === targetPlacement.siswaUid);
  }, [pengajuanList, placements, selectedPlacementId, userAuth, effectiveRole]);

  const scopedSertifikatList = useMemo(() => {
    if (userAuth?.role !== 'admin' || effectiveRole !== 'siswa') return sertifikatList;
    const targetPlacement =
      placements.find((p) => p.id === selectedPlacementId) || placements[0];
    if (!targetPlacement) return [];
    const targetName = targetPlacement.siswaName.trim().toLowerCase();
    return sertifikatList.filter(
      (cert) =>
        (targetPlacement.siswaUid && cert.siswaUid === targetPlacement.siswaUid) ||
        cert.siswaName.trim().toLowerCase() === targetName
    );
  }, [sertifikatList, placements, selectedPlacementId, userAuth, effectiveRole]);

  const scopedMasterSiswa = useMemo(() => {
    if (!userAuth || userAuth.role !== 'admin' || effectiveRole === 'admin') {
      return masterSiswa;
    }
    const targetPlacement =
      placements.find((p) => p.id === selectedPlacementId) || placements[0];

    if (effectiveRole === 'siswa') {
      if (!targetPlacement) return masterSiswa.slice(0, 1);
      const matched = masterSiswa.filter(
        (s) =>
          (targetPlacement.siswaUid && s.siswaUid === targetPlacement.siswaUid) ||
          s.namaSiswa.trim().toLowerCase() ===
            targetPlacement.siswaName.trim().toLowerCase()
      );
      return matched.length > 0 ? matched : masterSiswa.slice(0, 1);
    }

    if (effectiveRole === 'dudi') {
      const targetDudiUid = targetPlacement?.dudiUid || 'dudi_astra_02';
      const targetCompany = (targetPlacement?.perusahaanName || '').toLowerCase();
      const matched = masterSiswa.filter(
        (s) =>
          (targetDudiUid && s.dudiUid === targetDudiUid) ||
          (targetCompany && s.namaPerusahaan.toLowerCase() === targetCompany)
      );
      return matched.length > 0 ? matched : masterSiswa.slice(0, 2);
    }

    if (effectiveRole === 'guru') {
      const targetGuruUid = targetPlacement?.guruUid;
      const matched = masterSiswa.filter(
        (s) =>
          (targetGuruUid && s.guruUid === targetGuruUid) || Boolean(s.guruUid)
      );
      return matched.length > 0 ? matched : masterSiswa.slice(0, 3);
    }

    return masterSiswa;
  }, [masterSiswa, placements, selectedPlacementId, userAuth, effectiveRole]);

  const scopedMitraDudi = useMemo(() => {
    if (!userAuth || userAuth.role !== 'admin' || effectiveRole === 'admin') {
      return mitraDudi;
    }
    if (effectiveRole === 'siswa' || effectiveRole === 'guru') {
      return mitraDudi;
    }
    if (effectiveRole === 'dudi') {
      const targetPlacement =
        placements.find((p) => p.id === selectedPlacementId) || placements[0];
      const targetDudiUid = targetPlacement?.dudiUid || 'dudi_astra_02';
      const targetCompany = (targetPlacement?.perusahaanName || '').toLowerCase();
      const matched = mitraDudi.filter(
        (d) =>
          (targetDudiUid && d.dudiUid === targetDudiUid) ||
          (targetCompany && d.namaPerusahaan.toLowerCase() === targetCompany)
      );
      return matched.length > 0 ? matched : mitraDudi.slice(0, 1);
    }
    return mitraDudi;
  }, [mitraDudi, placements, selectedPlacementId, userAuth, effectiveRole]);

  const unreadNotifCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications]
  );

  const revisionCount = useMemo(
    () => scopedJurnal.filter((j) => j.statusReview === 'perlu_revisi').length,
    [scopedJurnal]
  );

  const handleSeedData = async () => {
    if (!userAuth || seeding) return;
    setSeeding(true);
    try {
      await Promise.all([
        placements.length === 0
          ? seedInitialPklData(userAuth.uid, userAuth.displayName)
          : Promise.resolve(true),
        masterSiswa.length === 0
          ? seedSampleMasterDatabase(
              userAuth.uid,
              userAuth.displayName,
              mitraDudi,
              masterSiswa
            )
          : Promise.resolve({ addedDudi: 0, addedSiswa: 0 }),
      ]);
    } finally {
      setSeeding(false);
    }
  };

  const closeVerifyModal = () => {
    setVerifyCertId(null);
    if (window.location.search.includes('verify=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  if (showSplashScreen) {
    return <SplashScreen onComplete={handleSplashComplete} />;
  }

  if (showWelcomeCover) {
    return (
      <>
        <WelcomeCoverScreen
          onEnterApp={() => setShowWelcomeCover(false)}
          isAuthenticated={Boolean(firebaseUser && userAuth)}
          schoolName={effectiveBranding?.namaSekolah}
          schoolLogoUrl={effectiveBranding?.logoDataUrl}
        />
        <CertificateVerificationModal
          certId={verifyCertId}
          isAuthenticated={Boolean(firebaseUser && userAuth)}
          onClose={closeVerifyModal}
        />
      </>
    );
  }

  if (!authReady) {
    return (
      <div className="min-h-[100dvh] pv-canvas flex items-center justify-center p-6 safe-top safe-bottom safe-x">
        <div className="text-center space-y-3">
          <BrandLogo compact />
          <p className="text-xs pv-text-muted">Memuat ruang kerja PantauVokasi...</p>
        </div>
      </div>
    );
  }

  if (firebaseUser && initError) {
    return (
      <div className="min-h-[100dvh] pv-canvas flex items-center justify-center p-4 sm:p-6 safe-top safe-bottom safe-x">
        <div className="max-w-md w-full pv-surface border rounded-2xl p-6 text-center space-y-4">
          <BrandLogo />
          <h1 className="font-display text-lg font-bold pv-heading">
            Koneksi Database Belum Tersambung
          </h1>
          <p className="text-xs pv-text-secondary leading-relaxed break-words">
            Koneksi jaringan ke layanan basis data sempat terhambat. Klik tombol di bawah untuk mencoba kembali.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void resolveUserProfile(firebaseUser)}
              className="flex-1 min-h-[44px] py-2.5 px-4 rounded-xl pv-btn-primary text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Coba Hubungkan Ulang
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="min-h-[44px] py-2.5 px-4 rounded-xl pv-btn-ghost text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              Keluar
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !userAuth || needsOnboarding || isRoleUnassigned(userAuth.role)) {
    return (
      <AuthGate
        firebaseUser={firebaseUser}
        needsOnboarding={needsOnboarding || Boolean(userAuth && isRoleUnassigned(userAuth.role))}
        wasRoleReset={wasRoleReset}
        schoolBranding={effectiveBranding}
        initialOnboardingRole={intendedOnboardingRole}
        externalErrorMsg={roleConflictError}
        onClearExternalError={() => setRoleConflictError('')}
        onBeforeGoogleLogin={(role) => {
          pendingLoginRoleRef.current = role;
          setRoleConflictError('');
        }}
        onCancelGoogleLogin={() => {
          pendingLoginRoleRef.current = null;
        }}
        onRegistered={(created, gateToken) => {
          pendingLoginRoleRef.current = null;
          setIntendedOnboardingRole(null);
          setWasRoleReset(false);
          setRoleConflictError('');
          setUserAuth(created);
          setPreviewRole(
            created.role && created.role !== 'unassigned' ? created.role : 'siswa'
          );
          setNeedsOnboarding(false);
          if (gateToken) {
            setAdminGateToken(gateToken);
          }
        }}
      />
    );
  }

  const activeUserRole: UserRole =
    userAuth.role && userAuth.role !== 'unassigned' ? userAuth.role : 'siswa';

  const handleLockAdminGate = async () => {
    const token = adminGateToken;
    setAdminGateToken(null);
    if (token) {
      await fetch('/api/admin-gate/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
  };

  const handleSignOut = async () => {
    await handleLockAdminGate();
    await signOut(auth);
  };

  if (!userAuth.isActive) {
    return (
      <div className="min-h-[100dvh] pv-canvas flex items-center justify-center p-4 sm:p-6 safe-top safe-bottom safe-x">
        <div className="max-w-md w-full pv-surface border rounded-2xl p-6 text-center space-y-4">
          <BrandLogo />
          <h1 className="font-display text-lg font-bold pv-heading">
            Akun Sedang Ditangguhkan
          </h1>
          <p className="text-xs pv-text-secondary">
            Hubungi Admin Sekolah untuk mengaktifkan kembali akses PantauVokasi Anda.
          </p>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[44px] py-2.5 rounded-xl pv-btn-primary text-xs font-semibold cursor-pointer"
          >
            Keluar
          </button>
        </div>
      </div>
    );
  }

  if (userAuth.role === 'admin' && !adminGateToken) {
    return (
      <AdminSecurityGate
        userAuth={userAuth}
        onUnlocked={(token) => setAdminGateToken(token)}
        onSignOut={() => void handleSignOut()}
      />
    );
  }

  const visibleMenuItems = MENU_ITEMS.filter((m) => {
    if (m.adminOnly && !(userAuth.role === 'admin' && effectiveRole === 'admin')) {
      return false;
    }
    if (m.allowedRoles && !m.allowedRoles.includes(effectiveRole)) {
      return false;
    }
    return true;
  }).map((m) => {
    if (m.id === 'master_pkl') {
      if (effectiveRole === 'guru') {
        return { ...m, label: 'Data PKL Bimbingan', shortLabel: 'Data PKL' };
      }
      if (effectiveRole === 'dudi') {
        return { ...m, label: 'Peserta Magang DUDI', shortLabel: 'Magang' };
      }
      if (effectiveRole === 'siswa') {
        return { ...m, label: 'Status PKL Saya', shortLabel: 'PKL Saya' };
      }
    }
    if (m.id === 'siswa_bimbingan' && effectiveRole !== 'admin') {
      return { ...m, label: 'Daftar Siswa Bimbingan', shortLabel: 'Siswa' };
    }
    if (m.id === 'sertifikat_pkl' && effectiveRole === 'siswa') {
      return { ...m, label: 'Sertifikat PKL Saya', shortLabel: 'Sertifikat' };
    }
    if (m.id === 'dashboard' && effectiveRole !== 'admin') {
      return { ...m, label: 'Dashboard', shortLabel: 'Beranda' };
    }
    return m;
  });
  const mainMenuItems = visibleMenuItems.filter((m) => (m.section || 'utama') === 'utama');
  const externalMenuItems = visibleMenuItems.filter((m) => m.section === 'eksternal');
  const adminMenuGroups = [
    'Ringkasan Dasbor Eksekutif',
    'Manajemen Data Induk',
    'Pengelolaan Penempatan',
    'Pemantauan & Rekapitulasi',
    'Nilai & Sertifikat',
    'Pengaturan Sistem & Akses',
  ]
    .map((groupLabel) => ({
      groupLabel,
      items: visibleMenuItems.filter((m) => m.groupLabel === groupLabel),
    }))
    .filter((g) => g.items.length > 0);
  const activeMenuMeta =
    visibleMenuItems.find((m) => m.id === activeMenu) || visibleMenuItems[0];
  const showChatAction = effectiveRole !== 'dudi';
  const activeRoleMeta = ROLE_META[effectiveRole];
  const ActiveRoleIcon = activeRoleMeta.icon;
  const activeAccountSummary =
    userAuth.role === 'admin' && effectiveRole !== 'admin'
      ? effectiveRole === 'siswa' && scopedPlacements[0]
        ? `Akun: ${userAuth.displayName} (Pratinjau ${scopedPlacements[0].siswaName})`
        : `Akun: ${userAuth.displayName} (Mode Pratinjau)`
      : `Akun: ${userAuth.displayName}`;

  const handleOpenChatForPlacement = (placementId: string) => {
    setSelectedPlacementId(placementId);
    setChatOpen(true);
  };

  const renderMainContent = () => {
    switch (activeMenu) {
      case 'dashboard': {
        const sharedProps = {
          actorUid: userAuth.uid,
          actorName: userAuth.displayName,
          effectiveRole,
          placements: scopedPlacements,
          absensiList: scopedAbsensi,
          jurnalList: scopedJurnal,
          kunjunganList: scopedKunjungan,
          penilaianList: scopedPenilaian,
          notifications,
          chatMessages,
          mitraDudi: scopedMitraDudi,
          masterSiswa: scopedMasterSiswa,
          onNavigate: setActiveMenu,
          onOpenChat: () => setChatOpen(true),
          selectedPlacementId,
          onSelectPlacement: setSelectedPlacementId,
        };

        if (effectiveRole === 'siswa') {
          return <SiswaMobileDashboard {...sharedProps} />;
        }
        if (effectiveRole === 'dudi') {
          return <DudiConciseDashboard {...sharedProps} />;
        }
        if (effectiveRole === 'guru') {
          return <GuruInteractiveDashboard {...sharedProps} />;
        }
        return (
          <AdminControlDashboard
            {...sharedProps}
            users={users}
            siswaProfiles={siswaProfiles}
            guruProfiles={guruProfiles}
            dudiProfiles={dudiProfiles}
            adminProfiles={adminProfiles}
            auditLogs={auditLogs}
            masterSiswa={masterSiswa}
            mitraDudi={mitraDudi}
            pklSettings={pklSettings}
            pengajuanList={pengajuanList}
            laporanKendalaList={laporanKendalaList}
            sertifikatList={sertifikatList}
            onSeedData={handleSeedData}
            seeding={seeding}
          />
        );
      }

      case 'master_pkl':
        return (
          <MasterDataPklView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            actorEmail={firebaseUser.email || userAuth.email}
            effectiveRole={effectiveRole}
            actualRole={activeUserRole}
            masterSiswa={scopedMasterSiswa}
            mitraDudi={scopedMitraDudi}
            settings={pklSettings}
            siswaProfiles={siswaProfiles}
          />
        );

      case 'siswa_bimbingan':
        return (
          <SiswaBimbinganView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            effectiveRole={effectiveRole}
            actualRole={activeUserRole}
            placements={scopedPlacements}
            users={users}
            siswaProfiles={siswaProfiles}
            guruProfiles={guruProfiles}
            dudiProfiles={dudiProfiles}
            adminProfiles={adminProfiles}
            mitraDudi={scopedMitraDudi}
            pklSettings={pklSettings}
            masterRoleRegistry={masterRoleRegistry}
            auditLogs={auditLogs}
            onOpenChatForPlacement={handleOpenChatForPlacement}
          />
        );

      case 'guru_pembimbing':
        return (
          <GuruPembimbingView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            guruProfiles={guruProfiles}
            users={users}
            placements={placements}
            masterSiswa={masterSiswa}
            onSeedData={handleSeedData}
            seeding={seeding}
          />
        );

      case 'pembimbing_dudi':
        return (
          <PembimbingDudiView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            dudiProfiles={dudiProfiles}
            users={users}
            placements={placements}
            masterSiswa={masterSiswa}
            mitraDudi={mitraDudi}
            settings={pklSettings}
            onSeedData={handleSeedData}
            seeding={seeding}
          />
        );

      case 'pengajuan_dudi':
        return (
          <PengajuanDudiView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            effectiveRole={effectiveRole}
            pengajuanList={scopedPengajuanList}
            mitraDudi={mitraDudi}
            placements={scopedPlacements}
            masterSiswa={scopedMasterSiswa}
            settings={pklSettings}
          />
        );

      case 'cetak_surat':
        return (
          <CetakSuratAdminView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            masterSiswa={masterSiswa}
            mitraDudi={mitraDudi}
            guruProfiles={guruProfiles}
            settings={pklSettings}
          />
        );

      case 'absensi':
        return (
          <MonitoringAbsensiView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            effectiveRole={effectiveRole}
            placements={scopedPlacements}
            absensiList={scopedAbsensi}
            mitraDudi={scopedMitraDudi}
            masterSiswa={scopedMasterSiswa}
          />
        );

      case 'jurnal':
        return (
          <ReviewJurnalView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            effectiveRole={effectiveRole}
            placements={scopedPlacements}
            jurnalList={scopedJurnal}
          />
        );

      case 'kunjungan':
        return (
          <KunjunganLapanganView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            effectiveRole={effectiveRole}
            placements={scopedPlacements}
            kunjunganList={scopedKunjungan}
          />
        );

      case 'penilaian':
        return (
          <PenilaianPklView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            effectiveRole={effectiveRole}
            placements={scopedPlacements}
            penilaianList={scopedPenilaian}
            pklSettings={pklSettings}
          />
        );

      case 'rekap':
        return (
          <LaporanRekapView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            effectiveRole={effectiveRole}
            placements={scopedPlacements}
            absensiList={scopedAbsensi}
            jurnalList={scopedJurnal}
            kunjunganList={scopedKunjungan}
            penilaianList={scopedPenilaian}
            masterSiswa={scopedMasterSiswa}
            pklSettings={pklSettings}
          />
        );

      case 'sertifikat_pkl':
        return (
          <SertifikatPklView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            effectiveRole={effectiveRole}
            masterSiswa={scopedMasterSiswa}
            sertifikatList={scopedSertifikatList}
            settings={pklSettings}
          />
        );

      case 'pengaturan_sistem':
        return (
          <PengaturanSistemAdminView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            settings={pklSettings}
            users={users}
            masterSiswa={masterSiswa}
            siswaProfiles={siswaProfiles}
            onNavigate={setActiveMenu}
          />
        );

      case 'reset_akun':
        return (
          <ResetAkunAdminView
            actorUid={userAuth.uid}
            actorName={userAuth.displayName}
            users={users}
            siswaProfiles={siswaProfiles}
            guruProfiles={guruProfiles}
            dudiProfiles={dudiProfiles}
            adminProfiles={adminProfiles}
            masterSiswa={masterSiswa}
            penempatan={placements}
            absensi={absensiList}
            jurnal={jurnalList}
            penilaian={penilaianList}
            auditLogs={auditLogs}
          />
        );
    }
  };

  return (
    <div className="min-h-[100dvh] pv-cover-backdrop pv-dashboard-backdrop flex flex-col">
      {/* Top Bar: Logo top-left, Role-Colored Active Account & Dashboard Indicator center, Actions right */}
      <header className="sticky top-0 z-30 border-b pv-header safe-top safe-x print:hidden">
        <div className="min-h-[56px] md:min-h-[68px] py-1.5 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <BrandLogo compact={effectiveRole === 'siswa'} />
          </div>

          <div className="hidden md:flex flex-1 justify-center min-w-0 px-2">
            <div
              data-role={effectiveRole}
              className="pv-role-banner rounded-xl px-3.5 lg:px-4 py-1.5 flex items-center gap-3 min-w-0 max-w-xl"
            >
              <div className="w-9 h-9 rounded-lg pv-role-icon flex items-center justify-center shrink-0">
                <ActiveRoleIcon className="w-5 h-5" />
              </div>
              <div className="min-w-0 leading-tight">
                <div className="font-display text-base lg:text-[17px] font-extrabold tracking-tight pv-role-title truncate">
                  {activeRoleMeta.dashboardTitle}
                </div>
                <div className="text-xs font-medium opacity-90 truncate">
                  {activeAccountSummary}
                  <span aria-hidden="true"> · </span>
                  <span>{activeMenuMeta.label}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeSwitcher />

            {showChatAction && (
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                aria-label="Buka Chat Internal"
                className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3 rounded-xl pv-btn-ghost text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <MessageSquare className="w-4 h-4 pv-accent-text" />
                <span className="hidden sm:inline">Chat</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Buka Notifikasi"
              className="relative min-h-[40px] min-w-[40px] px-2.5 rounded-xl pv-btn-ghost flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Bell className="w-4 h-4 pv-heading" />
              {unreadNotifCount > 0 && (
                <span className="font-mono text-[11px] font-bold text-[var(--pv-warn-accent)] tabular-nums">
                  {unreadNotifCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              title={`Keluar (${userAuth.displayName})`}
              aria-label="Keluar"
              className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3 rounded-xl pv-btn-primary text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-[var(--pv-accent-icon-on-primary)]" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </div>

        {/* Mobile (< md) compact role-colored active account strip */}
        <div
          data-role={effectiveRole}
          className="md:hidden px-3 py-1.5 pv-role-banner border-x-0 border-b-0 flex items-center justify-between gap-2 min-w-0"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-6 h-6 rounded-md pv-role-icon flex items-center justify-center shrink-0">
              <ActiveRoleIcon className="w-3.5 h-3.5" />
            </span>
            <span className="font-display text-sm font-extrabold tracking-tight pv-role-title truncate">
              {activeRoleMeta.label}
            </span>
          </div>
          <span className="text-[11px] font-semibold opacity-90 truncate max-w-[46%] text-right">
            {userAuth.displayName}
          </span>
        </div>
      </header>

      <div className="flex-1 flex min-w-0">
        {/* Tablet (Medium): Docked Navigation Rail (768px - 1023px) */}
        <aside
          aria-label="Navigasi Tablet"
          className="hidden md:flex lg:hidden w-20 shrink-0 pv-nav border-r flex-col justify-between sticky top-[68px] h-[calc(100dvh-68px)] overflow-y-auto py-3 px-1.5 print:hidden"
        >
          <div className="space-y-1">
            {mainMenuItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeMenu === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  onClick={() => setActiveMenu(item.id)}
                  className={`relative w-full min-h-[54px] px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                    isActive
                      ? 'pv-btn-primary'
                      : 'pv-text-secondary hover:bg-[var(--pv-surface-subtle)] hover:text-[var(--pv-text-heading)]'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[var(--pv-accent-icon-on-primary)]' : 'pv-text-muted'
                    }`}
                  />
                  <span className="truncate max-w-full leading-tight">
                    {item.shortLabel}
                  </span>
                  {item.id === 'jurnal' && revisionCount > 0 && (
                    <span
                      className={`absolute top-1.5 right-1.5 font-mono text-[10px] font-bold tabular-nums ${
                        isActive
                          ? 'text-[var(--pv-on-primary)]'
                          : 'text-[var(--pv-warn-accent)]'
                      }`}
                    >
                      {revisionCount}
                    </span>
                  )}
                </button>
              );
            })}

            {externalMenuItems.length > 0 && (
              <div className="pt-2 mt-2 border-t pv-divider space-y-1">
                {externalMenuItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeMenu === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      onClick={() => setActiveMenu(item.id)}
                      className={`relative w-full min-h-[54px] px-1 py-2 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-semibold transition-colors cursor-pointer ${
                        isActive
                          ? 'pv-btn-primary'
                          : 'pv-text-secondary hover:bg-[var(--pv-surface-subtle)] hover:text-[var(--pv-text-heading)]'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[var(--pv-accent-icon-on-primary)]' : 'pv-text-muted'
                        }`}
                      />
                      <span className="truncate max-w-full leading-tight">
                        {item.shortLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            title={`${userAuth.displayName} (${ROLE_LABELS[activeUserRole]})`}
            className="pt-3 border-t pv-divider flex flex-col items-center text-center gap-1 px-1"
          >
            <div className="w-8 h-8 rounded-lg pv-accent-soft font-display text-xs font-bold flex items-center justify-center uppercase">
              {userAuth.displayName.slice(0, 2)}
            </div>
            <span className="text-[10px] font-medium pv-accent-text truncate max-w-full capitalize">
              {activeUserRole}
            </span>
          </div>
        </aside>

        {/* Laptop/Desktop (Expanded): Docked Left Navigation Drawer (1024px+) */}
        <aside
          aria-label="Navigasi Utama"
          className="hidden lg:flex w-64 xl:w-72 shrink-0 pv-nav border-r flex-col justify-between sticky top-[68px] h-[calc(100dvh-68px)] overflow-y-auto print:hidden"
        >
          <div className="p-4 space-y-4">
            {effectiveRole === 'admin' ? (
              adminMenuGroups.map((group) => (
                <div key={group.groupLabel} className="space-y-1">
                  <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider pv-text-muted">
                    {group.groupLabel}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeMenu === item.id;
                    const pendingAjuan =
                      item.id === 'pengajuan_dudi'
                        ? pengajuanList.filter((p) => p.status === 'menunggu').length
                        : 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveMenu(item.id)}
                        className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-left text-xs font-semibold flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                          isActive
                            ? 'pv-btn-primary'
                            : 'pv-text-secondary hover:bg-[var(--pv-surface-subtle)] hover:text-[var(--pv-text-heading)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive
                                ? 'text-[var(--pv-accent-icon-on-primary)]'
                                : 'pv-text-muted'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'jurnal' && revisionCount > 0 && (
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              isActive
                                ? 'text-[var(--pv-on-primary)]'
                                : 'text-[var(--pv-warn-accent)]'
                            }`}
                          >
                            {revisionCount}
                          </span>
                        )}
                        {pendingAjuan > 0 && (
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              isActive
                                ? 'text-[var(--pv-on-primary)]'
                                : 'text-[var(--pv-warn-accent)]'
                            }`}
                          >
                            {pendingAjuan}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            ) : (
              <>
                <div className="space-y-1">
                  <div className="px-3 py-2 text-[11px] font-semibold pv-text-muted">
                    Menu Utama PKL
                  </div>
                  {mainMenuItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeMenu === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setActiveMenu(item.id)}
                        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                          isActive
                            ? 'pv-btn-primary'
                            : 'pv-text-secondary hover:bg-[var(--pv-surface-subtle)] hover:text-[var(--pv-text-heading)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              isActive
                                ? 'text-[var(--pv-accent-icon-on-primary)]'
                                : 'pv-text-muted'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.id === 'jurnal' && revisionCount > 0 && (
                          <span
                            className={`font-mono text-[11px] tabular-nums shrink-0 ${
                              isActive
                                ? 'text-[var(--pv-on-primary)]'
                                : 'text-[var(--pv-warn-accent)]'
                            }`}
                          >
                            {revisionCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {externalMenuItems.length > 0 && (
                  <div className="mt-4 pt-4 border-t pv-divider space-y-1">
                    <div className="px-3 py-1.5 text-[11px] font-semibold pv-text-muted">
                      Direktori Mitra Industri
                    </div>
                    {externalMenuItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeMenu === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setActiveMenu(item.id)}
                          className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-left text-xs font-semibold flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                            isActive
                              ? 'pv-btn-primary'
                              : 'pv-text-secondary hover:bg-[var(--pv-surface-subtle)] hover:text-[var(--pv-text-heading)]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                isActive
                                  ? 'text-[var(--pv-accent-icon-on-primary)]'
                                  : 'pv-text-muted'
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="p-4 border-t pv-divider text-xs space-y-1">
            <div className="font-semibold pv-heading truncate">
              {userAuth.displayName}
            </div>
            <div className="text-[11px] pv-text-muted truncate">{userAuth.email}</div>
            <div className="text-[11px] font-medium pv-accent-text">
              {ROLE_LABELS[activeUserRole]}
            </div>
          </div>
        </aside>

        {/* Main Content Viewport: Fluid max-w-[1200px] centered container with safe-area bottom clearance */}
        <main className="flex-1 min-w-0 safe-b-main safe-x overflow-y-auto print:overflow-visible print:p-0">
          <div className="w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5 sm:space-y-6 print:max-w-none print:p-0 print:m-0 print:space-y-0">
            {/* Workspace Toolbar & Admin Role Perspective Switcher */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 print:hidden">
              <div className="min-w-0">
                <h1 className="font-display text-lg sm:text-2xl font-bold pv-cover-heading tracking-tight break-words drop-shadow-[0_2px_10px_rgba(4,16,33,0.45)]">
                  {activeMenuMeta.label}
                </h1>
                <p className="text-xs pv-cover-tagline font-medium mt-0.5 break-words">
                  {ROLE_LABELS[effectiveRole]} · Sinergi, Pantau Tepat, Vokasi Hebat.
                </p>
              </div>

              {userAuth.role === 'admin' && (
                <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
                  <div className="flex flex-wrap items-center gap-1 p-1 pv-surface border rounded-xl w-full sm:w-auto">
                    {(
                      [
                        { id: 'admin', label: 'Admin Sekolah' },
                        { id: 'guru', label: 'Guru' },
                        { id: 'dudi', label: 'DUDI' },
                        { id: 'siswa', label: 'Siswa' },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        data-role={previewRole === r.id ? r.id : undefined}
                        onClick={() => setPreviewRole(r.id)}
                        className={`min-h-[36px] px-3 py-1.5 text-xs rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                          previewRole === r.id
                            ? 'pv-role-banner pv-role-title font-bold shadow-xs'
                            : 'font-semibold pv-text-secondary hover:text-[var(--pv-text-heading)]'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                  {previewRole === 'siswa' && placements.length > 1 && (
                    <select
                      value={selectedPlacementId}
                      onChange={(e) => setSelectedPlacementId(e.target.value)}
                      className="w-full sm:w-auto min-h-[40px] px-3 py-2 text-xs font-medium pv-input border rounded-xl"
                    >
                      {placements.map((p) => (
                        <option key={p.id} value={p.id}>
                          Siswa: {p.siswaName}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleLockAdminGate()}
                    title="Kunci kembali gerbang Admin Sekolah"
                    className="min-h-[40px] px-3 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5 pv-accent-text" />
                    <span>Kunci Admin</span>
                  </button>
                </div>
              )}
            </div>

            {renderMainContent()}
          </div>
        </main>
      </div>

      {/* Compact Mobile (< md): Bottom Navigation Bar across all roles */}
      <nav
        aria-label="Navigasi Bawah HP"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 pv-header border-t safe-bottom safe-x print:hidden"
      >
        <div className="h-14 grid grid-cols-5 items-center px-1">
          {[
            { id: 'dashboard' as MenuId, label: 'Beranda', icon: LayoutDashboard },
            { id: 'absensi' as MenuId, label: 'Absensi', icon: CalendarCheck2 },
            { id: 'jurnal' as MenuId, label: 'Jurnal', icon: BookOpenCheck },
            { id: 'penilaian' as MenuId, label: 'Nilai', icon: Award },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeMenu === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveMenu(tab.id);
                  setMobileMenuOpen(false);
                }}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  active ? 'pv-accent-text' : 'pv-text-muted'
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="text-[10px] font-semibold tracking-tight leading-none truncate max-w-full">
                  {tab.label}
                </span>
                {tab.id === 'jurnal' && revisionCount > 0 && (
                  <span className="absolute top-1 right-3 font-mono text-[10px] font-bold text-[var(--pv-warn-accent)] tabular-nums">
                    {revisionCount}
                  </span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
              mobileMenuOpen ||
              activeMenu === 'master_pkl' ||
              activeMenu === 'siswa_bimbingan' ||
              activeMenu === 'guru_pembimbing' ||
              activeMenu === 'pembimbing_dudi' ||
              activeMenu === 'pengajuan_dudi' ||
              activeMenu === 'cetak_surat' ||
              activeMenu === 'kunjungan' ||
              activeMenu === 'rekap' ||
              activeMenu === 'sertifikat_pkl' ||
              activeMenu === 'pengaturan_sistem' ||
              activeMenu === 'reset_akun'
                ? 'pv-accent-text'
                : 'pv-text-muted'
            }`}
          >
            <Menu className="w-5 h-5 shrink-0" />
            <span className="text-[10px] font-semibold tracking-tight leading-none">
              Menu
            </span>
          </button>
        </div>
      </nav>

      {/* Compact Mobile Bottom Sheet for all menus + quick theme switcher */}
      {mobileMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-full max-h-[84dvh] pv-surface-elevated border-t rounded-t-3xl p-5 safe-bottom safe-x flex flex-col gap-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1.5 bg-[var(--pv-border-strong)] rounded-full mx-auto shrink-0" />
            <div className="flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="font-display text-sm font-bold pv-heading">
                  Semua Menu PantauVokasi
                </h2>
                <p className="text-[11px] pv-text-muted truncate">
                  {userAuth.displayName} · {ROLE_LABELS[effectiveRole]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup Menu"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl pv-text-muted hover:bg-[var(--pv-surface-subtle)] shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="shrink-0 pb-1 border-b pv-divider">
              <ThemeSwitcher variant="grid" />
            </div>

            <div className="space-y-3 overflow-y-auto pr-0.5">
              {effectiveRole === 'admin' ? (
                adminMenuGroups.map((group) => (
                  <div key={group.groupLabel} className="space-y-1.5">
                    <div className="px-1 text-[10px] font-bold uppercase tracking-wider pv-text-muted">
                      {group.groupLabel}
                    </div>
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeMenu === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveMenu(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full min-h-[46px] px-4 rounded-xl flex items-center justify-between gap-3 text-xs font-semibold cursor-pointer ${
                            isActive
                              ? 'pv-btn-primary'
                              : 'pv-surface-subtle pv-text hover:opacity-90'
                          }`}
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                isActive
                                  ? 'text-[var(--pv-accent-icon-on-primary)]'
                                  : 'pv-text-muted'
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.id === 'jurnal' && revisionCount > 0 && (
                            <span
                              className={`font-mono text-[11px] tabular-nums shrink-0 ${
                                isActive
                                  ? 'text-[var(--pv-on-primary)]'
                                  : 'text-[var(--pv-warn-accent)]'
                              }`}
                            >
                              {revisionCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              ) : (
                <>
                  <div className="space-y-1.5">
                    <div className="px-1 text-[11px] font-semibold pv-text-muted">
                      Menu Utama PKL
                    </div>
                    {mainMenuItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = activeMenu === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveMenu(item.id);
                            setMobileMenuOpen(false);
                          }}
                          className={`w-full min-h-[48px] px-4 rounded-xl flex items-center justify-between gap-3 text-xs font-semibold cursor-pointer ${
                            isActive
                              ? 'pv-btn-primary'
                              : 'pv-surface-subtle pv-text hover:opacity-90'
                          }`}
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <Icon
                              className={`w-4 h-4 shrink-0 ${
                                isActive ? 'text-[var(--pv-accent-icon-on-primary)]' : 'pv-text-muted'
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          {item.id === 'jurnal' && revisionCount > 0 && (
                            <span
                              className={`font-mono text-[11px] tabular-nums shrink-0 ${
                                isActive
                                  ? 'text-[var(--pv-on-primary)]'
                                  : 'text-[var(--pv-warn-accent)]'
                              }`}
                            >
                              {revisionCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {externalMenuItems.length > 0 && (
                    <div className="pt-3 border-t pv-divider space-y-1.5">
                      <div className="px-1 text-[11px] font-semibold pv-text-muted">
                        Direktori Mitra Industri
                      </div>
                      {externalMenuItems.map((item) => {
                        const Icon = item.icon;
                        const isActive = activeMenu === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setActiveMenu(item.id);
                              setMobileMenuOpen(false);
                            }}
                            className={`w-full min-h-[48px] px-4 rounded-xl flex items-center justify-between gap-3 text-xs font-semibold cursor-pointer ${
                              isActive
                                ? 'pv-btn-primary'
                                : 'pv-surface-subtle pv-text hover:opacity-90'
                            }`}
                          >
                            <span className="flex items-center gap-3 min-w-0">
                              <Icon
                                className={`w-4 h-4 shrink-0 ${
                                  isActive
                                    ? 'text-[var(--pv-accent-icon-on-primary)]'
                                    : 'pv-text-muted'
                                }`}
                              />
                              <span className="truncate">{item.label}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <NotificationDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        actorUid={userAuth.uid}
        notifications={notifications}
        onNavigateToJurnal={() => setActiveMenu('jurnal')}
        onOpenChat={() => setChatOpen(true)}
      />

      <InternalChatPanel
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        actorUid={userAuth.uid}
        actorName={userAuth.displayName}
        effectiveRole={effectiveRole}
        placements={scopedPlacements}
        messages={chatMessages}
        selectedPlacementId={selectedPlacementId}
        onSelectPlacement={setSelectedPlacementId}
      />

      <CertificateVerificationModal
        certId={verifyCertId}
        isAuthenticated={Boolean(firebaseUser && userAuth)}
        onClose={closeVerifyModal}
      />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <PantauVokasiApp />
      </ErrorBoundary>
    </ThemeProvider>
  );
}
