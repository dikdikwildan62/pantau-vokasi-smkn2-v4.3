import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import {
  auth,
  db,
  handleFirestoreError,
  isBootstrapAdminEmail,
  OperationType,
} from './firebase';
import {
  isRoleUnassigned,
  type AbsensiPKL,
  type AdminProfile,
  type AspekNilaiBobot,
  type ChatMessage,
  type DudiProfile,
  type GelombangPkl,
  type GuruProfile,
  type JurnalHarian,
  type KopSuratSettings,
  type KuotaJurusanItem,
  type KunjunganLapangan,
  type LaporanKendala,
  type MasterRoleRegistry,
  type MasterSiswaPKL,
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
  type UserRoleOrReset,
} from '../types/pkl';
import type { ExcelImportPreview } from './pklExcel';
import type { ParsedDudiSyncRow, ParsedGuruSyncRow } from './pembimbingExcel';
import { computeMasterRegistryId, normalizePersonName } from './masterRegistry';
import {
  buildSampleMasterSiswa,
  buildSampleMitraDudi,
  DEFAULT_ASPEK_NILAI,
  DEFAULT_GELOMBANG_LIST,
  DEFAULT_KOP_SURAT,
  DEFAULT_PKL_SETTINGS,
  MAX_DUDI_CAPACITY,
  MAX_SISWA_CAPACITY,
} from './pklMaster';
import {
  DEFAULT_RADIUS_TOLERANSI_METER,
  isSafeImageDataUrl,
} from './presensiUtils';
import { sanitizeSafeText, type PantauVokasiBackupData } from './security';

function clampStr(val: string, maxLen: number): string {
  return sanitizeSafeText(val, maxLen);
}

function sanitizeOptionalUid(val: string | undefined): string {
  const clean = (val || '').trim();
  if (!clean) return '';
  return /^[a-zA-Z0-9_-]{1,128}$/.test(clean) ? clean : '';
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function todayLocalISO(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function nowHHMM(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function computePredikat(
  nilaiAkhir: number
): 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang' {
  if (nilaiAkhir >= 86) return 'Sangat Baik';
  if (nilaiAkhir >= 75) return 'Baik';
  if (nilaiAkhir >= 60) return 'Cukup';
  return 'Kurang';
}

export async function logSecurityAudit(params: {
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
}): Promise<void> {
  const id = makeDocId('audit');
  const path = `security_audit_logs/${id}`;
  try {
    await setDoc(doc(db, 'security_audit_logs', id), {
      actorUid: params.actorUid,
      actorName: clampStr(params.actorName, 120) || 'Pengguna',
      actorRole: params.actorRole,
      action: clampStr(params.action, 100),
      targetCollection: clampStr(params.targetCollection, 64),
      targetId: clampStr(params.targetId, 128),
      summary: clampStr(params.summary, 300),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fetchUserAuth(uid: string): Promise<UserAuth | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserAuth;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export function subscribeCurrentUserAuth(
  uid: string,
  onData: (userAuth: UserAuth | null) => void
): Unsubscribe {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(snap.data() as UserAuth);
    },
    (err) => handleFirestoreError(err, OperationType.GET, path)
  );
}

export async function bootstrapAdminUser(
  uid: string,
  email: string,
  displayName: string
): Promise<UserAuth> {
  const safeName = clampStr(displayName || email.split('@')[0], 120) || 'Admin Sekolah';
  const safeEmail = clampStr(email, 200).toLowerCase();
  const profileId = `prof_${uid}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'users', uid), {
    uid,
    email: safeEmail,
    displayName: safeName,
    role: 'admin',
    isActive: true,
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users_directory', uid), {
    uid,
    displayName: safeName,
    role: 'admin',
    organization: 'SMK Vokasi Unggul — Administrasi PKL',
    isActive: true,
    updatedBy: uid,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'admins', uid), {
    uid,
    email: safeEmail,
    grantedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'admin_profiles', profileId), {
    uid,
    nip: 'ADM-001',
    fullName: safeName,
    unitKerja: 'SMK Vokasi Unggul — Administrasi PKL',
    jabatan: 'Admin Sekolah Utama',
    updatedBy: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: uid,
      actorName: safeName,
      actorRole: 'admin',
      action: 'BOOTSTRAP_ADMIN',
      targetCollection: 'users',
      targetId: uid,
      summary: `Inisialisasi akun Admin Sekolah terverifikasi (${safeEmail}).`,
    });
    const created = await fetchUserAuth(uid);
    return (
      created || {
        uid,
        email: safeEmail,
        displayName: safeName,
        role: 'admin',
        isActive: true,
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function ensureBootstrapAdminProfile(
  uid: string,
  displayName: string
): Promise<void> {
  const profileId = `prof_${uid}`;
  const ref = doc(db, 'admin_profiles', profileId);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const safeName = clampStr(displayName, 120) || 'Admin Sekolah';
      await setDoc(ref, {
        uid,
        nip: 'ADM-001',
        fullName: safeName,
        unitKerja: 'SMK Vokasi Unggul — Administrasi PKL',
        jabatan: 'Admin Sekolah Utama',
        updatedBy: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal background sync for existing bootstrap admin
  }
}

const ROLE_LABEL_MAP: Record<UserRole, string> = {
  siswa: 'Siswa PKL',
  guru: 'Guru Pembimbing',
  dudi: 'Pembimbing Industri / DUDI',
  admin: 'Admin Sekolah',
};

export function getUserRoleLabel(role: UserRoleOrReset | undefined): string {
  if (!role || role === 'unassigned') return 'Belum Dipilih';
  return ROLE_LABEL_MAP[role] || String(role);
}

export async function registerUserWithProfile(params: {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  siswaData?: {
    nisn: string;
    kelas: string;
    jurusan: string;
    angkatan: string;
  };
  guruData?: {
    nip: string;
    bidangKeahlian: string;
    jabatan: string;
  };
  dudiData?: {
    namaPerusahaan: string;
    bidangUsaha: string;
    jabatan: string;
    kota: string;
  };
  adminData?: {
    nip: string;
    unitKerja: string;
    jabatan: string;
  };
}): Promise<UserAuth> {
  const safeName = clampStr(params.displayName, 120) || 'Pengguna';
  const safeEmail = clampStr(params.email, 200).toLowerCase();
  const profileId = `prof_${params.uid}`;

  const existingUser = await fetchUserAuth(params.uid).catch(() => null);
  if (existingUser && !isRoleUnassigned(existingUser.role)) {
    const existingLabel = getUserRoleLabel(existingUser.role);
    const targetLabel = ROLE_LABEL_MAP[params.role] || params.role;
    throw new Error(
      `Akses ditolak: Alamat email ${safeEmail} sudah terdaftar secara permanen pada peran ${existingLabel} dan tidak dapat digunakan untuk mendaftar atau mengakses peran ${targetLabel}.`
    );
  }

  const isReonboardingFromReset = Boolean(existingUser && isRoleUnassigned(existingUser.role));
  const [existingDirSnap, existingRoleProfileSnap, existingAdminMarkerSnap] =
    isReonboardingFromReset
      ? await Promise.all([
          getDoc(doc(db, 'users_directory', params.uid)).catch(() => null),
          getDoc(doc(db, `${params.role}_profiles`, profileId)).catch(() => null),
          params.role === 'admin'
            ? getDoc(doc(db, 'admins', params.uid)).catch(() => null)
            : Promise.resolve(null),
        ])
      : [null, null, null];

  const batch = writeBatch(db);

  if (isReonboardingFromReset) {
    batch.update(doc(db, 'users', params.uid), {
      displayName: safeName,
      role: params.role,
      isActive: true,
      updatedBy: params.uid,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'users', params.uid), {
      uid: params.uid,
      email: safeEmail,
      displayName: safeName,
      role: params.role,
      isActive: true,
      updatedBy: params.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  let organization = 'SMK Vokasi';
  if (params.role === 'siswa' && params.siswaData) {
    const rawNisn = clampStr(params.siswaData.nisn, 32);
    const safeNisn = rawNisn.length >= 4 ? rawNisn : rawNisn ? `0000${rawNisn}`.slice(0, 32) : '0000';
    const rawKelas = clampStr(params.siswaData.kelas, 40);
    const safeKelas = rawKelas.length >= 2 ? rawKelas : 'XII';
    const rawJurusan = clampStr(params.siswaData.jurusan, 100);
    const safeJurusan = rawJurusan.length >= 2 ? rawJurusan : 'PKL SMK';
    const rawAngkatan = clampStr(params.siswaData.angkatan, 16);
    const safeAngkatan = rawAngkatan.length >= 4 ? rawAngkatan : '2026';
    organization = `${safeKelas} · ${safeJurusan}`;
    const siswaRef = doc(db, 'siswa_profiles', profileId);
    if (existingRoleProfileSnap?.exists()) {
      batch.update(siswaRef, {
        nisn: safeNisn,
        fullName: safeName,
        kelas: safeKelas,
        jurusan: safeJurusan,
        angkatan: safeAngkatan,
        profileStatus: 'verified',
        updatedBy: params.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(siswaRef, {
        uid: params.uid,
        nisn: safeNisn,
        fullName: safeName,
        kelas: safeKelas,
        jurusan: safeJurusan,
        angkatan: safeAngkatan,
        profileStatus: 'verified',
        updatedBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else if (params.role === 'guru' && params.guruData) {
    const rawNip = clampStr(params.guruData.nip, 40);
    const safeNip = rawNip.length >= 4 ? rawNip : rawNip ? `0000${rawNip}`.slice(0, 40) : '0000';
    const rawBidang = clampStr(params.guruData.bidangKeahlian, 120);
    const safeBidang = rawBidang.length >= 2 ? rawBidang : 'Teknologi & Kejuruan';
    const rawJabatan = clampStr(params.guruData.jabatan, 100);
    const safeJabatan = rawJabatan.length >= 2 ? rawJabatan : 'Guru Pembimbing';
    organization = safeBidang;
    const guruRef = doc(db, 'guru_profiles', profileId);
    if (existingRoleProfileSnap?.exists()) {
      batch.update(guruRef, {
        nip: safeNip,
        fullName: safeName,
        bidangKeahlian: safeBidang,
        jabatan: safeJabatan,
        profileStatus: 'verified',
        updatedBy: params.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(guruRef, {
        uid: params.uid,
        nip: safeNip,
        fullName: safeName,
        bidangKeahlian: safeBidang,
        jabatan: safeJabatan,
        profileStatus: 'verified',
        updatedBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else if (params.role === 'dudi' && params.dudiData) {
    const rawPerusahaan = clampStr(params.dudiData.namaPerusahaan, 140);
    const safePerusahaan = rawPerusahaan.length >= 2 ? rawPerusahaan : 'Mitra Industri Vokasi';
    const rawBidang = clampStr(params.dudiData.bidangUsaha, 120);
    const safeBidang = rawBidang.length >= 2 ? rawBidang : 'Teknologi & Industri';
    const rawJabatan = clampStr(params.dudiData.jabatan, 100);
    const safeJabatan = rawJabatan.length >= 2 ? rawJabatan : 'Pembimbing Industri';
    const rawKota = clampStr(params.dudiData.kota, 80);
    const safeKota = rawKota.length >= 2 ? rawKota : 'Indonesia';
    organization = safePerusahaan;
    const dudiRef = doc(db, 'dudi_profiles', profileId);
    if (existingRoleProfileSnap?.exists()) {
      batch.update(dudiRef, {
        namaPerusahaan: safePerusahaan,
        bidangUsaha: safeBidang,
        namaPembimbing: safeName,
        jabatan: safeJabatan,
        kota: safeKota,
        profileStatus: 'verified',
        updatedBy: params.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(dudiRef, {
        uid: params.uid,
        namaPerusahaan: safePerusahaan,
        bidangUsaha: safeBidang,
        namaPembimbing: safeName,
        jabatan: safeJabatan,
        kota: safeKota,
        profileStatus: 'verified',
        updatedBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else if (params.role === 'admin' && params.adminData) {
    const rawNip = clampStr(params.adminData.nip, 40);
    const safeNip = rawNip.length >= 4 ? rawNip : rawNip ? `0000${rawNip}`.slice(0, 40) : 'ADM-002';
    const rawUnit = clampStr(params.adminData.unitKerja, 140);
    const safeUnit = rawUnit.length >= 2 ? rawUnit : 'SMK Vokasi — Pokja PKL';
    const rawJabatan = clampStr(params.adminData.jabatan, 100);
    const safeJabatan = rawJabatan.length >= 2 ? rawJabatan : 'Admin Sekolah';
    organization = safeUnit;
    if (!existingAdminMarkerSnap?.exists()) {
      batch.set(doc(db, 'admins', params.uid), {
        uid: params.uid,
        email: safeEmail,
        grantedAt: serverTimestamp(),
      });
    }
    const adminRef = doc(db, 'admin_profiles', profileId);
    if (existingRoleProfileSnap?.exists()) {
      batch.update(adminRef, {
        nip: safeNip,
        fullName: safeName,
        unitKerja: safeUnit,
        jabatan: safeJabatan,
        profileStatus: 'verified',
        updatedBy: params.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(adminRef, {
        uid: params.uid,
        nip: safeNip,
        fullName: safeName,
        unitKerja: safeUnit,
        jabatan: safeJabatan,
        profileStatus: 'verified',
        updatedBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  if (existingDirSnap?.exists()) {
    batch.update(doc(db, 'users_directory', params.uid), {
      displayName: safeName,
      role: params.role,
      organization: clampStr(organization, 160),
      isActive: true,
      updatedBy: params.uid,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'users_directory', params.uid), {
      uid: params.uid,
      displayName: safeName,
      role: params.role,
      organization: clampStr(organization, 160),
      isActive: true,
      updatedBy: params.uid,
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: params.uid,
      actorName: safeName,
      actorRole: params.role,
      action: isReonboardingFromReset
        ? 'REONBOARD_AFTER_RESET'
        : params.role === 'admin'
          ? 'CLAIM_ADMIN_PROFILE'
          : 'REGISTER_PROFILE',
      targetCollection: 'users',
      targetId: params.uid,
      summary: isReonboardingFromReset
        ? `Pemilihan ulang peran menjadi ${params.role.toUpperCase()} setelah reset akun.`
        : `Registrasi akun baru dengan profil ${params.role.toUpperCase()}.`,
    });
    const created = await fetchUserAuth(params.uid);
    return (
      created || {
        uid: params.uid,
        email: safeEmail,
        displayName: safeName,
        role: params.role,
        isActive: true,
      }
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}`);
  }
}

function getScopedField(role: UserRole): 'siswaUid' | 'guruUid' | 'dudiUid' | null {
  if (role === 'siswa') return 'siswaUid';
  if (role === 'guru') return 'guruUid';
  if (role === 'dudi') return 'dudiUid';
  return null;
}

export function subscribePlacements(
  uid: string,
  role: UserRole,
  _email: string | null | undefined,
  onData: (items: PenempatanPKL[]) => void
): Unsubscribe {
  const path = 'penempatan_pkl';
  const colRef = collection(db, path);
  const q =
    role === 'admin'
      ? colRef
      : query(colRef, where(getScopedField(role) || 'siswaUid', '==', uid));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PenempatanPKL);
      rows.sort((a, b) => a.siswaName.localeCompare(b.siswaName));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAbsensi(
  uid: string,
  role: UserRole,
  _email: string | null | undefined,
  onData: (items: AbsensiPKL[]) => void
): Unsubscribe {
  const path = 'absensi';
  const colRef = collection(db, path);
  const q =
    role === 'admin'
      ? colRef
      : query(colRef, where(getScopedField(role) || 'siswaUid', '==', uid));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AbsensiPKL);
      rows.sort((a, b) => b.tanggal.localeCompare(a.tanggal));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeJurnal(
  uid: string,
  role: UserRole,
  _email: string | null | undefined,
  onData: (items: JurnalHarian[]) => void
): Unsubscribe {
  const path = 'jurnal_harian';
  const colRef = collection(db, path);
  const q =
    role === 'admin'
      ? colRef
      : query(colRef, where(getScopedField(role) || 'siswaUid', '==', uid));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as JurnalHarian);
      rows.sort((a, b) => b.tanggal.localeCompare(a.tanggal));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeKunjungan(
  uid: string,
  role: UserRole,
  _email: string | null | undefined,
  onData: (items: KunjunganLapangan[]) => void
): Unsubscribe {
  const path = 'kunjungan_lapangan';
  const colRef = collection(db, path);
  const q =
    role === 'admin'
      ? colRef
      : query(colRef, where(getScopedField(role) || 'siswaUid', '==', uid));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as KunjunganLapangan);
      rows.sort((a, b) => b.tanggalKunjungan.localeCompare(a.tanggalKunjungan));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribePenilaian(
  uid: string,
  role: UserRole,
  _email: string | null | undefined,
  onData: (items: PenilaianPKL[]) => void
): Unsubscribe {
  const path = 'penilaian_pkl';
  const colRef = collection(db, path);
  const q =
    role === 'admin'
      ? colRef
      : query(colRef, where(getScopedField(role) || 'siswaUid', '==', uid));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PenilaianPKL);
      rows.sort((a, b) => a.siswaName.localeCompare(b.siswaName));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeNotifications(
  uid: string,
  role: UserRole,
  _email: string | null | undefined,
  onData: (items: NotificationItem[]) => void
): Unsubscribe {
  const path = 'notifications';
  const colRef = collection(db, path);
  const q = role === 'admin' ? colRef : query(colRef, where('recipientUid', '==', uid));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as NotificationItem);
      rows.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeChatMessages(
  uid: string,
  role: UserRole,
  _email: string | null | undefined,
  onData: (items: ChatMessage[]) => void
): Unsubscribe {
  const path = 'chat_messages';
  if (role === 'dudi') {
    onData([]);
    return () => {};
  }

  const colRef = collection(db, path);
  const q =
    role === 'admin'
      ? colRef
      : query(colRef, where(role === 'guru' ? 'guruUid' : 'siswaUid', '==', uid));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ChatMessage);
      rows.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return ta - tb;
      });
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAdminRegistry(
  uid: string,
  role: UserRole,
  isBootstrap: boolean,
  callbacks: {
    onUsers: (items: UserAuth[]) => void;
    onSiswaProfiles: (items: SiswaProfile[]) => void;
    onGuruProfiles: (items: GuruProfile[]) => void;
    onDudiProfiles: (items: DudiProfile[]) => void;
    onAdminProfiles: (items: AdminProfile[]) => void;
    onAuditLogs: (items: SecurityAuditLog[]) => void;
  }
): Unsubscribe[] {
  if (!isBootstrap && role !== 'admin') return [];

  const unsubs: Unsubscribe[] = [];

  if (isBootstrap || role === 'admin') {
    unsubs.push(
      onSnapshot(
        collection(db, 'users'),
        (snap) => {
          callbacks.onUsers(snap.docs.map((d) => d.data() as UserAuth));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'users')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'siswa_profiles'),
        (snap) => {
          callbacks.onSiswaProfiles(
            snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SiswaProfile)
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'siswa_profiles')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'guru_profiles'),
        (snap) => {
          callbacks.onGuruProfiles(
            snap.docs.map((d) => ({ id: d.id, ...d.data() }) as GuruProfile)
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'guru_profiles')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'dudi_profiles'),
        (snap) => {
          callbacks.onDudiProfiles(
            snap.docs.map((d) => ({ id: d.id, ...d.data() }) as DudiProfile)
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'dudi_profiles')
      )
    );

    unsubs.push(
      onSnapshot(
        collection(db, 'admin_profiles'),
        (snap) => {
          callbacks.onAdminProfiles(
            snap.docs.map((d) => ({ id: d.id, ...d.data() }) as AdminProfile)
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'admin_profiles')
      )
    );
  }

  const auditQuery =
    isBootstrap || role === 'admin'
      ? collection(db, 'security_audit_logs')
      : query(collection(db, 'security_audit_logs'), where('actorUid', '==', uid));

  unsubs.push(
    onSnapshot(
      auditQuery,
      (snap) => {
        const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as SecurityAuditLog);
        rows.sort((a, b) => {
          const ta = a.createdAt?.toMillis?.() ?? 0;
          const tb = b.createdAt?.toMillis?.() ?? 0;
          return tb - ta;
        });
        callbacks.onAuditLogs(rows);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'security_audit_logs')
    )
  );

  return unsubs;
}

// --- Operational Actions ---

function buildMasterAttendanceDelta(
  record: MasterSiswaPKL,
  statusKehadiran: AbsensiPKL['statusKehadiran'],
  direction: 1 | -1
): { hadir: number; sakit: number; izin: number; alpa: number } {
  let hadir = record.hadir || 0;
  let sakit = record.sakit || 0;
  let izin = record.izin || 0;
  let alpa = record.alpa || 0;

  if (statusKehadiran === 'hadir' || statusKehadiran === 'terlambat') {
    hadir = Math.min(1000, Math.max(0, hadir + direction));
  } else if (statusKehadiran === 'sakit') {
    sakit = Math.min(1000, Math.max(0, sakit + direction));
  } else if (statusKehadiran === 'izin' || statusKehadiran === 'tugas_luar') {
    izin = Math.min(1000, Math.max(0, izin + direction));
  } else {
    alpa = Math.min(1000, Math.max(0, alpa + direction));
  }

  return { hadir, sakit, izin, alpa };
}

export async function recordAbsensiCheckIn(params: {
  placement: PenempatanPKL;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  tanggal: string;
  jamMasuk: string;
  statusKehadiran: AbsensiPKL['statusKehadiran'];
  catatanLokasi: string;
  fotoMasukUrl?: string;
  buktiIzinUrl?: string;
  masukLat?: number | null;
  masukLng?: number | null;
  masukJarakMeter?: number | null;
  alasanKetidakhadiran?: string;
  masterSiswaRecord?: MasterSiswaPKL;
}): Promise<void> {
  if (
    params.placement.status !== 'aktif' ||
    !params.placement.dudiUid?.trim() ||
    !params.placement.perusahaanName?.trim() ||
    params.placement.perusahaanName.trim().toLowerCase() === 'belum ditempatkan'
  ) {
    throw new Error(
      'Penempatan DU/DI Anda belum aktif. Tunggu Admin Sekolah menetapkan penempatan industri/DU/DI sebelum melakukan presensi.'
    );
  }
  const id = makeDocId('abs');
  const path = `absensi/${id}`;
  const batch = writeBatch(db);
  const safeTanggal = clampStr(params.tanggal, 10);
  const safeFotoMasuk = isSafeImageDataUrl(params.fotoMasukUrl)
    ? params.fotoMasukUrl
    : '';
  const safeBuktiIzin = isSafeImageDataUrl(params.buktiIzinUrl)
    ? params.buktiIzinUrl
    : '';

  const safeLat =
    typeof params.masukLat === 'number' &&
    Number.isFinite(params.masukLat) &&
    params.masukLat >= -90 &&
    params.masukLat <= 90
      ? Number(params.masukLat.toFixed(6))
      : null;
  const safeLng =
    typeof params.masukLng === 'number' &&
    Number.isFinite(params.masukLng) &&
    params.masukLng >= -180 &&
    params.masukLng <= 180
      ? Number(params.masukLng.toFixed(6))
      : null;
  const safeJarak =
    typeof params.masukJarakMeter === 'number' &&
    Number.isFinite(params.masukJarakMeter) &&
    params.masukJarakMeter >= 0
      ? Math.round(params.masukJarakMeter)
      : null;

  batch.set(doc(db, 'absensi', id), {
    penempatanId: params.placement.id,
    siswaUid: params.placement.siswaUid,
    guruUid: params.placement.guruUid,
    dudiUid: params.placement.dudiUid,
    siswaName: params.placement.siswaName,
    perusahaanName: params.placement.perusahaanName,
    tanggal: safeTanggal,
    jamMasuk: clampStr(params.jamMasuk, 10),
    jamPulang: '',
    statusKehadiran: params.statusKehadiran,
    catatanLokasi: clampStr(params.catatanLokasi, 240),
    verifikasiDudi: 'menunggu',
    fotoMasukUrl: safeFotoMasuk,
    fotoPulangUrl: '',
    buktiIzinUrl: safeBuktiIzin,
    masukLat: safeLat,
    masukLng: safeLng,
    masukJarakMeter: safeJarak,
    pulangLat: null,
    pulangLng: null,
    pulangJarakMeter: null,
    alasanKetidakhadiran: clampStr(params.alasanKetidakhadiran || '', 500),
    updatedBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Synchronize attendance summary automatically to Master Database PKL when authorized
  if (
    params.masterSiswaRecord &&
    (params.actorRole === 'admin' ||
      params.masterSiswaRecord.siswaUid === params.actorUid)
  ) {
    const nextCounts = buildMasterAttendanceDelta(
      params.masterSiswaRecord,
      params.statusKehadiran,
      1
    );
    batch.update(doc(db, 'database_pkl', params.masterSiswaRecord.id), {
      ...nextCounts,
      tglMonitoringTerakhir: safeTanggal,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    });
  }

  // Notify BOTH DUDI supervisor and Guru Pembimbing about incoming attendance
  const attendanceRecipients = Array.from(
    new Set([params.placement.dudiUid, params.placement.guruUid])
  ).filter(Boolean);
  attendanceRecipients.forEach((recipientUid) => {
    const notifId = makeDocId('ntf');
    batch.set(doc(db, 'notifications', notifId), {
      recipientUid,
      actorUid: params.actorUid,
      actorName: clampStr(params.actorName, 120),
      penempatanId: params.placement.id,
      relatedId: id,
      type: 'absensi_baru',
      title: 'Presensi PKL Baru Tercatat',
      message: `${params.placement.siswaName} melakukan presensi (${params.statusKehadiran}) pukul ${params.jamMasuk} di ${params.placement.perusahaanName}.`,
      isRead: false,
      updatedBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function recordAbsensiCheckOut(
  absensiId: string,
  jamPulang: string,
  catatanLokasi: string,
  extra?: {
    actorUid?: string;
    fotoPulangUrl?: string;
    pulangLat?: number | null;
    pulangLng?: number | null;
    pulangJarakMeter?: number | null;
  }
): Promise<void> {
  const path = `absensi/${absensiId}`;
  const resolvedUid = extra?.actorUid || auth.currentUser?.uid || '';
  const safeFotoPulang = isSafeImageDataUrl(extra?.fotoPulangUrl)
    ? extra.fotoPulangUrl
    : '';
  const safeLat =
    typeof extra?.pulangLat === 'number' &&
    Number.isFinite(extra.pulangLat) &&
    extra.pulangLat >= -90 &&
    extra.pulangLat <= 90
      ? Number(extra.pulangLat.toFixed(6))
      : null;
  const safeLng =
    typeof extra?.pulangLng === 'number' &&
    Number.isFinite(extra.pulangLng) &&
    extra.pulangLng >= -180 &&
    extra.pulangLng <= 180
      ? Number(extra.pulangLng.toFixed(6))
      : null;
  const safeJarak =
    typeof extra?.pulangJarakMeter === 'number' &&
    Number.isFinite(extra.pulangJarakMeter) &&
    extra.pulangJarakMeter >= 0
      ? Math.round(extra.pulangJarakMeter)
      : null;

  try {
    await updateDoc(doc(db, 'absensi', absensiId), {
      jamPulang: clampStr(jamPulang, 10),
      catatanLokasi: clampStr(catatanLokasi, 240),
      ...(safeFotoPulang ? { fotoPulangUrl: safeFotoPulang } : {}),
      ...(safeLat !== null ? { pulangLat: safeLat } : {}),
      ...(safeLng !== null ? { pulangLng: safeLng } : {}),
      ...(safeJarak !== null ? { pulangJarakMeter: safeJarak } : {}),
      updatedBy: resolvedUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function verifyAbsensi(
  absensiId: string,
  verifikasiDudi: 'terverifikasi' | 'ditolak',
  syncCtx?: {
    previousVerifikasi?: AbsensiPKL['verifikasiDudi'];
    statusKehadiran?: AbsensiPKL['statusKehadiran'];
    tanggal?: string;
    masterSiswaRecord?: MasterSiswaPKL;
    actorUid?: string;
    actorRole?: UserRole;
  }
): Promise<void> {
  const path = `absensi/${absensiId}`;
  const resolvedUid = syncCtx?.actorUid || auth.currentUser?.uid || '';
  const batch = writeBatch(db);
  batch.update(doc(db, 'absensi', absensiId), {
    verifikasiDudi,
    updatedBy: resolvedUid,
    updatedAt: serverTimestamp(),
  });

  const rec = syncCtx?.masterSiswaRecord;
  const canSync =
    rec &&
    syncCtx?.statusKehadiran &&
    syncCtx.statusKehadiran !== 'alpha' &&
    (syncCtx.actorRole === 'admin' ||
      (syncCtx.actorUid &&
        (rec.guruUid === syncCtx.actorUid || rec.dudiUid === syncCtx.actorUid)));

  if (canSync && rec && syncCtx?.statusKehadiran) {
    const prev = syncCtx.previousVerifikasi || 'menunggu';
    if (prev !== 'ditolak' && verifikasiDudi === 'ditolak') {
      const reduced = buildMasterAttendanceDelta(rec, syncCtx.statusKehadiran, -1);
      batch.update(doc(db, 'database_pkl', rec.id), {
        ...reduced,
        alpa: Math.min(1000, (rec.alpa || 0) + 1),
        tglMonitoringTerakhir: clampStr(syncCtx.tanggal || '', 10) || rec.tglMonitoringTerakhir,
        updatedBy: resolvedUid,
        updatedAt: serverTimestamp(),
      });
    } else if (prev === 'ditolak' && verifikasiDudi === 'terverifikasi') {
      const restored = buildMasterAttendanceDelta(rec, syncCtx.statusKehadiran, 1);
      batch.update(doc(db, 'database_pkl', rec.id), {
        ...restored,
        alpa: Math.max(0, (rec.alpa || 0) - 1),
        tglMonitoringTerakhir: clampStr(syncCtx.tanggal || '', 10) || rec.tglMonitoringTerakhir,
        updatedBy: resolvedUid,
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createJurnalHarian(params: {
  placement: PenempatanPKL;
  actorUid?: string;
  actorName?: string;
  tanggal: string;
  judulKegiatan: string;
  uraianKegiatan: string;
  kompetensi: string;
  jurusan?: string;
  capaianKompetensi?: string[];
  kompetensiManual?: string;
}): Promise<void> {
  const id = makeDocId('jrn');
  const path = `jurnal_harian/${id}`;
  const resolvedActorUid =
    params.actorUid || auth.currentUser?.uid || params.placement.siswaUid;
  const resolvedActorName = clampStr(
    params.actorName || params.placement.siswaName,
    120
  );
  const safeJudul = clampStr(params.judulKegiatan, 160);
  const safeTanggal = clampStr(params.tanggal, 10);
  const safeCapaian = (params.capaianKompetensi || [])
    .map((item) => clampStr(item, 160))
    .filter(Boolean)
    .slice(0, 10);
  const safeManual = clampStr(params.kompetensiManual || '', 160);
  const safeJurusan = clampStr(
    params.jurusan || params.placement.siswaJurusan || '',
    140
  );
  const safeKompetensi =
    clampStr(params.kompetensi || safeCapaian.join(', '), 320) ||
    safeManual ||
    'Kegiatan PKL';
  const batch = writeBatch(db);

  batch.set(doc(db, 'jurnal_harian', id), {
    penempatanId: params.placement.id,
    siswaUid: params.placement.siswaUid,
    guruUid: params.placement.guruUid,
    dudiUid: params.placement.dudiUid,
    siswaName: params.placement.siswaName,
    guruName: params.placement.guruName,
    perusahaanName: params.placement.perusahaanName,
    tanggal: safeTanggal,
    judulKegiatan: safeJudul,
    uraianKegiatan: clampStr(params.uraianKegiatan, 2000),
    kompetensi: safeKompetensi,
    jurusan: safeJurusan,
    capaianKompetensi: safeCapaian,
    kompetensiManual: safeManual,
    statusReview: 'menunggu',
    catatanRevisi: '',
    reviewedByUid: '',
    reviewedByRole: '',
    updatedBy: resolvedActorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Notify BOTH Guru Pembimbing and DUDI supervisor in real time
  const recipients = Array.from(
    new Set([params.placement.guruUid, params.placement.dudiUid])
  ).filter(Boolean);
  recipients.forEach((recipientUid) => {
    const ntfId = makeDocId('ntf');
    batch.set(doc(db, 'notifications', ntfId), {
      recipientUid,
      actorUid: resolvedActorUid,
      actorName: resolvedActorName,
      penempatanId: params.placement.id,
      relatedId: id,
      type: 'jurnal_baru',
      title: `Jurnal Harian Baru: ${params.placement.siswaName}`,
      message: `${params.placement.siswaName} mengirim jurnal "${safeJudul.slice(0, 80)}" (${safeTanggal}) untuk direview.`,
      isRead: false,
      updatedBy: resolvedActorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function resubmitRevisedJurnal(params: {
  jurnal: JurnalHarian;
  actorUid: string;
  actorName: string;
  judulKegiatan: string;
  uraianKegiatan: string;
  kompetensi: string;
  jurusan?: string;
  capaianKompetensi?: string[];
  kompetensiManual?: string;
}): Promise<void> {
  const path = `jurnal_harian/${params.jurnal.id}`;
  const batch = writeBatch(db);
  const isFromRevision = params.jurnal.statusReview === 'perlu_revisi';
  const safeCapaian = (params.capaianKompetensi || [])
    .map((item) => clampStr(item, 160))
    .filter(Boolean)
    .slice(0, 10);
  const safeManual = clampStr(params.kompetensiManual || '', 160);
  const safeJurusan = clampStr(params.jurusan ?? params.jurnal.jurusan ?? '', 140);
  const safeKompetensi =
    clampStr(params.kompetensi || safeCapaian.join(', '), 320) ||
    safeManual ||
    'Kegiatan PKL';

  batch.update(doc(db, 'jurnal_harian', params.jurnal.id), {
    judulKegiatan: clampStr(params.judulKegiatan, 160),
    uraianKegiatan: clampStr(params.uraianKegiatan, 2000),
    kompetensi: safeKompetensi,
    jurusan: safeJurusan,
    capaianKompetensi: safeCapaian,
    kompetensiManual: safeManual,
    statusReview: 'menunggu',
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });

  // Notify both Guru and DUDI that student updated/resubmitted journal
  const recipients = Array.from(
    new Set([params.jurnal.guruUid, params.jurnal.dudiUid])
  ).filter(Boolean);
  recipients.forEach((recipientUid) => {
    const ntfId = makeDocId('ntf');
    batch.set(doc(db, 'notifications', ntfId), {
      recipientUid,
      actorUid: params.actorUid,
      actorName: clampStr(params.actorName, 120),
      penempatanId: params.jurnal.penempatanId,
      relatedId: params.jurnal.id,
      type: isFromRevision ? 'jurnal_revisi' : 'jurnal_baru',
      title: isFromRevision
        ? 'Revisi Jurnal Dikirim Ulang'
        : 'Pembaruan Jurnal Harian Siswa',
      message: `${params.jurnal.siswaName} memperbarui jurnal "${clampStr(params.judulKegiatan, 80)}" untuk direview.`,
      isRead: false,
      updatedBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * Reviews a daily journal and triggers AUTOMATIC notifications for both Siswa & Pembimbing
 * whenever a journal requires revision ('perlu_revisi') or is approved ('disetujui').
 */
export async function reviewJurnalHarian(params: {
  jurnal: JurnalHarian;
  actorUid: string;
  actorName: string;
  actorRole: 'guru' | 'dudi' | 'admin';
  statusReview: 'disetujui' | 'perlu_revisi';
  catatanRevisi: string;
}): Promise<void> {
  const path = `jurnal_harian/${params.jurnal.id}`;
  const batch = writeBatch(db);

  batch.update(doc(db, 'jurnal_harian', params.jurnal.id), {
    statusReview: params.statusReview,
    catatanRevisi: clampStr(params.catatanRevisi, 800),
    reviewedByUid: params.actorUid,
    reviewedByRole: params.actorRole,
    updatedBy: params.actorUid,
    updatedAt: serverTimestamp(),
  });

  if (params.statusReview === 'perlu_revisi') {
    // Automatic notification for Siswa AND Pembimbing (Guru/DUDI)
    const recipients = Array.from(
      new Set([params.jurnal.siswaUid, params.jurnal.guruUid, params.jurnal.dudiUid])
    );

    recipients.forEach((recipientUid) => {
      const ntfId = makeDocId('ntf');
      const isStudent = recipientUid === params.jurnal.siswaUid;
      batch.set(doc(db, 'notifications', ntfId), {
        recipientUid,
        actorUid: params.actorUid,
        actorName: clampStr(params.actorName, 120),
        penempatanId: params.jurnal.penempatanId,
        relatedId: params.jurnal.id,
        type: 'jurnal_revisi',
        title: isStudent
          ? 'Jurnal Perlu Revisi Segera'
          : `Notifikasi Revisi Jurnal: ${params.jurnal.siswaName}`,
        message: isStudent
          ? `Jurnal "${clampStr(params.jurnal.judulKegiatan, 70)}" (${params.jurnal.tanggal}) dikembalikan oleh ${params.actorName}: ${clampStr(params.catatanRevisi, 240)}`
          : `Pembimbing (${params.actorName}) menandai jurnal ${params.jurnal.siswaName} tanggal ${params.jurnal.tanggal} perlu revisi: ${clampStr(params.catatanRevisi, 200)}`,
        isRead: false,
        updatedBy: params.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } else {
    const ntfId = makeDocId('ntf');
    batch.set(doc(db, 'notifications', ntfId), {
      recipientUid: params.jurnal.siswaUid,
      actorUid: params.actorUid,
      actorName: clampStr(params.actorName, 120),
      penempatanId: params.jurnal.penempatanId,
      relatedId: params.jurnal.id,
      type: 'jurnal_disetujui',
      title: 'Jurnal Harian Disetujui',
      message: `Jurnal "${clampStr(params.jurnal.judulKegiatan, 80)}" (${params.jurnal.tanggal}) telah disetujui oleh ${params.actorName}.`,
      isRead: false,
      updatedBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: params.statusReview === 'perlu_revisi' ? 'REVIEW_JURNAL_REVISI' : 'APPROVE_JURNAL',
      targetCollection: 'jurnal_harian',
      targetId: params.jurnal.id,
      summary: `Review jurnal ${params.jurnal.siswaName} (${params.statusReview}) + notifikasi otomatis terkirim.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createKunjunganLapangan(params: {
  placement: PenempatanPKL;
  actorUid: string;
  actorName: string;
  tanggalKunjungan: string;
  metode: 'luring' | 'daring';
  ringkasanTemuan: string;
  rekomendasi: string;
  statusTindakLanjut: 'tercatat' | 'ditindaklanjuti' | 'selesai';
  fotoBuktiUrl?: string;
  beritaAcara?: string;
}): Promise<void> {
  const id = makeDocId('knj');
  const path = `kunjungan_lapangan/${id}`;
  const batch = writeBatch(db);
  const safeFoto = isSafeImageDataUrl(params.fotoBuktiUrl) ? params.fotoBuktiUrl : '';

  batch.set(doc(db, 'kunjungan_lapangan', id), {
    penempatanId: params.placement.id,
    siswaUid: params.placement.siswaUid,
    guruUid: params.placement.guruUid,
    dudiUid: params.placement.dudiUid,
    siswaName: params.placement.siswaName,
    guruName: params.placement.guruName,
    perusahaanName: params.placement.perusahaanName,
    tanggalKunjungan: clampStr(params.tanggalKunjungan, 10),
    metode: params.metode,
    ringkasanTemuan: clampStr(params.ringkasanTemuan, 1500),
    rekomendasi: clampStr(params.rekomendasi, 1000),
    statusTindakLanjut: params.statusTindakLanjut,
    fotoBuktiUrl: safeFoto,
    beritaAcara: clampStr(params.beritaAcara || '', 1500),
    updatedBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const ntfId = makeDocId('ntf');
  batch.set(doc(db, 'notifications', ntfId), {
    recipientUid: params.placement.dudiUid,
    actorUid: params.actorUid,
    actorName: clampStr(params.actorName, 120),
    penempatanId: params.placement.id,
    relatedId: id,
    type: 'kunjungan_baru',
    title: 'Catatan Kunjungan Lapangan',
    message: `Guru Pembimbing mencatat kunjungan (${params.metode}) untuk ${params.placement.siswaName} pada ${params.tanggalKunjungan}.`,
    isRead: false,
    updatedBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateKunjunganLapangan(
  kunjunganId: string,
  payload: {
    actorUid?: string;
    rekomendasi: string;
    statusTindakLanjut: 'tercatat' | 'ditindaklanjuti' | 'selesai';
    fotoBuktiUrl?: string;
    beritaAcara?: string;
  }
): Promise<void> {
  const path = `kunjungan_lapangan/${kunjunganId}`;
  const resolvedUid = payload.actorUid || auth.currentUser?.uid || '';
  const patch: Record<string, unknown> = {
    rekomendasi: clampStr(payload.rekomendasi, 1000),
    statusTindakLanjut: payload.statusTindakLanjut,
    updatedBy: resolvedUid,
    updatedAt: serverTimestamp(),
  };
  if (payload.fotoBuktiUrl !== undefined && isSafeImageDataUrl(payload.fotoBuktiUrl)) {
    patch.fotoBuktiUrl = payload.fotoBuktiUrl;
  }
  if (payload.beritaAcara !== undefined) {
    patch.beritaAcara = clampStr(payload.beritaAcara, 1500);
  }
  try {
    await updateDoc(doc(db, 'kunjungan_lapangan', kunjunganId), patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function upsertPenilaianPKL(params: {
  existingId?: string;
  placement: PenempatanPKL;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  nilaiDisiplin: number;
  nilaiKompetensi: number;
  nilaiKerjasama: number;
  nilaiInisiatif: number;
  nilaiLaporan: number;
  catatanPenilai: string;
  statusFinal: 'draft' | 'final';
}): Promise<void> {
  const avg = Number(
    (
      (params.nilaiDisiplin +
        params.nilaiKompetensi +
        params.nilaiKerjasama +
        params.nilaiInisiatif +
        params.nilaiLaporan) /
      5
    ).toFixed(1)
  );
  const predikat = computePredikat(avg);

  if (params.existingId) {
    const path = `penilaian_pkl/${params.existingId}`;
    const updatePayload: Record<string, unknown> = {
      nilaiAkhir: avg,
      predikat,
      catatanPenilai: clampStr(params.catatanPenilai, 1000),
      statusFinal: params.statusFinal,
      updatedBy: params.actorUid,
      updatedAt: serverTimestamp(),
    };
    if (params.actorRole === 'admin') {
      updatePayload.nilaiDisiplin = params.nilaiDisiplin;
      updatePayload.nilaiKompetensi = params.nilaiKompetensi;
      updatePayload.nilaiKerjasama = params.nilaiKerjasama;
      updatePayload.nilaiInisiatif = params.nilaiInisiatif;
      updatePayload.nilaiLaporan = params.nilaiLaporan;
    } else if (params.actorRole === 'guru') {
      updatePayload.nilaiLaporan = params.nilaiLaporan;
    } else if (params.actorRole === 'dudi') {
      updatePayload.nilaiDisiplin = params.nilaiDisiplin;
      updatePayload.nilaiKompetensi = params.nilaiKompetensi;
      updatePayload.nilaiKerjasama = params.nilaiKerjasama;
      updatePayload.nilaiInisiatif = params.nilaiInisiatif;
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'penilaian_pkl', params.existingId), updatePayload);
    const ntfId = makeDocId('ntf');
    batch.set(doc(db, 'notifications', ntfId), {
      recipientUid: params.placement.siswaUid,
      actorUid: params.actorUid,
      actorName: clampStr(params.actorName, 120),
      penempatanId: params.placement.id,
      relatedId: params.existingId,
      type: 'nilai_masuk',
      title:
        params.statusFinal === 'final'
          ? 'Nilai Akhir PKL Difinalisasi'
          : 'Pembaruan Nilai PKL',
      message: `Nilai PKL Anda (${avg} · ${predikat}) diperbarui oleh ${params.actorName}.`,
      isRead: false,
      updatedBy: params.actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    try {
      await batch.commit();
      await logSecurityAudit({
        actorUid: params.actorUid,
        actorName: params.actorName,
        actorRole: params.actorRole,
        action: 'UPDATE_PENILAIAN_PKL',
        targetCollection: 'penilaian_pkl',
        targetId: params.existingId,
        summary: `Memperbarui nilai ${params.placement.siswaName}: Akhir ${avg} (${predikat}, status ${params.statusFinal}).`,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
    return;
  }

  const id = makeDocId('nl');
  const path = `penilaian_pkl/${id}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'penilaian_pkl', id), {
    penempatanId: params.placement.id,
    siswaUid: params.placement.siswaUid,
    guruUid: params.placement.guruUid,
    dudiUid: params.placement.dudiUid,
    siswaName: params.placement.siswaName,
    guruName: params.placement.guruName,
    perusahaanName: params.placement.perusahaanName,
    nilaiDisiplin: params.nilaiDisiplin,
    nilaiKompetensi: params.nilaiKompetensi,
    nilaiKerjasama: params.nilaiKerjasama,
    nilaiInisiatif: params.nilaiInisiatif,
    nilaiLaporan: params.nilaiLaporan,
    nilaiAkhir: avg,
    predikat,
    catatanPenilai: clampStr(params.catatanPenilai, 1000),
    statusFinal: params.statusFinal,
    updatedBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const ntfId = makeDocId('ntf');
  batch.set(doc(db, 'notifications', ntfId), {
    recipientUid: params.placement.siswaUid,
    actorUid: params.actorUid,
    actorName: clampStr(params.actorName, 120),
    penempatanId: params.placement.id,
    relatedId: id,
    type: 'nilai_masuk',
    title: 'Pembaruan Nilai PKL',
    message: `Nilai PKL Anda (${avg} · ${predikat}) telah diperbarui oleh ${params.actorName}.`,
    isRead: false,
    updatedBy: params.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: params.actorUid,
      actorName: params.actorName,
      actorRole: params.actorRole,
      action: 'CREATE_PENILAIAN_PKL',
      targetCollection: 'penilaian_pkl',
      targetId: id,
      summary: `Input nilai awal ${params.placement.siswaName}: Akhir ${avg} (${predikat}, status ${params.statusFinal}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function markNotificationRead(
  notifId: string,
  actorUid?: string
): Promise<void> {
  const path = `notifications/${notifId}`;
  const resolvedUid = actorUid || auth.currentUser?.uid || '';
  try {
    await updateDoc(doc(db, 'notifications', notifId), {
      isRead: true,
      updatedBy: resolvedUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function sendChatMessage(params: {
  placement: PenempatanPKL;
  senderUid: string;
  senderName: string;
  senderRole: 'siswa' | 'guru' | 'admin';
  receiverUid: string;
  text: string;
}): Promise<void> {
  const id = makeDocId('msg');
  const path = `chat_messages/${id}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'chat_messages', id), {
    penempatanId: params.placement.id,
    senderUid: params.senderUid,
    senderName: clampStr(params.senderName, 120),
    senderRole: params.senderRole,
    receiverUid: params.receiverUid,
    siswaUid: params.placement.siswaUid,
    guruUid: params.placement.guruUid,
    text: clampStr(params.text, 1200),
    isRead: false,
    updatedBy: params.senderUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const ntfId = makeDocId('ntf');
  batch.set(doc(db, 'notifications', ntfId), {
    recipientUid: params.receiverUid,
    actorUid: params.senderUid,
    actorName: clampStr(params.senderName, 120),
    penempatanId: params.placement.id,
    relatedId: id,
    type: 'chat_baru',
    title: `Pesan Baru dari ${params.senderName}`,
    message: clampStr(params.text, 200),
    isRead: false,
    updatedBy: params.senderUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// --- Admin Sekolah Management Functions ---

export async function adminCreatePlacement(params: {
  adminUid: string;
  adminName: string;
  siswa: SiswaProfile;
  guru: GuruProfile;
  dudi: DudiProfile;
  periodeMulai: string;
  periodeSelesai: string;
}): Promise<void> {
  const id = makeDocId('pkl');
  const path = `penempatan_pkl/${id}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'penempatan_pkl', id), {
    siswaUid: params.siswa.uid,
    siswaProfileId: params.siswa.id,
    siswaName: params.siswa.fullName,
    siswaKelas: params.siswa.kelas,
    siswaJurusan: params.siswa.jurusan,
    guruUid: params.guru.uid,
    guruProfileId: params.guru.id,
    guruName: params.guru.fullName,
    dudiUid: params.dudi.uid,
    dudiProfileId: params.dudi.id,
    dudiName: params.dudi.namaPembimbing,
    perusahaanName: params.dudi.namaPerusahaan,
    kota: params.dudi.kota,
    adminUid: params.adminUid,
    periodeMulai: clampStr(params.periodeMulai, 10),
    periodeSelesai: clampStr(params.periodeSelesai, 10),
    status: 'aktif',
    updatedBy: params.adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Real-time notification to Siswa, Guru Pembimbing, and Pembimbing DUDI simultaneously
  const recipients = Array.from(
    new Set([params.siswa.uid, params.guru.uid, params.dudi.uid])
  ).filter(Boolean);
  recipients.forEach((recipientUid) => {
    const ntfId = makeDocId('ntf');
    batch.set(doc(db, 'notifications', ntfId), {
      recipientUid,
      actorUid: params.adminUid,
      actorName: clampStr(params.adminName, 120),
      penempatanId: id,
      relatedId: id,
      type: 'penempatan_baru',
      title: 'Plotting Penempatan PKL Baru',
      message: `${params.siswa.fullName} ditempatkan di ${params.dudi.namaPerusahaan} (${params.dudi.kota}) bersama Guru ${params.guru.fullName}.`,
      isRead: false,
      updatedBy: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'CREATE_PENEMPATAN',
      targetCollection: 'penempatan_pkl',
      targetId: id,
      summary: `Mengikat penempatan PKL ${params.siswa.fullName} -> ${params.dudi.namaPerusahaan} (Pembimbing: ${params.guru.fullName}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function adminUpdatePlacementStatus(params: {
  placementId: string;
  status: 'aktif' | 'selesai' | 'ditangguhkan';
  adminUid: string;
  adminName: string;
  placement?: PenempatanPKL;
}): Promise<void> {
  const path = `penempatan_pkl/${params.placementId}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'penempatan_pkl', params.placementId), {
    status: params.status,
    updatedBy: params.adminUid,
    updatedAt: serverTimestamp(),
  });

  if (params.placement) {
    const recipients = Array.from(
      new Set([
        params.placement.siswaUid,
        params.placement.guruUid,
        params.placement.dudiUid,
      ])
    ).filter(Boolean);
    recipients.forEach((recipientUid) => {
      const ntfId = makeDocId('ntf');
      batch.set(doc(db, 'notifications', ntfId), {
        recipientUid,
        actorUid: params.adminUid,
        actorName: clampStr(params.adminName, 120),
        penempatanId: params.placementId,
        relatedId: params.placementId,
        type: 'penempatan_baru',
        title: 'Status Penempatan PKL Diperbarui',
        message: `Penempatan ${params.placement!.siswaName} di ${params.placement!.perusahaanName} kini berstatus "${params.status}".`,
        isRead: false,
        updatedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  }

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'UPDATE_PENEMPATAN_STATUS',
      targetCollection: 'penempatan_pkl',
      targetId: params.placementId,
      summary: `Status penempatan ${params.placementId} diubah menjadi ${params.status}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminToggleUserActive(params: {
  targetUser: UserAuth;
  isActive: boolean;
  adminUid: string;
  adminName: string;
}): Promise<void> {
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', params.targetUser.uid), {
    isActive: params.isActive,
    updatedBy: params.adminUid,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'users_directory', params.targetUser.uid), {
    isActive: params.isActive,
    updatedBy: params.adminUid,
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: params.isActive ? 'ENABLE_USER' : 'SUSPEND_USER',
      targetCollection: 'users',
      targetId: params.targetUser.uid,
      summary: `Akses akun ${params.targetUser.displayName} (${getUserRoleLabel(params.targetUser.role)}) diatur ke ${params.isActive ? 'Aktif' : 'Ditangguhkan'}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.targetUser.uid}`);
  }
}

export async function adminDeletePlacement(params: {
  placementId: string;
  adminUid: string;
  adminName: string;
}): Promise<void> {
  const path = `penempatan_pkl/${params.placementId}`;
  try {
    await deleteDoc(doc(db, 'penempatan_pkl', params.placementId));
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'DELETE_PENEMPATAN',
      targetCollection: 'penempatan_pkl',
      targetId: params.placementId,
      summary: `Menghapus entri penempatan PKL ${params.placementId}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adminCreateManagedEntity(params: {
  adminUid: string;
  adminName: string;
  role: UserRole;
  email: string;
  fullName: string;
  siswaData?: { nisn: string; kelas: string; jurusan: string; angkatan: string };
  guruData?: {
    nip: string;
    bidangKeahlian: string;
    jabatan: string;
    noKontak?: string;
    kuotaMaksimal?: number;
  };
  dudiData?: { namaPerusahaan: string; bidangUsaha: string; jabatan: string; kota: string; noKontak?: string };
  adminData?: { nip: string; unitKerja: string; jabatan: string };
}): Promise<void> {
  const effectiveAdminUid = auth.currentUser?.uid || params.adminUid;
  const uid = makeDocId(`usr_${params.role}`);
  const profileId = `prof_${uid}`;
  const rawEmail = clampStr(params.email, 200).toLowerCase();
  const safeEmail = rawEmail.length >= 3 ? rawEmail : `${uid}@pantauvokasi.sch.id`;
  const rawName = clampStr(params.fullName, 120);
  const safeName = rawName.length >= 2 ? rawName : 'Pengguna PKL';
  const batch = writeBatch(db);

  batch.set(doc(db, 'users', uid), {
    uid,
    email: safeEmail,
    displayName: safeName,
    role: params.role,
    isActive: true,
    updatedBy: effectiveAdminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  let organization = 'SMK Vokasi';
  if (params.role === 'siswa' && params.siswaData) {
    const rawNisn = clampStr(params.siswaData.nisn, 32);
    const safeNisn = rawNisn.length >= 4 ? rawNisn : rawNisn ? `0000${rawNisn}`.slice(0, 32) : '0000';
    const rawKelas = clampStr(params.siswaData.kelas, 40);
    const safeKelas = rawKelas.length >= 2 ? rawKelas : 'XII';
    const rawJurusan = clampStr(params.siswaData.jurusan, 100);
    const safeJurusan = rawJurusan.length >= 2 ? rawJurusan : 'PKL SMK';
    const rawAngkatan = clampStr(params.siswaData.angkatan, 16);
    const safeAngkatan = rawAngkatan.length >= 4 ? rawAngkatan : '2026';
    organization = `${safeKelas} · ${safeJurusan}`;
    batch.set(doc(db, 'siswa_profiles', profileId), {
      uid,
      nisn: safeNisn,
      fullName: safeName,
      kelas: safeKelas,
      jurusan: safeJurusan,
      angkatan: safeAngkatan,
      profileStatus: 'verified',
      updatedBy: effectiveAdminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (params.role === 'guru' && params.guruData) {
    const rawNip = clampStr(params.guruData.nip, 40);
    const safeNip = rawNip.length >= 4 ? rawNip : rawNip ? `0000${rawNip}`.slice(0, 40) : '0000';
    const rawBidang = clampStr(params.guruData.bidangKeahlian, 120);
    const safeBidang = rawBidang.length >= 2 ? rawBidang : 'Pembimbing PKL';
    const rawJabatan = clampStr(params.guruData.jabatan, 100);
    const safeJabatan = rawJabatan.length >= 2 ? rawJabatan : 'Guru Pembimbing';
    organization = safeBidang;
    const safeKuota = Math.min(
      100,
      Math.max(1, Math.round(Number(params.guruData.kuotaMaksimal) || 15))
    );
    batch.set(doc(db, 'guru_profiles', profileId), {
      uid,
      nip: safeNip,
      fullName: safeName,
      bidangKeahlian: safeBidang,
      jabatan: safeJabatan,
      noKontak: clampStr(params.guruData.noKontak || '', 40),
      kuotaMaksimal: safeKuota,
      profileStatus: 'verified',
      updatedBy: effectiveAdminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (params.role === 'dudi' && params.dudiData) {
    const rawPerusahaan = clampStr(params.dudiData.namaPerusahaan, 140);
    const safePerusahaan = rawPerusahaan.length >= 2 ? rawPerusahaan : 'Mitra Industri PKL';
    const rawBidang = clampStr(params.dudiData.bidangUsaha, 120);
    const safeBidang = rawBidang.length >= 2 ? rawBidang : 'Teknologi & Industri';
    const rawJabatan = clampStr(params.dudiData.jabatan, 100);
    const safeJabatan = rawJabatan.length >= 2 ? rawJabatan : 'Pembimbing Industri';
    const rawKota = clampStr(params.dudiData.kota, 80);
    const safeKota = rawKota.length >= 2 ? rawKota : 'Indonesia';
    organization = safePerusahaan;
    batch.set(doc(db, 'dudi_profiles', profileId), {
      uid,
      namaPerusahaan: safePerusahaan,
      bidangUsaha: safeBidang,
      namaPembimbing: safeName,
      jabatan: safeJabatan,
      kota: safeKota,
      noKontak: clampStr(params.dudiData.noKontak || '', 40),
      profileStatus: 'verified',
      updatedBy: effectiveAdminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } else if (params.role === 'admin' && params.adminData) {
    const rawNip = clampStr(params.adminData.nip, 40);
    const safeNip = rawNip.length >= 4 ? rawNip : rawNip ? `0000${rawNip}`.slice(0, 40) : 'ADM-002';
    const rawUnit = clampStr(params.adminData.unitKerja, 140);
    const safeUnit = rawUnit.length >= 2 ? rawUnit : 'Administrasi PKL Sekolah';
    const rawJabatan = clampStr(params.adminData.jabatan, 100);
    const safeJabatan = rawJabatan.length >= 2 ? rawJabatan : 'Admin Sekolah';
    organization = safeUnit;
    batch.set(doc(db, 'admins', uid), {
      uid,
      email: safeEmail,
      grantedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'admin_profiles', profileId), {
      uid,
      nip: safeNip,
      fullName: safeName,
      unitKerja: safeUnit,
      jabatan: safeJabatan,
      profileStatus: 'verified',
      updatedBy: effectiveAdminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'users_directory', uid), {
    uid,
    displayName: safeName,
    role: params.role,
    organization: clampStr(organization, 160),
    isActive: true,
    updatedBy: effectiveAdminUid,
    updatedAt: serverTimestamp(),
  });

  if (params.role === 'siswa' && params.siswaData && safeName.length >= 2) {
    const masterPayload = buildMasterSiswaRegistryPayload({
      adminUid: effectiveAdminUid,
      sourceCollection: 'siswa_profiles',
      sourceRecordId: profileId,
      fullName: safeName,
      nisn: params.siswaData.nisn,
      kelas: params.siswaData.kelas,
      jurusan: params.siswaData.jurusan,
      angkatan: params.siswaData.angkatan,
    });
    const masterRef = doc(db, 'master_role_registry', masterPayload.masterId);
    const dirRef = doc(db, 'onboarding_directory', masterPayload.masterId);
    const [existingMaster, existingDir] = await Promise.all([
      getDoc(masterRef).catch(() => null),
      getDoc(dirRef).catch(() => null),
    ]);
    if (!existingMaster?.exists()) {
      batch.set(masterRef, {
        ...masterPayload.fields,
        updatedBy: effectiveAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (!existingDir?.exists()) {
      batch.set(dirRef, {
        ...buildOnboardingDirectoryFromMaster(masterPayload.fields),
        updatedBy: effectiveAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else if (params.role === 'guru' && params.guruData && safeName.length >= 2) {
    const masterPayload = buildMasterGuruRegistryPayload({
      adminUid: effectiveAdminUid,
      sourceCollection: 'guru_profiles',
      sourceRecordId: profileId,
      fullName: safeName,
      nip: params.guruData.nip,
      bidangKeahlian: params.guruData.bidangKeahlian,
      jabatan: params.guruData.jabatan,
    });
    const masterRef = doc(db, 'master_role_registry', masterPayload.masterId);
    const dirRef = doc(db, 'onboarding_directory', masterPayload.masterId);
    const [existingMaster, existingDir] = await Promise.all([
      getDoc(masterRef).catch(() => null),
      getDoc(dirRef).catch(() => null),
    ]);
    if (!existingMaster?.exists()) {
      batch.set(masterRef, {
        ...masterPayload.fields,
        updatedBy: effectiveAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (!existingDir?.exists()) {
      batch.set(dirRef, {
        ...buildOnboardingDirectoryFromMaster(masterPayload.fields),
        updatedBy: effectiveAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: effectiveAdminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: `CREATE_${params.role.toUpperCase()}_PROFILE`,
      targetCollection: `${params.role}_profiles`,
      targetId: profileId,
      summary: `Admin menambahkan entitas ${params.role}: ${params.fullName}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
  }
}

export async function adminUpdateGuruProfile(params: {
  adminUid: string;
  adminName: string;
  profile: GuruProfile;
  fullName: string;
  nip: string;
  bidangKeahlian: string;
  jabatan: string;
  noKontak?: string;
  kuotaMaksimal?: number;
}): Promise<void> {
  const path = `guru_profiles/${params.profile.id}`;
  const safeName = clampStr(params.fullName, 120);
  const safeNip = clampStr(params.nip, 40) || '198701012015011002';
  const safeBidang = clampStr(params.bidangKeahlian, 120) || 'Teknologi Informasi';
  const safeJabatan = clampStr(params.jabatan, 100) || 'Guru Pembimbing PKL';
  const safeKontak = clampStr(params.noKontak || '', 40);
  const safeKuota = Math.min(
    100,
    Math.max(1, Math.round(Number(params.kuotaMaksimal ?? params.profile.kuotaMaksimal) || 15))
  );

  try {
    await updateDoc(doc(db, 'guru_profiles', params.profile.id), {
      fullName: safeName,
      nip: safeNip,
      bidangKeahlian: safeBidang,
      jabatan: safeJabatan,
      noKontak: safeKontak,
      kuotaMaksimal: safeKuota,
      updatedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    });

    await Promise.all([
      updateDoc(doc(db, 'users_directory', params.profile.uid), {
        displayName: safeName,
        organization: clampStr(safeBidang, 160),
        updatedBy: params.adminUid,
        updatedAt: serverTimestamp(),
      }).catch(() => {}),
      updateDoc(doc(db, 'users', params.profile.uid), {
        displayName: safeName,
        updatedBy: params.adminUid,
        updatedAt: serverTimestamp(),
      }).catch(() => {}),
    ]);

    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'UPDATE_GURU_PROFILE',
      targetCollection: 'guru_profiles',
      targetId: params.profile.id,
      summary: `Admin memperbarui data Guru Pembimbing: ${safeName} (${safeNip}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminDeleteGuruProfile(params: {
  adminUid: string;
  adminName: string;
  profile: GuruProfile;
}): Promise<void> {
  const path = `guru_profiles/${params.profile.id}`;
  const masterId =
    params.profile.masterRegistryId || computeMasterRegistryId('guru', params.profile.fullName);

  try {
    await deleteDoc(doc(db, 'guru_profiles', params.profile.id));

    await Promise.all([
      deleteDoc(doc(db, 'users_directory', params.profile.uid)).catch(() => {}),
      deleteDoc(doc(db, 'users', params.profile.uid)).catch(() => {}),
      masterId ? deleteDoc(doc(db, 'onboarding_directory', masterId)).catch(() => {}) : Promise.resolve(),
      masterId ? deleteDoc(doc(db, 'master_role_registry', masterId)).catch(() => {}) : Promise.resolve(),
    ]);

    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'DELETE_GURU_PROFILE',
      targetCollection: 'guru_profiles',
      targetId: params.profile.id,
      summary: `Admin menghapus data Guru Pembimbing: ${params.profile.fullName}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function adminUpdateDudiProfile(params: {
  adminUid: string;
  adminName: string;
  profile: DudiProfile;
  namaPembimbing: string;
  jabatan: string;
  namaPerusahaan: string;
  bidangUsaha: string;
  kota: string;
  noKontak?: string;
}): Promise<void> {
  const path = `dudi_profiles/${params.profile.id}`;
  const safeName = clampStr(params.namaPembimbing, 120);
  const safeJabatan = clampStr(params.jabatan, 100) || 'Pembimbing Industri / HRD';
  const safePerusahaan = clampStr(params.namaPerusahaan, 140) || 'Mitra Industri PKL';
  const safeBidang = clampStr(params.bidangUsaha, 120) || 'Teknologi & Industri';
  const safeKota = clampStr(params.kota, 80) || 'Bandung';
  const safeKontak = clampStr(params.noKontak || '', 40);

  try {
    await updateDoc(doc(db, 'dudi_profiles', params.profile.id), {
      namaPembimbing: safeName,
      jabatan: safeJabatan,
      namaPerusahaan: safePerusahaan,
      bidangUsaha: safeBidang,
      kota: safeKota,
      noKontak: safeKontak,
      updatedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    });

    await Promise.all([
      updateDoc(doc(db, 'users_directory', params.profile.uid), {
        displayName: safeName,
        organization: clampStr(safePerusahaan, 160),
        updatedBy: params.adminUid,
        updatedAt: serverTimestamp(),
      }).catch(() => {}),
      updateDoc(doc(db, 'users', params.profile.uid), {
        displayName: safeName,
        updatedBy: params.adminUid,
        updatedAt: serverTimestamp(),
      }).catch(() => {}),
    ]);

    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'UPDATE_DUDI_PROFILE',
      targetCollection: 'dudi_profiles',
      targetId: params.profile.id,
      summary: `Admin memperbarui data Pembimbing Industri/DUDI: ${safeName} (${safePerusahaan}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminDeleteDudiProfile(params: {
  adminUid: string;
  adminName: string;
  profile: DudiProfile;
}): Promise<void> {
  const path = `dudi_profiles/${params.profile.id}`;
  try {
    await deleteDoc(doc(db, 'dudi_profiles', params.profile.id));

    await Promise.all([
      deleteDoc(doc(db, 'users_directory', params.profile.uid)).catch(() => {}),
      deleteDoc(doc(db, 'users', params.profile.uid)).catch(() => {}),
    ]);

    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'DELETE_DUDI_PROFILE',
      targetCollection: 'dudi_profiles',
      targetId: params.profile.id,
      summary: `Admin menghapus data Pembimbing Industri/DUDI: ${params.profile.namaPembimbing} (${params.profile.namaPerusahaan}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function seedInitialPklData(
  adminUid: string,
  adminName: string
): Promise<boolean> {
  try {
    const existing = await getDocs(collection(db, 'penempatan_pkl'));
    if (!existing.empty) return false;

    const today = todayLocalISO();
    const yesterday = todayLocalISO(new Date(Date.now() - 86400000));

    // Batch 1: Auth identities, separated profile tables, and Penempatan PKL binding records
    const batch1 = writeBatch(db);

    const siswaAccounts = [
      {
        uid: 'siswa_rafli_01',
        profileId: 'prof_siswa_rafli_01',
        email: 'rafli.pratama@siswa.smkvokasi.sch.id',
        nisn: '0084519201',
        fullName: 'Rafli Pratama',
        kelas: 'XII RPL 1',
        jurusan: 'Rekayasa Perangkat Lunak',
        angkatan: '2026',
      },
      {
        uid: 'siswa_nadia_02',
        profileId: 'prof_siswa_nadia_02',
        email: 'nadia.kusuma@siswa.smkvokasi.sch.id',
        nisn: '0084519202',
        fullName: 'Nadia Kusuma',
        kelas: 'XII TKJ 2',
        jurusan: 'Teknik Komputer & Jaringan',
        angkatan: '2026',
      },
      {
        uid: 'siswa_bagas_03',
        profileId: 'prof_siswa_bagas_03',
        email: 'bagas.saputra@siswa.smkvokasi.sch.id',
        nisn: '0084519203',
        fullName: 'Bagas Saputra',
        kelas: 'XII TKR 1',
        jurusan: 'Teknik Kendaraan Ringan',
        angkatan: '2026',
      },
    ];

    const guruAccounts = [
      {
        uid: 'guru_hendra_01',
        profileId: 'prof_guru_hendra_01',
        email: 'hendra.wijaya@smkvokasi.sch.id',
        nip: '198504122010011008',
        fullName: 'Hendra Wijaya, S.Kom., M.T.',
        bidangKeahlian: 'Teknologi Informasi & Jaringan',
        jabatan: 'Koordinator Pokja PKL',
        noKontak: '0812-2040-1101',
      },
      {
        uid: 'guru_siti_02',
        profileId: 'prof_guru_siti_02',
        email: 'siti.rahmawati@smkvokasi.sch.id',
        nip: '198911032014022004',
        fullName: 'Siti Rahmawati, S.Pd.',
        bidangKeahlian: 'Teknik Otomotif & Manufaktur',
        jabatan: 'Guru Pembimbing Lapangan',
        noKontak: '0813-2040-1102',
      },
    ];

    const dudiAccounts = [
      {
        uid: 'dudi_telkom_01',
        profileId: 'prof_dudi_telkom_01',
        email: 'raka.permana@nusatech.co.id',
        namaPerusahaan: 'PT NusaTech Digital Solusi',
        bidangUsaha: 'Rekayasa Perangkat Lunak & Cloud',
        namaPembimbing: 'Raka Permana',
        jabatan: 'Engineering Lead',
        kota: 'Bandung',
        noKontak: '0812-9011-2201',
      },
      {
        uid: 'dudi_astra_02',
        profileId: 'prof_dudi_astra_02',
        email: 'dimas.hartono@autotronic.co.id',
        namaPerusahaan: 'PT Autotronic Presisi Mandiri',
        bidangUsaha: 'Otomotif & Sistem Kendaraan',
        namaPembimbing: 'Dimas Hartono',
        jabatan: 'Kepala Bengkel Teknis',
        kota: 'Bekasi',
        noKontak: '0812-2100-4401',
      },
    ];

    siswaAccounts.forEach((s) => {
      batch1.set(doc(db, 'users', s.uid), {
        uid: s.uid,
        email: s.email,
        displayName: s.fullName,
        role: 'siswa',
        isActive: true,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'users_directory', s.uid), {
        uid: s.uid,
        displayName: s.fullName,
        role: 'siswa',
        organization: `${s.kelas} · ${s.jurusan}`,
        isActive: true,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'siswa_profiles', s.profileId), {
        uid: s.uid,
        nisn: s.nisn,
        fullName: s.fullName,
        kelas: s.kelas,
        jurusan: s.jurusan,
        angkatan: s.angkatan,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    guruAccounts.forEach((g) => {
      batch1.set(doc(db, 'users', g.uid), {
        uid: g.uid,
        email: g.email,
        displayName: g.fullName,
        role: 'guru',
        isActive: true,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'users_directory', g.uid), {
        uid: g.uid,
        displayName: g.fullName,
        role: 'guru',
        organization: g.bidangKeahlian,
        isActive: true,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'guru_profiles', g.profileId), {
        uid: g.uid,
        nip: g.nip,
        fullName: g.fullName,
        bidangKeahlian: g.bidangKeahlian,
        jabatan: g.jabatan,
        noKontak: g.noKontak,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    dudiAccounts.forEach((d) => {
      batch1.set(doc(db, 'users', d.uid), {
        uid: d.uid,
        email: d.email,
        displayName: d.namaPembimbing,
        role: 'dudi',
        isActive: true,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'users_directory', d.uid), {
        uid: d.uid,
        displayName: d.namaPembimbing,
        role: 'dudi',
        organization: d.namaPerusahaan,
        isActive: true,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'dudi_profiles', d.profileId), {
        uid: d.uid,
        namaPerusahaan: d.namaPerusahaan,
        bidangUsaha: d.bidangUsaha,
        namaPembimbing: d.namaPembimbing,
        jabatan: d.jabatan,
        kota: d.kota,
        noKontak: d.noKontak,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const placements = [
      {
        id: 'pkl_rafli_nusatech',
        s: siswaAccounts[0],
        g: guruAccounts[0],
        d: dudiAccounts[0],
      },
      {
        id: 'pkl_nadia_nusatech',
        s: siswaAccounts[1],
        g: guruAccounts[0],
        d: dudiAccounts[0],
      },
      {
        id: 'pkl_bagas_autotronic',
        s: siswaAccounts[2],
        g: guruAccounts[1],
        d: dudiAccounts[1],
      },
    ];

    placements.forEach((p) => {
      batch1.set(doc(db, 'penempatan_pkl', p.id), {
        siswaUid: p.s.uid,
        siswaProfileId: p.s.profileId,
        siswaName: p.s.fullName,
        siswaKelas: p.s.kelas,
        siswaJurusan: p.s.jurusan,
        guruUid: p.g.uid,
        guruProfileId: p.g.profileId,
        guruName: p.g.fullName,
        dudiUid: p.d.uid,
        dudiProfileId: p.d.profileId,
        dudiName: p.d.namaPembimbing,
        perusahaanName: p.d.namaPerusahaan,
        kota: p.d.kota,
        adminUid,
        periodeMulai: '2026-09-01',
        periodeSelesai: '2027-02-28',
        status: 'aktif',
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    siswaAccounts.forEach((s) => {
      const m = buildMasterSiswaRegistryPayload({
        adminUid,
        sourceCollection: 'siswa_profiles',
        sourceRecordId: s.profileId,
        fullName: s.fullName,
        nisn: s.nisn,
        kelas: s.kelas,
        jurusan: s.jurusan,
        angkatan: s.angkatan,
      });
      batch1.set(doc(db, 'master_role_registry', m.masterId), {
        ...m.fields,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'onboarding_directory', m.masterId), {
        ...buildOnboardingDirectoryFromMaster(m.fields),
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    guruAccounts.forEach((g) => {
      const m = buildMasterGuruRegistryPayload({
        adminUid,
        sourceCollection: 'guru_profiles',
        sourceRecordId: g.profileId,
        fullName: g.fullName,
        nip: g.nip,
        bidangKeahlian: g.bidangKeahlian,
        jabatan: g.jabatan,
      });
      batch1.set(doc(db, 'master_role_registry', m.masterId), {
        ...m.fields,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch1.set(doc(db, 'onboarding_directory', m.masterId), {
        ...buildOnboardingDirectoryFromMaster(m.fields),
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await batch1.commit();

    // Batch 2: Operational records bound to committed penempatan_pkl docs
    const batch2 = writeBatch(db);

    batch2.set(doc(db, 'absensi', 'abs_seed_01'), {
      penempatanId: 'pkl_rafli_nusatech',
      siswaUid: 'siswa_rafli_01',
      guruUid: 'guru_hendra_01',
      dudiUid: 'dudi_telkom_01',
      siswaName: 'Rafli Pratama',
      perusahaanName: 'PT NusaTech Digital Solusi',
      tanggal: yesterday,
      jamMasuk: '07:54',
      jamPulang: '16:32',
      statusKehadiran: 'hadir',
      catatanLokasi: 'Kantor Pusat Bandung · Lab Backend',
      verifikasiDudi: 'terverifikasi',
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'absensi', 'abs_seed_02'), {
      penempatanId: 'pkl_nadia_nusatech',
      siswaUid: 'siswa_nadia_02',
      guruUid: 'guru_hendra_01',
      dudiUid: 'dudi_telkom_01',
      siswaName: 'Nadia Kusuma',
      perusahaanName: 'PT NusaTech Digital Solusi',
      tanggal: today,
      jamMasuk: '08:02',
      jamPulang: '',
      statusKehadiran: 'hadir',
      catatanLokasi: 'Ruang NOC Jaringan Lantai 3',
      verifikasiDudi: 'menunggu',
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'absensi', 'abs_seed_03'), {
      penempatanId: 'pkl_bagas_autotronic',
      siswaUid: 'siswa_bagas_03',
      guruUid: 'guru_siti_02',
      dudiUid: 'dudi_astra_02',
      siswaName: 'Bagas Saputra',
      perusahaanName: 'PT Autotronic Presisi Mandiri',
      tanggal: today,
      jamMasuk: '07:45',
      jamPulang: '',
      statusKehadiran: 'hadir',
      catatanLokasi: 'Workshop Unit Engine Bay 2',
      verifikasiDudi: 'menunggu',
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'jurnal_harian', 'jrn_seed_01'), {
      penempatanId: 'pkl_rafli_nusatech',
      siswaUid: 'siswa_rafli_01',
      guruUid: 'guru_hendra_01',
      dudiUid: 'dudi_telkom_01',
      siswaName: 'Rafli Pratama',
      guruName: 'Hendra Wijaya, S.Kom., M.T.',
      perusahaanName: 'PT NusaTech Digital Solusi',
      tanggal: yesterday,
      judulKegiatan: 'Integrasi Endpoint REST API Modul Inventaris',
      uraianKegiatan:
        'Menyusun skema validasi input dan menguji endpoint pencatatan stok barang menggunakan Postman bersama tim backend.',
      kompetensi: 'UI/UX & Media Digital, Integrasi Endpoint REST API',
      jurusan: 'Desain Komunikasi Visual (DKV)',
      capaianKompetensi: ['UI/UX & Media Digital'],
      kompetensiManual: 'Integrasi Endpoint REST API',
      statusReview: 'disetujui',
      catatanRevisi: '',
      reviewedByUid: 'dudi_telkom_01',
      reviewedByRole: 'dudi',
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'jurnal_harian', 'jrn_seed_02'), {
      penempatanId: 'pkl_rafli_nusatech',
      siswaUid: 'siswa_rafli_01',
      guruUid: 'guru_hendra_01',
      dudiUid: 'dudi_telkom_01',
      siswaName: 'Rafli Pratama',
      guruName: 'Hendra Wijaya, S.Kom., M.T.',
      perusahaanName: 'PT NusaTech Digital Solusi',
      tanggal: today,
      judulKegiatan: 'Pengujian & Kalibrasi Sensor Modul Antrean',
      uraianKegiatan: 'Melakukan pengujian konektivitas serta kalibrasi sensor modul lapangan.',
      kompetensi: 'Pemrograman Mikrokontroler/Sistem Tertanam, Pengujian & Kalibrasi Alat Ukur',
      jurusan: 'Teknik Elektronika',
      capaianKompetensi: [
        'Pemrograman Mikrokontroler/Sistem Tertanam',
        'Pengujian & Kalibrasi Alat Ukur',
      ],
      kompetensiManual: '',
      statusReview: 'perlu_revisi',
      catatanRevisi:
        'Mohon lengkapi detail parameter kalibrasi yang diuji serta hasil pembacaan sensor sebelum integrasi.',
      reviewedByUid: 'guru_hendra_01',
      reviewedByRole: 'guru',
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'jurnal_harian', 'jrn_seed_03'), {
      penempatanId: 'pkl_nadia_nusatech',
      siswaUid: 'siswa_nadia_02',
      guruUid: 'guru_hendra_01',
      dudiUid: 'dudi_telkom_01',
      siswaName: 'Nadia Kusuma',
      guruName: 'Hendra Wijaya, S.Kom., M.T.',
      perusahaanName: 'PT NusaTech Digital Solusi',
      tanggal: today,
      judulKegiatan: 'Pemasangan Panel & Sistem Kendali Otomasi',
      uraianKegiatan:
        'Mengonfigurasi wiring panel kontrol dan menguji pengoperasian kontaktor serta PLC.',
      kompetensi: 'Pemasangan Panel Listrik, Sistem Kendali Elektromagnetik/PLC',
      jurusan: 'Teknik Instalasi Tenaga Listrik (TITL)',
      capaianKompetensi: [
        'Pemasangan Panel Listrik',
        'Sistem Kendali Elektromagnetik/PLC',
      ],
      kompetensiManual: '',
      statusReview: 'menunggu',
      catatanRevisi: '',
      reviewedByUid: '',
      reviewedByRole: '',
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'kunjungan_lapangan', 'knj_seed_01'), {
      penempatanId: 'pkl_rafli_nusatech',
      siswaUid: 'siswa_rafli_01',
      guruUid: 'guru_hendra_01',
      dudiUid: 'dudi_telkom_01',
      siswaName: 'Rafli Pratama',
      guruName: 'Hendra Wijaya, S.Kom., M.T.',
      perusahaanName: 'PT NusaTech Digital Solusi',
      tanggalKunjungan: yesterday,
      metode: 'luring',
      ringkasanTemuan:
        'Kedisiplinan pagi sangat baik. Pembimbing DUDI menilai adaptasi teknis siswa cepat pada sprint mingguan.',
      rekomendasi:
        'Pertahankan dokumentasi kode harian pada jurnal PKL agar sesuai capaian kompetensi sekolah.',
      statusTindakLanjut: 'ditindaklanjuti',
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'penilaian_pkl', 'nl_seed_01'), {
      penempatanId: 'pkl_rafli_nusatech',
      siswaUid: 'siswa_rafli_01',
      guruUid: 'guru_hendra_01',
      dudiUid: 'dudi_telkom_01',
      siswaName: 'Rafli Pratama',
      guruName: 'Hendra Wijaya, S.Kom., M.T.',
      perusahaanName: 'PT NusaTech Digital Solusi',
      nilaiDisiplin: 92,
      nilaiKompetensi: 89,
      nilaiKerjasama: 90,
      nilaiInisiatif: 87,
      nilaiLaporan: 88,
      nilaiAkhir: 89.2,
      predikat: 'Sangat Baik',
      catatanPenilai:
        'Progres teknis konsisten, komunikasi tim industri berjalan efektif.',
      statusFinal: 'draft',
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'notifications', 'ntf_seed_01'), {
      recipientUid: 'siswa_rafli_01',
      actorUid: adminUid,
      actorName: 'Hendra Wijaya, S.Kom., M.T.',
      penempatanId: 'pkl_rafli_nusatech',
      relatedId: 'jrn_seed_02',
      type: 'jurnal_revisi',
      title: 'Jurnal Perlu Revisi Segera',
      message:
        'Jurnal "Konfigurasi Migrasi Database PostgreSQL" perlu dilengkapi detail relasi foreign key yang diuji.',
      isRead: false,
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'notifications', 'ntf_seed_02'), {
      recipientUid: 'dudi_telkom_01',
      actorUid: adminUid,
      actorName: 'Hendra Wijaya, S.Kom., M.T.',
      penempatanId: 'pkl_rafli_nusatech',
      relatedId: 'jrn_seed_02',
      type: 'jurnal_revisi',
      title: 'Notifikasi Revisi Jurnal: Rafli Pratama',
      message:
        'Guru Pembimbing meminta revisi jurnal Rafli Pratama untuk kelengkapan dokumentasi migrasi basis data.',
      isRead: false,
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'chat_messages', 'msg_seed_01'), {
      penempatanId: 'pkl_rafli_nusatech',
      senderUid: adminUid,
      senderName: adminName,
      senderRole: 'admin',
      receiverUid: 'siswa_rafli_01',
      siswaUid: 'siswa_rafli_01',
      guruUid: 'guru_hendra_01',
      text: 'Kanal komunikasi bimbingan PKL antara Siswa dan Guru Pembimbing telah aktif. Silakan diskusikan revisi jurnal di sini.',
      isRead: false,
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch2.set(doc(db, 'security_audit_logs', 'audit_seed_01'), {
      actorUid: adminUid,
      actorName: adminName,
      actorRole: 'admin',
      action: 'SEED_RELATIONAL_DATA',
      targetCollection: 'penempatan_pkl',
      targetId: 'pkl_rafli_nusatech',
      summary: 'Inisialisasi tabel autentikasi, profil terpisah (Siswa/Guru/DUDI), dan pengikatan penempatan PKL.',
      createdAt: serverTimestamp(),
    });

    await batch2.commit();
    return true;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'penempatan_pkl');
  }
}

// --- Master Database PKL (1.000 Siswa), Mitra DU/DI (250 Mitra) & Dynamic Settings ---

const VALID_STATUS_PKL: MasterSiswaPKL['statusPkl'][] = [
  'Persiapan',
  'Sedang Berjalan',
  'Selesai',
  'Mengundurkan Diri / Pindah',
];
const VALID_STATUS_LAPORAN: MasterSiswaPKL['statusLaporan'][] = [
  'Belum Mengumpulkan',
  'Revisi',
  'Sudah ACC',
];
const VALID_STATUS_SIDANG: MasterSiswaPKL['statusSidang'][] = [
  'Belum Sidang',
  'Sudah Sidang',
];
const VALID_STATUS_SERTIFIKAT: MasterSiswaPKL['statusSertifikat'][] = [
  'Belum Terbit',
  'Proses Cetak',
  'Sudah Diterima Siswa',
];

function sanitizeMasterSiswaPayload(
  data: Omit<MasterSiswaPKL, 'id' | 'adminUid' | 'createdAt' | 'updatedAt'>
) {
  const clampNum = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Number.isFinite(Number(v)) ? Number(v) : min));

  const rawNisn = clampStr(data.nisNisn, 40);
  const rawName = clampStr(data.namaSiswa, 120);
  const rawProg = clampStr(data.programKeahlian, 100);

  const statusPkl = VALID_STATUS_PKL.includes(data.statusPkl)
    ? data.statusPkl
    : 'Persiapan';
  const statusLaporan = VALID_STATUS_LAPORAN.includes(data.statusLaporan)
    ? data.statusLaporan
    : 'Belum Mengumpulkan';
  const statusSidang = VALID_STATUS_SIDANG.includes(data.statusSidang)
    ? data.statusSidang
    : 'Belum Sidang';
  const statusSertifikat = VALID_STATUS_SERTIFIKAT.includes(data.statusSertifikat)
    ? data.statusSertifikat
    : 'Belum Terbit';

  return {
    siswaUid: sanitizeOptionalUid(data.siswaUid),
    guruUid: sanitizeOptionalUid(data.guruUid),
    dudiUid: sanitizeOptionalUid(data.dudiUid),
    noUrut: Math.round(clampNum(data.noUrut, 1, 10000)),
    nisNisn: rawNisn.length >= 2 ? rawNisn : '--',
    namaSiswa: rawName.length >= 2 ? rawName : 'Siswa PKL',
    kelas: clampStr(data.kelas, 40) || '-',
    programKeahlian: rawProg.length >= 2 ? rawProg : 'Umum',
    konsentrasi: clampStr(data.konsentrasi, 120),
    noHpSiswa: clampStr(data.noHpSiswa, 40),
    kontakOrtu: clampStr(data.kontakOrtu, 160),
    namaPerusahaan: clampStr(data.namaPerusahaan, 160),
    alamatDudi: clampStr(data.alamatDudi, 300),
    kontakHrdDudi: clampStr(data.kontakHrdDudi, 160),
    guruPembimbing: clampStr(data.guruPembimbing, 120),
    instrukturLapangan: clampStr(data.instrukturLapangan, 120),
    tanggalMulai: clampStr(data.tanggalMulai, 10),
    tanggalSelesai: clampStr(data.tanggalSelesai, 10),
    statusPkl,
    hadir: Math.round(clampNum(data.hadir, 0, 1000)),
    sakit: Math.round(clampNum(data.sakit, 0, 1000)),
    izin: Math.round(clampNum(data.izin, 0, 1000)),
    alpa: Math.round(clampNum(data.alpa, 0, 1000)),
    tglMonitoringTerakhir: clampStr(data.tglMonitoringTerakhir, 10),
    catatanMasalah: clampStr(data.catatanMasalah, 600),
    statusLaporan,
    statusSidang,
    nilaiDudi: Number(clampNum(data.nilaiDudi, 0, 100).toFixed(1)),
    nilaiSekolah: Number(clampNum(data.nilaiSekolah, 0, 100).toFixed(1)),
    statusSertifikat,
  };
}

function sanitizeMitraDudiPayload(
  data: Omit<MitraDudi, 'id' | 'adminUid' | 'createdAt' | 'updatedAt'>
) {
  const clampNum = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Number.isFinite(Number(v)) ? Number(v) : min));

  const rawLat =
    data.latitude !== null &&
    data.latitude !== undefined &&
    Number.isFinite(Number(data.latitude)) &&
    Number(data.latitude) >= -90 &&
    Number(data.latitude) <= 90
      ? Number(Number(data.latitude).toFixed(6))
      : null;

  const rawLng =
    data.longitude !== null &&
    data.longitude !== undefined &&
    Number.isFinite(Number(data.longitude)) &&
    Number(data.longitude) >= -180 &&
    Number(data.longitude) <= 180
      ? Number(Number(data.longitude).toFixed(6))
      : null;

  const radius = Math.round(
    clampNum(
      data.radiusToleransiMeter ?? DEFAULT_RADIUS_TOLERANSI_METER,
      10,
      5000
    )
  );

  const cleanKuotaJurusan: KuotaJurusanItem[] = Array.isArray(data.kuotaJurusanList)
    ? data.kuotaJurusanList
        .slice(0, 20)
        .map((k) => ({
          jurusan: clampStr(k.jurusan, 100),
          kuota: Math.round(clampNum(k.kuota, 0, 500)),
        }))
        .filter((k) => k.jurusan.length > 0)
    : [];

  return {
    dudiUid: sanitizeOptionalUid(data.dudiUid),
    noUrut: Math.round(clampNum(data.noUrut, 1, 5000)),
    kodeDudi: clampStr(data.kodeDudi, 32) || 'DU-000',
    namaPerusahaan: clampStr(data.namaPerusahaan, 160) || 'Perusahaan Mitra',
    programKeahlianRelevan: clampStr(data.programKeahlianRelevan, 200) || 'Umum',
    alamatLengkap: clampStr(data.alamatLengkap, 300),
    kotaKabupaten: clampStr(data.kotaKabupaten, 100),
    namaPimpinanHrd: clampStr(data.namaPimpinanHrd, 120),
    noTelpPic: clampStr(data.noTelpPic, 60),
    kuotaSiswa: Math.round(clampNum(data.kuotaSiswa, 0, 1000)),
    kuotaJurusanList: cleanKuotaJurusan,
    latitude: rawLat,
    longitude: rawLng,
    radiusToleransiMeter: radius,
  };
}

function sanitizeAspekNilai(raw?: Partial<AspekNilaiBobot>): AspekNilaiBobot {
  const clampInt = (v: unknown, fb: number) =>
    Math.min(100, Math.max(0, Math.round(Number(v ?? fb) || 0)));
  const disiplin = clampInt(raw?.disiplin, DEFAULT_ASPEK_NILAI.disiplin);
  const kompetensi = clampInt(raw?.kompetensi, DEFAULT_ASPEK_NILAI.kompetensi);
  const kerjasama = clampInt(raw?.kerjasama, DEFAULT_ASPEK_NILAI.kerjasama);
  const inisiatif = clampInt(raw?.inisiatif, DEFAULT_ASPEK_NILAI.inisiatif);
  const laporan = clampInt(raw?.laporan, DEFAULT_ASPEK_NILAI.laporan);
  const sum = disiplin + kompetensi + kerjasama + inisiatif + laporan;
  if (sum !== 100) return { ...DEFAULT_ASPEK_NILAI };
  return { disiplin, kompetensi, kerjasama, inisiatif, laporan };
}

function sanitizeGelombangList(raw?: GelombangPkl[]): GelombangPkl[] {
  if (!Array.isArray(raw) || raw.length === 0) return DEFAULT_GELOMBANG_LIST;
  const cleaned = raw.slice(0, 12).map((g, idx) => ({
    id: clampStr(g.id || `gel_${idx + 1}`, 40) || `gel_${idx + 1}`,
    nama: clampStr(g.nama || `Gelombang ${idx + 1}`, 80) || `Gelombang ${idx + 1}`,
    tanggalMulai: clampStr(g.tanggalMulai || '', 10),
    tanggalSelesai: clampStr(g.tanggalSelesai || '', 10),
    aktif: Boolean(g.aktif),
  }));
  return cleaned.length > 0 ? cleaned : DEFAULT_GELOMBANG_LIST;
}

const PUBLIC_BRANDING_CACHE_KEY = 'pv_public_school_branding_v1';

function sanitizeKopSurat(raw?: Partial<KopSuratSettings>): KopSuratSettings {
  const k = raw || {};
  return {
    namaSekolah: clampStr(k.namaSekolah ?? DEFAULT_KOP_SURAT.namaSekolah, 160),
    subJudul: clampStr(k.subJudul ?? DEFAULT_KOP_SURAT.subJudul, 160),
    alamatSekolah: clampStr(k.alamatSekolah ?? DEFAULT_KOP_SURAT.alamatSekolah, 260),
    kontakSekolah: clampStr(k.kontakSekolah ?? DEFAULT_KOP_SURAT.kontakSekolah, 160),
    kotaTerbit: clampStr(k.kotaTerbit ?? DEFAULT_KOP_SURAT.kotaTerbit, 80),
    kepalaSekolah: clampStr(k.kepalaSekolah ?? DEFAULT_KOP_SURAT.kepalaSekolah, 120),
    nipKepalaSekolah: clampStr(k.nipKepalaSekolah ?? DEFAULT_KOP_SURAT.nipKepalaSekolah, 50),
    ketuaPokjaPkl: clampStr(k.ketuaPokjaPkl ?? DEFAULT_KOP_SURAT.ketuaPokjaPkl, 120),
    nipKetuaPokja: clampStr(k.nipKetuaPokja ?? DEFAULT_KOP_SURAT.nipKetuaPokja, 50),
    prefixNomorSurat: clampStr(k.prefixNomorSurat ?? DEFAULT_KOP_SURAT.prefixNomorSurat, 60),
    prefixNomorSertifikat: clampStr(
      k.prefixNomorSertifikat ?? DEFAULT_KOP_SURAT.prefixNomorSertifikat,
      60
    ),
    logoDataUrl: isSafeImageDataUrl(k.logoDataUrl) ? k.logoDataUrl : '',
    logoProvinsiDataUrl: isSafeImageDataUrl(k.logoProvinsiDataUrl)
      ? k.logoProvinsiDataUrl
      : '',
    ttdDataUrl: isSafeImageDataUrl(k.ttdDataUrl) ? k.ttdDataUrl : '',
  };
}

export function loadCachedPublicBranding(): PublicSchoolBranding | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PUBLIC_BRANDING_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicSchoolBranding>;
    const namaSekolah = clampStr(parsed.namaSekolah || '', 160);
    const subJudul = clampStr(parsed.subJudul || '', 160);
    const logoDataUrl = isSafeImageDataUrl(parsed.logoDataUrl) ? parsed.logoDataUrl : '';
    if (!namaSekolah && !logoDataUrl) return null;
    return { namaSekolah, subJudul, logoDataUrl };
  } catch {
    return null;
  }
}

export function cachePublicBranding(branding: PublicSchoolBranding): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      PUBLIC_BRANDING_CACHE_KEY,
      JSON.stringify({
        namaSekolah: clampStr(branding.namaSekolah || '', 160),
        subJudul: clampStr(branding.subJudul || '', 160),
        logoDataUrl: isSafeImageDataUrl(branding.logoDataUrl) ? branding.logoDataUrl : '',
      })
    );
  } catch {
    // Ignore storage quota or private mode issues
  }
}

function buildPublicBrandingPayload(kop: KopSuratSettings): PublicSchoolBranding {
  return {
    namaSekolah: clampStr(kop.namaSekolah, 160),
    subJudul: clampStr(kop.subJudul, 160),
    logoDataUrl: isSafeImageDataUrl(kop.logoDataUrl) ? kop.logoDataUrl : '',
  };
}

export async function syncPublicSchoolBranding(
  kop: Partial<KopSuratSettings>
): Promise<void> {
  const cleanKop = sanitizeKopSurat(kop);
  const payload = buildPublicBrandingPayload(cleanKop);
  cachePublicBranding(payload);
  await setDoc(doc(db, 'pkl_branding', 'school'), {
    ...payload,
    updatedAt: serverTimestamp(),
  });
}

export function subscribePublicSchoolBranding(
  onData: (branding: PublicSchoolBranding | null) => void
): Unsubscribe {
  const ref = doc(db, 'pkl_branding', 'school');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const raw = snap.data() as Partial<PublicSchoolBranding>;
      const branding: PublicSchoolBranding = {
        namaSekolah: clampStr(raw.namaSekolah || '', 160),
        subJudul: clampStr(raw.subJudul || '', 160),
        logoDataUrl: isSafeImageDataUrl(raw.logoDataUrl) ? raw.logoDataUrl : '',
      };
      cachePublicBranding(branding);
      onData(branding);
    },
    () => {
      // Keep cached/default cover branding if offline or unavailable
    }
  );
}

export function subscribePklSettings(
  onData: (settings: PklSettings) => void
): Unsubscribe {
  const ref = doc(db, 'pkl_settings', 'global');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_PKL_SETTINGS);
        return;
      }
      const raw = snap.data() as Partial<PklSettings>;
      onData({
        updatedByUid: raw.updatedByUid || 'system',
        bobotDudi:
          typeof raw.bobotDudi === 'number'
            ? raw.bobotDudi
            : DEFAULT_PKL_SETTINGS.bobotDudi,
        bobotSekolah:
          typeof raw.bobotSekolah === 'number'
            ? raw.bobotSekolah
            : DEFAULT_PKL_SETTINGS.bobotSekolah,
        nilaiKkm:
          typeof raw.nilaiKkm === 'number'
            ? raw.nilaiKkm
            : DEFAULT_PKL_SETTINGS.nilaiKkm,
        kapasitasSiswa:
          typeof raw.kapasitasSiswa === 'number'
            ? raw.kapasitasSiswa
            : MAX_SISWA_CAPACITY,
        kapasitasDudi:
          typeof raw.kapasitasDudi === 'number'
            ? raw.kapasitasDudi
            : MAX_DUDI_CAPACITY,
        programKeahlianList:
          Array.isArray(raw.programKeahlianList) &&
          raw.programKeahlianList.length > 0
            ? raw.programKeahlianList
            : DEFAULT_PKL_SETTINGS.programKeahlianList,
        tahunAjaran:
          typeof raw.tahunAjaran === 'string' && raw.tahunAjaran.trim().length >= 4
            ? raw.tahunAjaran
            : DEFAULT_PKL_SETTINGS.tahunAjaran,
        gelombangList: sanitizeGelombangList(raw.gelombangList),
        aspekNilai: sanitizeAspekNilai(raw.aspekNilai),
        kopSurat: sanitizeKopSurat(raw.kopSurat),
        updatedAt: raw.updatedAt ?? null,
      });
    },
    (err) => {
      console.warn('subscribePklSettings fallback:', err);
      onData(DEFAULT_PKL_SETTINGS);
    }
  );
}

export function subscribeMasterDatabasePkl(
  uid: string,
  role: UserRole,
  email: string | null | undefined,
  onData: (rows: MasterSiswaPKL[]) => void
): Unsubscribe {
  const colRef = collection(db, 'database_pkl');
  const q =
    role === 'admin' && isBootstrapAdminEmail(email)
      ? colRef
      : role === 'admin'
        ? query(colRef, where('adminUid', '==', uid))
        : query(colRef, where(getScopedField(role) || 'siswaUid', '==', uid));

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MasterSiswaPKL, 'id'>),
        }))
        .sort((a, b) => (a.noUrut || 0) - (b.noUrut || 0));
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'database_pkl')
  );
}

export function subscribeMitraDudi(
  uid: string,
  role: UserRole,
  email: string | null | undefined,
  onData: (rows: MitraDudi[]) => void
): Unsubscribe {
  const colRef = collection(db, 'mitra_dudi');
  const q =
    role === 'admin' && isBootstrapAdminEmail(email)
      ? colRef
      : role === 'admin'
        ? query(colRef, where('adminUid', '==', uid))
        : role === 'dudi'
          ? query(colRef, where('dudiUid', '==', uid))
          : colRef;

  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MitraDudi, 'id'>),
        }))
        .sort((a, b) => (a.noUrut || 0) - (b.noUrut || 0));
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'mitra_dudi')
  );
}

export async function savePklSettings(
  adminUid: string,
  adminName: string,
  settings: Omit<
    PklSettings,
    'updatedByUid' | 'updatedAt' | 'tahunAjaran' | 'gelombangList' | 'aspekNilai' | 'kopSurat'
  > &
    Partial<
      Pick<PklSettings, 'tahunAjaran' | 'gelombangList' | 'aspekNilai' | 'kopSurat'>
    >
): Promise<void> {
  const bobotDudi = Math.min(100, Math.max(0, Math.round(Number(settings.bobotDudi) || 0)));
  const bobotSekolah = 100 - bobotDudi;
  const nilaiKkm = Math.min(100, Math.max(0, Number(settings.nilaiKkm) || 0));
  const cleanPrograms = settings.programKeahlianList
    .slice(0, 40)
    .map((p) => ({
      kode: clampStr(p.kode, 24) || 'PRO',
      nama: clampStr(p.nama, 100) || 'Program Keahlian',
      subJurusan: Array.from(
        new Set(
          p.subJurusan
            .map((s) => clampStr(s, 100))
            .filter(Boolean)
        )
      ),
    }))
    .filter((p) => p.nama.length >= 2);

  if (cleanPrograms.length === 0) {
    throw new Error('Minimal harus tersedia satu Program Keahlian.');
  }

  let existingRaw: Partial<PklSettings> = {};
  if (
    settings.tahunAjaran === undefined ||
    settings.gelombangList === undefined ||
    settings.aspekNilai === undefined ||
    settings.kopSurat === undefined
  ) {
    try {
      const snap = await getDoc(doc(db, 'pkl_settings', 'global'));
      if (snap.exists()) {
        existingRaw = snap.data() as Partial<PklSettings>;
      }
    } catch {
      existingRaw = {};
    }
  }

  const rawTahun = clampStr(
    settings.tahunAjaran ?? existingRaw.tahunAjaran ?? '2026/2027',
    32
  );
  const tahunAjaran = rawTahun.length >= 4 ? rawTahun : '2026/2027';
  const gelombangList = sanitizeGelombangList(
    settings.gelombangList ?? existingRaw.gelombangList
  );
  const aspekNilai = sanitizeAspekNilai(settings.aspekNilai ?? existingRaw.aspekNilai);
  const kopSurat = sanitizeKopSurat(settings.kopSurat ?? existingRaw.kopSurat);

  try {
    const publicBranding = buildPublicBrandingPayload(kopSurat);
    cachePublicBranding(publicBranding);
    await Promise.all([
      setDoc(doc(db, 'pkl_settings', 'global'), {
        updatedByUid: adminUid,
        bobotDudi,
        bobotSekolah,
        nilaiKkm,
        kapasitasSiswa: MAX_SISWA_CAPACITY,
        kapasitasDudi: MAX_DUDI_CAPACITY,
        programKeahlianList: cleanPrograms,
        tahunAjaran,
        gelombangList,
        aspekNilai,
        kopSurat,
        updatedAt: serverTimestamp(),
      }),
      setDoc(doc(db, 'pkl_branding', 'school'), {
        ...publicBranding,
        updatedAt: serverTimestamp(),
      }),
    ]);
    await logSecurityAudit({
      actorUid: adminUid,
      actorName: adminName,
      actorRole: 'admin',
      action: 'UPDATE_PKL_SETTINGS',
      targetCollection: 'pkl_settings',
      targetId: 'global',
      summary: `Memperbarui konfigurasi sistem TA ${tahunAjaran} (DU/DI ${bobotDudi}% · Sekolah ${bobotSekolah}% · KKM ${nilaiKkm}) & ${cleanPrograms.length} Jurusan.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'pkl_settings/global');
  }
}

export async function upsertMasterSiswaPkl(params: {
  existingId?: string;
  adminUid: string;
  adminName: string;
  currentTotalCount?: number;
  data: Omit<MasterSiswaPKL, 'id' | 'adminUid' | 'createdAt' | 'updatedAt'>;
}): Promise<string> {
  const payload = sanitizeMasterSiswaPayload(params.data);
  if (params.existingId) {
    try {
      await updateDoc(doc(db, 'database_pkl', params.existingId), {
        ...payload,
        updatedBy: params.adminUid,
        updatedAt: serverTimestamp(),
      });
      await upsertMasterRoleFromDatabaseRow(params.adminUid, params.existingId, payload);
      await logSecurityAudit({
        actorUid: params.adminUid,
        actorName: params.adminName,
        actorRole: 'admin',
        action: 'UPDATE_MASTER_SISWA_PKL',
        targetCollection: 'database_pkl',
        targetId: params.existingId,
        summary: `Memperbarui data master PKL ${payload.namaSiswa} (${payload.nisNisn}).`,
      });
      return params.existingId;
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `database_pkl/${params.existingId}`
      );
    }
  } else {
    if (
      typeof params.currentTotalCount === 'number' &&
      params.currentTotalCount >= MAX_SISWA_CAPACITY
    ) {
      throw new Error(
        `Kapasitas database siswa PKL telah mencapai batas maksimal ${MAX_SISWA_CAPACITY} siswa.`
      );
    }
    const id = makeDocId('spkl');
    try {
      await setDoc(doc(db, 'database_pkl', id), {
        adminUid: params.adminUid,
        ...payload,
        updatedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await upsertMasterRoleFromDatabaseRow(params.adminUid, id, payload);
      await logSecurityAudit({
        actorUid: params.adminUid,
        actorName: params.adminName,
        actorRole: 'admin',
        action: 'CREATE_MASTER_SISWA_PKL',
        targetCollection: 'database_pkl',
        targetId: id,
        summary: `Menambahkan data master PKL ${payload.namaSiswa} (${payload.nisNisn}).`,
      });
      return id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `database_pkl/${id}`);
    }
  }
}

export async function deleteMasterSiswaPkl(
  id: string,
  adminUid: string,
  adminName: string,
  siswaName?: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'database_pkl', id));
    await logSecurityAudit({
      actorUid: adminUid,
      actorName: adminName,
      actorRole: 'admin',
      action: 'DELETE_MASTER_SISWA_PKL',
      targetCollection: 'database_pkl',
      targetId: id,
      summary: `Menghapus data master PKL ${siswaName || id}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `database_pkl/${id}`);
  }
}

export async function upsertMitraDudi(params: {
  existingId?: string;
  adminUid: string;
  adminName: string;
  currentTotalCount?: number;
  data: Omit<MitraDudi, 'id' | 'adminUid' | 'createdAt' | 'updatedAt'>;
}): Promise<string> {
  const payload = sanitizeMitraDudiPayload(params.data);
  if (params.existingId) {
    try {
      await updateDoc(doc(db, 'mitra_dudi', params.existingId), {
        ...payload,
        updatedBy: params.adminUid,
        updatedAt: serverTimestamp(),
      });
      await logSecurityAudit({
        actorUid: params.adminUid,
        actorName: params.adminName,
        actorRole: 'admin',
        action: 'UPDATE_MITRA_DUDI',
        targetCollection: 'mitra_dudi',
        targetId: params.existingId,
        summary: `Memperbarui data mitra DU/DI ${payload.namaPerusahaan} (${payload.kodeDudi}).`,
      });
      return params.existingId;
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `mitra_dudi/${params.existingId}`
      );
    }
  } else {
    if (
      typeof params.currentTotalCount === 'number' &&
      params.currentTotalCount >= MAX_DUDI_CAPACITY
    ) {
      throw new Error(
        `Kapasitas mitra DU/DI telah mencapai batas maksimal ${MAX_DUDI_CAPACITY} perusahaan.`
      );
    }
    const id = makeDocId('dudi');
    try {
      await setDoc(doc(db, 'mitra_dudi', id), {
        adminUid: params.adminUid,
        ...payload,
        updatedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logSecurityAudit({
        actorUid: adminUidForLog(params.adminUid),
        actorName: params.adminName,
        actorRole: 'admin',
        action: 'CREATE_MITRA_DUDI',
        targetCollection: 'mitra_dudi',
        targetId: id,
        summary: `Menambahkan mitra DU/DI ${payload.namaPerusahaan} (${payload.kodeDudi}).`,
      });
      return id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `mitra_dudi/${id}`);
    }
  }
}

function adminUidForLog(uid: string): string {
  return uid;
}

export async function deleteMitraDudi(
  id: string,
  adminUid: string,
  adminName: string,
  perusahaanName?: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'mitra_dudi', id));
    await logSecurityAudit({
      actorUid: adminUid,
      actorName: adminName,
      actorRole: 'admin',
      action: 'DELETE_MITRA_DUDI',
      targetCollection: 'mitra_dudi',
      targetId: id,
      summary: `Menghapus mitra DU/DI ${perusahaanName || id}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `mitra_dudi/${id}`);
  }
}

export async function seedSampleMasterDatabase(
  adminUid: string,
  adminName: string,
  existingDudi: MitraDudi[] = [],
  existingSiswa: MasterSiswaPKL[] = []
): Promise<{ addedDudi: number; addedSiswa: number }> {
  try {
    const existingSettings = await getDoc(doc(db, 'pkl_settings', 'global'));
    const existingCodes = new Set(
      existingDudi.map((d) => d.kodeDudi.trim().toLowerCase())
    );
    const existingNis = new Set(
      existingSiswa.map((s) => s.nisNisn.trim().toLowerCase())
    );

    const sampleDudi = buildSampleMitraDudi(adminUid).filter(
      (d) => !existingCodes.has(d.kodeDudi.trim().toLowerCase())
    );
    const sampleSiswa = buildSampleMasterSiswa(adminUid).filter(
      (s) => !existingNis.has(s.nisNisn.trim().toLowerCase())
    );

    const batch = writeBatch(db);
    if (!existingSettings.exists()) {
      batch.set(doc(db, 'pkl_settings', 'global'), {
        updatedByUid: adminUid,
        bobotDudi: DEFAULT_PKL_SETTINGS.bobotDudi,
        bobotSekolah: DEFAULT_PKL_SETTINGS.bobotSekolah,
        nilaiKkm: DEFAULT_PKL_SETTINGS.nilaiKkm,
        kapasitasSiswa: MAX_SISWA_CAPACITY,
        kapasitasDudi: MAX_DUDI_CAPACITY,
        programKeahlianList: DEFAULT_PKL_SETTINGS.programKeahlianList,
        updatedAt: serverTimestamp(),
      });
    }

    const dudiUrutBase = existingDudi.length;
    sampleDudi.forEach((d, idx) => {
      const id = `sample_dudi_${String(idx + 1).padStart(2, '0')}_${adminUid.slice(0, 6)}`;
      batch.set(doc(db, 'mitra_dudi', id), {
        ...sanitizeMitraDudiPayload({ ...d, noUrut: dudiUrutBase + idx + 1 }),
        adminUid,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const [existingRegSnap, existingDirSnap] = await Promise.all([
      getDocs(collection(db, 'master_role_registry')).catch(() => null),
      getDocs(collection(db, 'onboarding_directory')).catch(() => null),
    ]);
    const existingMasterIds = new Set(
      existingRegSnap ? existingRegSnap.docs.map((d) => d.id) : []
    );
    const existingDirectoryIds = new Set(
      existingDirSnap ? existingDirSnap.docs.map((d) => d.id) : []
    );

    const siswaUrutBase = existingSiswa.length;
    sampleSiswa.forEach((s, idx) => {
      const id = `sample_spkl_${String(idx + 1).padStart(2, '0')}_${adminUid.slice(0, 6)}`;
      batch.set(doc(db, 'database_pkl', id), {
        ...sanitizeMasterSiswaPayload({ ...s, noUrut: siswaUrutBase + idx + 1 }),
        adminUid,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const siswaEntry = buildMasterSiswaRegistryPayload({
        adminUid,
        sourceCollection: 'database_pkl',
        sourceRecordId: id,
        fullName: s.namaSiswa,
        nisn: s.nisNisn,
        kelas: s.kelas,
        jurusan: s.konsentrasi || s.programKeahlian,
        angkatan: s.tanggalMulai.slice(0, 4) || '2026',
      });
      if (!existingMasterIds.has(siswaEntry.masterId)) {
        existingMasterIds.add(siswaEntry.masterId);
        batch.set(doc(db, 'master_role_registry', siswaEntry.masterId), {
          ...siswaEntry.fields,
          updatedBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (!existingDirectoryIds.has(siswaEntry.masterId)) {
        existingDirectoryIds.add(siswaEntry.masterId);
        batch.set(doc(db, 'onboarding_directory', siswaEntry.masterId), {
          ...buildOnboardingDirectoryFromMaster(siswaEntry.fields),
          updatedBy: adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (s.guruPembimbing && s.guruPembimbing.trim().length >= 2) {
        const guruEntry = buildMasterGuruRegistryPayload({
          adminUid,
          sourceCollection: 'master_guru',
          sourceRecordId: id,
          fullName: s.guruPembimbing,
          nip: s.guruUid ? `NIP-${s.guruUid.slice(0, 12).toUpperCase()}` : 'GURU-TERDAFTAR',
          bidangKeahlian: s.programKeahlian,
          jabatan: 'Guru Pembimbing PKL',
        });
        if (!existingMasterIds.has(guruEntry.masterId)) {
          existingMasterIds.add(guruEntry.masterId);
          batch.set(doc(db, 'master_role_registry', guruEntry.masterId), {
            ...guruEntry.fields,
            updatedBy: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        if (!existingDirectoryIds.has(guruEntry.masterId)) {
          existingDirectoryIds.add(guruEntry.masterId);
          batch.set(doc(db, 'onboarding_directory', guruEntry.masterId), {
            ...buildOnboardingDirectoryFromMaster(guruEntry.fields),
            updatedBy: adminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    });

    await batch.commit();
    await logSecurityAudit({
      actorUid: adminUid,
      actorName: adminName,
      actorRole: 'admin',
      action: 'SEED_MASTER_DATABASE_PKL',
      targetCollection: 'database_pkl',
      targetId: 'batch_seed',
      summary: `Menginisialisasi ${sampleSiswa.length} contoh siswa PKL (10 Program Keahlian) dan ${sampleDudi.length} mitra DU/DI.`,
    });

    return { addedDudi: sampleDudi.length, addedSiswa: sampleSiswa.length };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'database_pkl');
  }
}

export async function commitExcelImport(params: {
  adminUid: string;
  adminName: string;
  mode: 'append' | 'replace';
  preview: ExcelImportPreview;
  existingSiswa: MasterSiswaPKL[];
  existingDudi: MitraDudi[];
}): Promise<{
  insertedSiswa: number;
  updatedSiswa: number;
  insertedDudi: number;
  updatedDudi: number;
}> {
  const dudiByCode = new Map<string, MitraDudi>();
  params.existingDudi.forEach((d) => {
    dudiByCode.set(d.kodeDudi.trim().toLowerCase(), d);
  });

  const siswaByNis = new Map<string, MasterSiswaPKL>();
  params.existingSiswa.forEach((s) => {
    siswaByNis.set(s.nisNisn.trim().toLowerCase(), s);
  });

  const actionableDudi = params.preview.dudiRows.filter(
    (r) => r.action === 'insert' || r.action === 'update'
  );
  const actionableSiswa = params.preview.siswaRows.filter(
    (r) => r.action === 'insert' || r.action === 'update'
  );

  const insertDudiCount = actionableDudi.filter((r) => r.action === 'insert').length;
  const insertSiswaCount = actionableSiswa.filter((r) => r.action === 'insert').length;

  if (params.existingDudi.length + insertDudiCount > MAX_DUDI_CAPACITY) {
    throw new Error(
      `Total Mitra DU/DI (${params.existingDudi.length + insertDudiCount}) melebihi kapasitas maksimal ${MAX_DUDI_CAPACITY} mitra.`
    );
  }
  if (params.existingSiswa.length + insertSiswaCount > MAX_SISWA_CAPACITY) {
    throw new Error(
      `Total Siswa PKL (${params.existingSiswa.length + insertSiswaCount}) melebihi kapasitas maksimal ${MAX_SISWA_CAPACITY} siswa.`
    );
  }

  let currentBatch = writeBatch(db);
  const batches = [currentBatch];
  let opsInBatch = 0;

  const enqueueOp = (fn: (b: ReturnType<typeof writeBatch>) => void) => {
    if (opsInBatch >= 400) {
      currentBatch = writeBatch(db);
      batches.push(currentBatch);
      opsInBatch = 0;
    }
    fn(currentBatch);
    opsInBatch += 1;
  };

  let insertedDudi = 0;
  let updatedDudi = 0;
  let insertedSiswa = 0;
  let updatedSiswa = 0;

  actionableDudi.forEach((row) => {
    const clean = sanitizeMitraDudiPayload(row.data);
    const existing = dudiByCode.get(clean.kodeDudi.toLowerCase());
    if (row.action === 'update' && existing) {
      updatedDudi += 1;
      enqueueOp((b) =>
        b.update(doc(db, 'mitra_dudi', existing.id), {
          ...clean,
          updatedBy: params.adminUid,
          updatedAt: serverTimestamp(),
        })
      );
    } else if (row.action === 'insert') {
      insertedDudi += 1;
      const newId = makeDocId('dudi');
      enqueueOp((b) =>
        b.set(doc(db, 'mitra_dudi', newId), {
          ...clean,
          adminUid: params.adminUid,
          updatedBy: params.adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
  });

  actionableSiswa.forEach((row) => {
    const clean = sanitizeMasterSiswaPayload(row.data);
    const existing = siswaByNis.get(clean.nisNisn.toLowerCase());
    if (row.action === 'update' && existing) {
      updatedSiswa += 1;
      enqueueOp((b) =>
        b.update(doc(db, 'database_pkl', existing.id), {
          ...clean,
          updatedBy: params.adminUid,
          updatedAt: serverTimestamp(),
        })
      );
    } else if (row.action === 'insert') {
      insertedSiswa += 1;
      const newId = makeDocId('spkl');
      enqueueOp((b) =>
        b.set(doc(db, 'database_pkl', newId), {
          ...clean,
          adminUid: params.adminUid,
          updatedBy: params.adminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
  });

  try {
    for (const batch of batches) {
      await batch.commit();
    }
    const importedRowsForSync: MasterSiswaPKL[] = actionableSiswa.map((row, idx) => ({
      id: siswaByNis.get(row.data.nisNisn.trim().toLowerCase())?.id || `imp_${idx}`,
      adminUid: params.adminUid,
      ...sanitizeMasterSiswaPayload(row.data),
    }));
    await syncMissingMasterRoleRegistry({
      adminUid: params.adminUid,
      masterSiswa: importedRowsForSync,
      siswaProfiles: [],
      guruProfiles: [],
    }).catch(() => {});
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'EXCEL_IMPORT_MASTER_PKL',
      targetCollection: 'database_pkl',
      targetId: params.mode,
      summary: `Sinkronisasi Excel (${params.preview.fileName}): +${insertedSiswa} siswa baru, ${updatedSiswa} siswa diperbarui, +${insertedDudi} DU/DI baru, ${updatedDudi} DU/DI diperbarui.`,
    });
    return {
      insertedSiswa,
      updatedSiswa,
      insertedDudi,
      updatedDudi,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'database_pkl');
  }
}

export async function guruUpdateMasterSiswaPkl(params: {
  recordId: string;
  guruUid: string;
  guruName: string;
  siswaName: string;
  payload: Pick<
    MasterSiswaPKL,
    | 'hadir'
    | 'sakit'
    | 'izin'
    | 'alpa'
    | 'tglMonitoringTerakhir'
    | 'catatanMasalah'
    | 'statusLaporan'
    | 'statusSidang'
    | 'nilaiSekolah'
  >;
}): Promise<void> {
  const clampNum = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Number.isFinite(Number(v)) ? Number(v) : min));
  const cleanNilai = Number(clampNum(params.payload.nilaiSekolah, 0, 100).toFixed(1));
  const path = `database_pkl/${params.recordId}`;
  try {
    await updateDoc(doc(db, 'database_pkl', params.recordId), {
      hadir: Math.round(clampNum(params.payload.hadir, 0, 1000)),
      sakit: Math.round(clampNum(params.payload.sakit, 0, 1000)),
      izin: Math.round(clampNum(params.payload.izin, 0, 1000)),
      alpa: Math.round(clampNum(params.payload.alpa, 0, 1000)),
      tglMonitoringTerakhir: clampStr(params.payload.tglMonitoringTerakhir, 10),
      catatanMasalah: clampStr(params.payload.catatanMasalah, 600),
      statusLaporan: params.payload.statusLaporan,
      statusSidang: params.payload.statusSidang,
      nilaiSekolah: cleanNilai,
      updatedBy: params.guruUid,
      updatedAt: serverTimestamp(),
    });
    await logSecurityAudit({
      actorUid: params.guruUid,
      actorName: params.guruName,
      actorRole: 'guru',
      action: 'GURU_UPDATE_MASTER_PKL',
      targetCollection: 'database_pkl',
      targetId: params.recordId,
      summary: `Guru Pembimbing memperbarui monitoring, laporan (${params.payload.statusLaporan}), dan Nilai Sekolah (${cleanNilai}) untuk ${params.siswaName}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function dudiUpdateMasterSiswaPkl(params: {
  recordId: string;
  dudiUid: string;
  dudiName: string;
  siswaName: string;
  payload: Pick<
    MasterSiswaPKL,
    | 'hadir'
    | 'sakit'
    | 'izin'
    | 'alpa'
    | 'tglMonitoringTerakhir'
    | 'catatanMasalah'
    | 'nilaiDudi'
  >;
}): Promise<void> {
  const clampNum = (v: number, min: number, max: number) =>
    Math.min(max, Math.max(min, Number.isFinite(Number(v)) ? Number(v) : min));
  const cleanNilai = Number(clampNum(params.payload.nilaiDudi, 0, 100).toFixed(1));
  const path = `database_pkl/${params.recordId}`;
  try {
    await updateDoc(doc(db, 'database_pkl', params.recordId), {
      hadir: Math.round(clampNum(params.payload.hadir, 0, 1000)),
      sakit: Math.round(clampNum(params.payload.sakit, 0, 1000)),
      izin: Math.round(clampNum(params.payload.izin, 0, 1000)),
      alpa: Math.round(clampNum(params.payload.alpa, 0, 1000)),
      tglMonitoringTerakhir: clampStr(params.payload.tglMonitoringTerakhir, 10),
      catatanMasalah: clampStr(params.payload.catatanMasalah, 600),
      nilaiDudi: cleanNilai,
      updatedBy: params.dudiUid,
      updatedAt: serverTimestamp(),
    });
    await logSecurityAudit({
      actorUid: params.dudiUid,
      actorName: params.dudiName,
      actorRole: 'dudi',
      action: 'DUDI_UPDATE_MASTER_PKL',
      targetCollection: 'database_pkl',
      targetId: params.recordId,
      summary: `Instruktur DU/DI memvalidasi kehadiran & memperbarui Nilai DU/DI (${cleanNilai}) untuk ${params.siswaName}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function logExportAudit(params: {
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  action:
    | 'EXPORT_EXCEL_MASTER_PKL'
    | 'EXPORT_TEMPLATE_EXCEL'
    | 'EXPORT_CSV_REKAP'
    | 'EXPORT_RAPOR_EXCEL'
    | 'CETAK_SURAT_ADMIN'
    | 'BACKUP_DATABASE_ENCRYPTED'
    | 'BACKUP_DATABASE_EXCEL';
  summary: string;
}): Promise<void> {
  await logSecurityAudit({
    actorUid: params.actorUid,
    actorName: params.actorName,
    actorRole: params.actorRole,
    action: params.action,
    targetCollection: 'database_pkl',
    targetId: 'export_snapshot',
    summary: params.summary,
  });
}

export async function resetPeriodeSiswaPklDatabase(params: {
  adminUid: string;
  adminName: string;
  adminEmail: string;
  existingSiswa: MasterSiswaPKL[];
}): Promise<{
  deletedSiswaCount: number;
  deletedPenempatanCount: number;
  deletedTransaksiCount: number;
}> {
  const isBootstrap = isBootstrapAdminEmail(params.adminEmail);
  const deleteTargets: { col: string; id: string }[] = [];
  const seenKeys = new Set<string>();

  const pushTarget = (col: string, id: string) => {
    const key = `${col}/${id}`;
    if (!id || seenKeys.has(key)) return;
    seenKeys.add(key);
    deleteTargets.push({ col, id });
  };

  // 1. Collect Database PKL student rows (bootstrap gets all, secondary admin gets scoped rows)
  let siswaSnapCount = 0;
  try {
    const siswaQuery = isBootstrap
      ? collection(db, 'database_pkl')
      : query(collection(db, 'database_pkl'), where('adminUid', '==', params.adminUid));
    const snap = await getDocs(siswaQuery);
    snap.docs.forEach((d) => {
      pushTarget('database_pkl', d.id);
      siswaSnapCount += 1;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'database_pkl');
  }
  params.existingSiswa.forEach((s) => pushTarget('database_pkl', s.id));
  const deletedSiswaCount = Math.max(siswaSnapCount, params.existingSiswa.length);

  // 2. Collect operational student PKL placements
  let deletedPenempatanCount = 0;
  try {
    const placementQuery = isBootstrap
      ? collection(db, 'penempatan_pkl')
      : query(collection(db, 'penempatan_pkl'), where('adminUid', '==', params.adminUid));
    const snap = await getDocs(placementQuery);
    snap.docs.forEach((d) => {
      pushTarget('penempatan_pkl', d.id);
      deletedPenempatanCount += 1;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'penempatan_pkl');
  }

  // 3. For bootstrap admin, also clear student transaction history collections
  //    while strictly preserving mitra_dudi, pkl_settings, user accounts, and audit logs.
  let deletedTransaksiCount = 0;
  if (isBootstrap) {
    const txCollections = [
      'absensi',
      'jurnal_harian',
      'kunjungan_lapangan',
      'penilaian_pkl',
      'notifications',
      'chat_messages',
    ] as const;

    for (const colName of txCollections) {
      try {
        const snap = await getDocs(collection(db, colName));
        snap.docs.forEach((d) => {
          pushTarget(colName, d.id);
          deletedTransaksiCount += 1;
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, colName);
      }
    }
  }

  // 4. Execute chunked batch deletes (max 400 ops/batch)
  let currentBatch = writeBatch(db);
  const batches = [currentBatch];
  let opsInBatch = 0;

  for (const target of deleteTargets) {
    if (opsInBatch >= 400) {
      currentBatch = writeBatch(db);
      batches.push(currentBatch);
      opsInBatch = 0;
    }
    currentBatch.delete(doc(db, target.col, target.id));
    opsInBatch += 1;
  }

  try {
    for (const batch of batches) {
      if (deleteTargets.length === 0) break;
      await batch.commit();
    }
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'RESET_PERIODE_DATABASE_PKL',
      targetCollection: 'database_pkl',
      targetId: 'end_of_period_reset',
      summary: `Reset akhir periode PKL: ${deletedSiswaCount} data siswa PKL, ${deletedPenempatanCount} penempatan, & ${deletedTransaksiCount} transaksi dikosongkan. Mitra DU/DI, Program Keahlian, & KKM tetap dipertahankan.`,
    });
    return {
      deletedSiswaCount,
      deletedPenempatanCount,
      deletedTransaksiCount,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'database_pkl');
  }
}

export async function restoreEncryptedDatabaseBackup(params: {
  adminUid: string;
  adminName: string;
  backup: PantauVokasiBackupData;
  existingSiswa: MasterSiswaPKL[];
  existingDudi: MitraDudi[];
  replaceExisting: boolean;
}): Promise<{ restoredSiswa: number; restoredDudi: number }> {
  const backupSiswa = params.backup.masterSiswa.slice(0, MAX_SISWA_CAPACITY);
  const backupDudi = params.backup.mitraDudi.slice(0, MAX_DUDI_CAPACITY);

  if (!params.replaceExisting) {
    if (params.existingSiswa.length + backupSiswa.length > MAX_SISWA_CAPACITY) {
      throw new Error(
        `Pemulihan gagal: jumlah data gabungan melebihi batas ${MAX_SISWA_CAPACITY} siswa.`
      );
    }
    if (params.existingDudi.length + backupDudi.length > MAX_DUDI_CAPACITY) {
      throw new Error(
        `Pemulihan gagal: jumlah mitra gabungan melebihi batas ${MAX_DUDI_CAPACITY} DU/DI.`
      );
    }
  }

  let currentBatch = writeBatch(db);
  const batches = [currentBatch];
  let opsInBatch = 0;

  const enqueueOp = (fn: (b: ReturnType<typeof writeBatch>) => void) => {
    if (opsInBatch >= 400) {
      currentBatch = writeBatch(db);
      batches.push(currentBatch);
      opsInBatch = 0;
    }
    fn(currentBatch);
    opsInBatch += 1;
  };

  if (params.replaceExisting) {
    params.existingSiswa.forEach((s) => {
      enqueueOp((b) => b.delete(doc(db, 'database_pkl', s.id)));
    });
    params.existingDudi.forEach((d) => {
      enqueueOp((b) => b.delete(doc(db, 'mitra_dudi', d.id)));
    });
  }

  backupDudi.forEach((d, idx) => {
    const clean = sanitizeMitraDudiPayload({ ...d, noUrut: idx + 1 });
    const targetId = makeDocId('dudi_rst');
    enqueueOp((b) =>
      b.set(doc(db, 'mitra_dudi', targetId), {
        ...clean,
        adminUid: params.adminUid,
        updatedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  backupSiswa.forEach((s, idx) => {
    const clean = sanitizeMasterSiswaPayload({ ...s, noUrut: idx + 1 });
    const targetId = makeDocId('spkl_rst');
    enqueueOp((b) =>
      b.set(doc(db, 'database_pkl', targetId), {
        ...clean,
        adminUid: params.adminUid,
        updatedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  });

  const cleanBobotDudi = Math.min(
    100,
    Math.max(0, Math.round(Number(params.backup.settings.bobotDudi) || 60))
  );
  const cleanBobotSekolah = 100 - cleanBobotDudi;
  const cleanKkm = Math.min(100, Math.max(0, Number(params.backup.settings.nilaiKkm) || 75));
  const cleanPrograms = (
    Array.isArray(params.backup.settings.programKeahlianList) &&
    params.backup.settings.programKeahlianList.length > 0
      ? params.backup.settings.programKeahlianList
      : DEFAULT_PKL_SETTINGS.programKeahlianList
  )
    .slice(0, 40)
    .map((p) => ({
      kode: clampStr(p.kode, 24) || 'PRO',
      nama: clampStr(p.nama, 100) || 'Program Keahlian',
      subJurusan: Array.from(
        new Set((p.subJurusan || []).map((s) => clampStr(s, 100)).filter(Boolean))
      ),
    }));

  let existingSettings: Partial<PklSettings> = {};
  try {
    const snap = await getDoc(doc(db, 'pkl_settings', 'global'));
    if (snap.exists()) {
      existingSettings = snap.data() as Partial<PklSettings>;
    }
  } catch {
    existingSettings = {};
  }

  const rawRestoredTahun = clampStr(
    params.backup.settings.tahunAjaran ?? existingSettings.tahunAjaran ?? '2026/2027',
    32
  );
  const restoredTahunAjaran = rawRestoredTahun.length >= 4 ? rawRestoredTahun : '2026/2027';
  const restoredGelombang = sanitizeGelombangList(
    params.backup.settings.gelombangList ?? existingSettings.gelombangList
  );
  const restoredAspek = sanitizeAspekNilai(
    params.backup.settings.aspekNilai ?? existingSettings.aspekNilai
  );
  const restoredKop = sanitizeKopSurat(
    params.backup.settings.kopSurat ?? existingSettings.kopSurat
  );

  const restoredPublicBranding = buildPublicBrandingPayload(restoredKop);
  cachePublicBranding(restoredPublicBranding);

  enqueueOp((b) =>
    b.set(doc(db, 'pkl_settings', 'global'), {
      updatedByUid: params.adminUid,
      bobotDudi: cleanBobotDudi,
      bobotSekolah: cleanBobotSekolah,
      nilaiKkm: cleanKkm,
      kapasitasSiswa: MAX_SISWA_CAPACITY,
      kapasitasDudi: MAX_DUDI_CAPACITY,
      programKeahlianList: cleanPrograms,
      tahunAjaran: restoredTahunAjaran,
      gelombangList: restoredGelombang,
      aspekNilai: restoredAspek,
      kopSurat: restoredKop,
      updatedAt: serverTimestamp(),
    })
  );
  enqueueOp((b) =>
    b.set(doc(db, 'pkl_branding', 'school'), {
      ...restoredPublicBranding,
      updatedAt: serverTimestamp(),
    })
  );

  try {
    for (const batch of batches) {
      await batch.commit();
    }
    const restoredRowsForSync: MasterSiswaPKL[] = backupSiswa.map((s, idx) => ({
      id: `rst_${idx}`,
      adminUid: params.adminUid,
      ...sanitizeMasterSiswaPayload({ ...s, noUrut: idx + 1 }),
    }));
    await syncMissingMasterRoleRegistry({
      adminUid: params.adminUid,
      masterSiswa: restoredRowsForSync,
      siswaProfiles: [],
      guruProfiles: [],
    }).catch(() => {});
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'RESTORE_DATABASE_ENCRYPTED',
      targetCollection: 'database_pkl',
      targetId: params.replaceExisting ? 'replace_restore' : 'append_restore',
      summary: `Memulihkan cadangan terenkripsi (${backupSiswa.length} siswa PKL, ${backupDudi.length} mitra DU/DI, & pengaturan bobot/KKM).`,
    });
    return {
      restoredSiswa: backupSiswa.length,
      restoredDudi: backupDudi.length,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'database_pkl');
  }
}

// --- Master Role Verification Registry (Siswa PKL & Guru Pembimbing) ---

function buildMasterSiswaRegistryPayload(params: {
  adminUid: string;
  sourceCollection: MasterRoleRegistry['sourceCollection'];
  sourceRecordId: string;
  fullName: string;
  nisn: string;
  kelas: string;
  jurusan: string;
  angkatan: string;
}) {
  const fullName = clampStr(params.fullName, 120) || 'Siswa PKL';
  const fullNameLower = normalizePersonName(fullName);
  const rawId = clampStr(params.nisn, 32);
  const identifierNumber = rawId.length >= 4 ? rawId : '0000000000';
  const rawKelas = clampStr(params.kelas, 40);
  const kelas = rawKelas.length >= 2 ? rawKelas : 'XII';
  const rawJurusan = clampStr(params.jurusan, 100);
  const jurusan = rawJurusan.length >= 2 ? rawJurusan : 'Kompetensi Keahlian';
  const rawAngkatan = clampStr(params.angkatan, 16);
  const angkatan = rawAngkatan.length >= 4 ? rawAngkatan : '2026';

  return {
    masterId: computeMasterRegistryId('siswa', fullName),
    fields: {
      role: 'siswa' as const,
      sourceCollection: params.sourceCollection,
      sourceRecordId: clampStr(params.sourceRecordId, 128) || 'master_siswa',
      fullName,
      fullNameLower,
      identifierNumber,
      kelas,
      jurusan,
      angkatan,
      bidangKeahlian: '',
      jabatan: '',
      claimedUid: '',
      verifiedStatus: 'unclaimed' as const,
      adminUid: params.adminUid,
    },
  };
}

function buildMasterGuruRegistryPayload(params: {
  adminUid: string;
  sourceCollection: MasterRoleRegistry['sourceCollection'];
  sourceRecordId: string;
  fullName: string;
  nip: string;
  bidangKeahlian: string;
  jabatan: string;
}) {
  const fullName = clampStr(params.fullName, 120) || 'Guru Pembimbing';
  const fullNameLower = normalizePersonName(fullName);
  const rawNip = clampStr(params.nip, 40);
  const identifierNumber = rawNip.length >= 4 ? rawNip : 'GURU-TERDAFTAR';
  const rawBidang = clampStr(params.bidangKeahlian, 120);
  const bidangKeahlian = rawBidang.length >= 2 ? rawBidang : 'Pembimbingan PKL';
  const rawJabatan = clampStr(params.jabatan, 100);
  const jabatan = rawJabatan.length >= 2 ? rawJabatan : 'Guru Pembimbing PKL';

  return {
    masterId: computeMasterRegistryId('guru', fullName),
    fields: {
      role: 'guru' as const,
      sourceCollection: params.sourceCollection,
      sourceRecordId: clampStr(params.sourceRecordId, 128) || 'master_guru',
      fullName,
      fullNameLower,
      identifierNumber,
      kelas: '',
      jurusan: '',
      angkatan: '',
      bidangKeahlian,
      jabatan,
      claimedUid: '',
      verifiedStatus: 'unclaimed' as const,
      adminUid: params.adminUid,
    },
  };
}

function buildOnboardingDirectoryFromMaster(fields: {
  role: 'siswa' | 'guru';
  fullName: string;
  fullNameLower: string;
  kelas?: string;
  jurusan?: string;
  bidangKeahlian?: string;
  jabatan?: string;
  adminUid: string;
}) {
  const subtitleRaw =
    fields.role === 'siswa'
      ? [fields.kelas, fields.jurusan].filter((v) => v && v.trim()).join(' · ')
      : [fields.bidangKeahlian, fields.jabatan].filter((v) => v && v.trim()).join(' · ');

  return {
    role: fields.role,
    fullName: clampStr(fields.fullName, 120),
    fullNameLower: clampStr(fields.fullNameLower, 120),
    subtitle: clampStr(subtitleRaw, 180),
    adminUid: fields.adminUid,
  };
}

async function upsertOnboardingDirectoryEntry(
  adminUid: string,
  masterId: string,
  fields: Parameters<typeof buildOnboardingDirectoryFromMaster>[0]
): Promise<void> {
  const dirPayload = buildOnboardingDirectoryFromMaster(fields);
  const dirRef = doc(db, 'onboarding_directory', masterId);
  const dirSnap = await getDoc(dirRef).catch(() => null);
  if (dirSnap?.exists()) {
    await updateDoc(dirRef, {
      role: dirPayload.role,
      fullName: dirPayload.fullName,
      fullNameLower: dirPayload.fullNameLower,
      subtitle: dirPayload.subtitle,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  } else {
    await setDoc(dirRef, {
      ...dirPayload,
      updatedBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});
  }
}

async function upsertMasterRoleFromDatabaseRow(
  adminUid: string,
  recordId: string,
  row: ReturnType<typeof sanitizeMasterSiswaPayload>
): Promise<void> {
  if (row.namaSiswa && row.namaSiswa.trim().length >= 2) {
    const siswaEntry = buildMasterSiswaRegistryPayload({
      adminUid,
      sourceCollection: 'database_pkl',
      sourceRecordId: recordId,
      fullName: row.namaSiswa,
      nisn: row.nisNisn,
      kelas: row.kelas,
      jurusan: row.konsentrasi || row.programKeahlian,
      angkatan: row.tanggalMulai.slice(0, 4) || '2026',
    });
    const ref = doc(db, 'master_role_registry', siswaEntry.masterId);
    const snap = await getDoc(ref).catch(() => null);
    if (snap?.exists()) {
      await updateDoc(ref, {
        sourceCollection: siswaEntry.fields.sourceCollection,
        sourceRecordId: siswaEntry.fields.sourceRecordId,
        fullName: siswaEntry.fields.fullName,
        fullNameLower: siswaEntry.fields.fullNameLower,
        identifierNumber: siswaEntry.fields.identifierNumber,
        kelas: siswaEntry.fields.kelas,
        jurusan: siswaEntry.fields.jurusan,
        angkatan: siswaEntry.fields.angkatan,
        updatedBy: adminUid,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    } else {
      await setDoc(ref, {
        ...siswaEntry.fields,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    await upsertOnboardingDirectoryEntry(
      adminUid,
      siswaEntry.masterId,
      siswaEntry.fields
    );
  }

  if (row.guruPembimbing && row.guruPembimbing.trim().length >= 2) {
    const guruEntry = buildMasterGuruRegistryPayload({
      adminUid,
      sourceCollection: 'master_guru',
      sourceRecordId: recordId,
      fullName: row.guruPembimbing,
      nip: row.guruUid ? `NIP-${row.guruUid.slice(0, 12).toUpperCase()}` : 'GURU-TERDAFTAR',
      bidangKeahlian: row.programKeahlian,
      jabatan: 'Guru Pembimbing PKL',
    });
    const gRef = doc(db, 'master_role_registry', guruEntry.masterId);
    const gSnap = await getDoc(gRef).catch(() => null);
    if (!gSnap?.exists()) {
      await setDoc(gRef, {
        ...guruEntry.fields,
        updatedBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    await upsertOnboardingDirectoryEntry(
      adminUid,
      guruEntry.masterId,
      guruEntry.fields
    );
  }
}

export function subscribeMasterRoleRegistry(
  role: UserRole,
  onData: (items: MasterRoleRegistry[]) => void
): Unsubscribe {
  if (role !== 'admin') {
    onData([]);
    return () => {};
  }
  return onSnapshot(
    collection(db, 'master_role_registry'),
    (snap) => {
      const items = snap.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<MasterRoleRegistry, 'id'>),
        }))
        .sort((a, b) => {
          if (a.role !== b.role) return a.role.localeCompare(b.role);
          return a.fullName.localeCompare(b.fullName);
        });
      onData(items);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'master_role_registry')
  );
}

export async function upsertMasterRoleEntry(params: {
  adminUid: string;
  adminName: string;
  role: 'siswa' | 'guru';
  fullName: string;
  identifierNumber: string;
  kelas?: string;
  jurusan?: string;
  angkatan?: string;
  bidangKeahlian?: string;
  jabatan?: string;
}): Promise<string> {
  const safeName = clampStr(params.fullName, 120);
  if (normalizePersonName(safeName).length < 2) {
    throw new Error('Nama Lengkap minimal 2 karakter.');
  }

  const built =
    params.role === 'siswa'
      ? buildMasterSiswaRegistryPayload({
          adminUid: params.adminUid,
          sourceCollection: 'database_pkl',
          sourceRecordId: makeDocId('msis'),
          fullName: safeName,
          nisn: params.identifierNumber,
          kelas: params.kelas || 'XII',
          jurusan: params.jurusan || 'Kompetensi Keahlian',
          angkatan: params.angkatan || '2026',
        })
      : buildMasterGuruRegistryPayload({
          adminUid: params.adminUid,
          sourceCollection: 'master_guru',
          sourceRecordId: makeDocId('mgru'),
          fullName: safeName,
          nip: params.identifierNumber,
          bidangKeahlian: params.bidangKeahlian || 'Pembimbingan PKL',
          jabatan: params.jabatan || 'Guru Pembimbing PKL',
        });

  const ref = doc(db, 'master_role_registry', built.masterId);
  const existing = await getDoc(ref).catch(() => null);

  try {
    if (existing?.exists()) {
      await updateDoc(ref, {
        fullName: built.fields.fullName,
        fullNameLower: built.fields.fullNameLower,
        identifierNumber: built.fields.identifierNumber,
        kelas: built.fields.kelas,
        jurusan: built.fields.jurusan,
        angkatan: built.fields.angkatan,
        bidangKeahlian: built.fields.bidangKeahlian,
        jabatan: built.fields.jabatan,
        updatedBy: params.adminUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...built.fields,
        updatedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await upsertOnboardingDirectoryEntry(
      params.adminUid,
      built.masterId,
      built.fields
    );

    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'UPSERT_MASTER_ROLE_REGISTRY',
      targetCollection: 'master_role_registry',
      targetId: built.masterId,
      summary: `Mendaftarkan master verifikasi ${params.role.toUpperCase()} atas nama ${built.fields.fullName} (${built.fields.identifierNumber}).`,
    });
    return built.masterId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `master_role_registry/${built.masterId}`);
  }
}

export async function syncMissingMasterRoleRegistry(params: {
  adminUid: string;
  masterSiswa: MasterSiswaPKL[];
  siswaProfiles: SiswaProfile[];
  guruProfiles: GuruProfile[];
  existingRegistryIds?: Set<string>;
  existingRegistryItems?: MasterRoleRegistry[];
}): Promise<number> {
  const [regSnap, dirSnap] = await Promise.all([
    params.existingRegistryIds
      ? Promise.resolve(null)
      : getDocs(collection(db, 'master_role_registry')),
    getDocs(collection(db, 'onboarding_directory')).catch(() => null),
  ]);

  const existingIds =
    params.existingRegistryIds ||
    new Set(regSnap ? regSnap.docs.map((d) => d.id) : []);
  const existingDirIds = new Set(dirSnap ? dirSnap.docs.map((d) => d.id) : []);

  const pendingRegistryWrites: {
    id: string;
    fields: Record<string, unknown>;
  }[] = [];
  const pendingDirWrites: {
    id: string;
    fields: Record<string, unknown>;
  }[] = [];
  const queuedIds = new Set(existingIds);
  const queuedDirIds = new Set(existingDirIds);

  const enqueueEntry = (
    id: string,
    fields: Parameters<typeof buildOnboardingDirectoryFromMaster>[0] & Record<string, unknown>
  ) => {
    if (!queuedIds.has(id)) {
      queuedIds.add(id);
      pendingRegistryWrites.push({ id, fields });
    }
    if (!queuedDirIds.has(id)) {
      queuedDirIds.add(id);
      pendingDirWrites.push({
        id,
        fields: buildOnboardingDirectoryFromMaster(fields),
      });
    }
  };

  for (const s of params.masterSiswa) {
    if (!s.namaSiswa || normalizePersonName(s.namaSiswa).length < 2) continue;
    const entry = buildMasterSiswaRegistryPayload({
      adminUid: params.adminUid,
      sourceCollection: 'database_pkl',
      sourceRecordId: s.id,
      fullName: s.namaSiswa,
      nisn: s.nisNisn,
      kelas: s.kelas,
      jurusan: s.konsentrasi || s.programKeahlian,
      angkatan: (s.tanggalMulai || '').slice(0, 4) || '2026',
    });
    enqueueEntry(entry.masterId, entry.fields);

    if (s.guruPembimbing && normalizePersonName(s.guruPembimbing).length >= 2) {
      const guruEntry = buildMasterGuruRegistryPayload({
        adminUid: params.adminUid,
        sourceCollection: 'master_guru',
        sourceRecordId: s.id,
        fullName: s.guruPembimbing,
        nip: s.guruUid ? `NIP-${s.guruUid.slice(0, 12).toUpperCase()}` : 'GURU-TERDAFTAR',
        bidangKeahlian: s.programKeahlian,
        jabatan: 'Guru Pembimbing PKL',
      });
      enqueueEntry(guruEntry.masterId, guruEntry.fields);
    }
  }

  for (const sp of params.siswaProfiles) {
    if (!sp.fullName || normalizePersonName(sp.fullName).length < 2) continue;
    const entry = buildMasterSiswaRegistryPayload({
      adminUid: params.adminUid,
      sourceCollection: 'siswa_profiles',
      sourceRecordId: sp.id,
      fullName: sp.fullName,
      nisn: sp.nisn,
      kelas: sp.kelas,
      jurusan: sp.jurusan,
      angkatan: sp.angkatan,
    });
    enqueueEntry(entry.masterId, entry.fields);
  }

  for (const gp of params.guruProfiles) {
    if (!gp.fullName || normalizePersonName(gp.fullName).length < 2) continue;
    const entry = buildMasterGuruRegistryPayload({
      adminUid: params.adminUid,
      sourceCollection: 'guru_profiles',
      sourceRecordId: gp.id,
      fullName: gp.fullName,
      nip: gp.nip,
      bidangKeahlian: gp.bidangKeahlian,
      jabatan: gp.jabatan,
    });
    enqueueEntry(entry.masterId, entry.fields);
  }

  for (const reg of params.existingRegistryItems || []) {
    if (!reg.fullName || normalizePersonName(reg.fullName).length < 2) continue;
    if (!queuedDirIds.has(reg.id)) {
      queuedDirIds.add(reg.id);
      pendingDirWrites.push({
        id: reg.id,
        fields: buildOnboardingDirectoryFromMaster({
          role: reg.role,
          fullName: reg.fullName,
          fullNameLower: reg.fullNameLower || normalizePersonName(reg.fullName),
          kelas: reg.kelas,
          jurusan: reg.jurusan,
          bidangKeahlian: reg.bidangKeahlian,
          jabatan: reg.jabatan,
          adminUid: params.adminUid,
        }),
      });
    }
  }

  if (pendingRegistryWrites.length === 0 && pendingDirWrites.length === 0) {
    return 0;
  }

  let batch = writeBatch(db);
  const batches = [batch];
  let count = 0;

  const addBatchSet = (col: 'master_role_registry' | 'onboarding_directory', id: string, fields: Record<string, unknown>) => {
    if (count >= 400) {
      batch = writeBatch(db);
      batches.push(batch);
      count = 0;
    }
    batch.set(doc(db, col, id), {
      ...fields,
      updatedBy: params.adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    count += 1;
  };

  for (const item of pendingRegistryWrites) {
    addBatchSet('master_role_registry', item.id, item.fields);
  }
  for (const item of pendingDirWrites) {
    addBatchSet('onboarding_directory', item.id, item.fields);
  }

  for (const b of batches) {
    await b.commit();
  }
  return pendingRegistryWrites.length + pendingDirWrites.length;
}

// --- Command Center: Auto-Account Provisioning, Password Reset, Pengajuan DUDI, Kendala & Sertifikat ---

export async function adminAutoCreateSiswaAccounts(params: {
  adminUid: string;
  adminName: string;
  masterSiswa: MasterSiswaPKL[];
  existingSiswaProfiles: SiswaProfile[];
}): Promise<{ createdCount: number }> {
  const effectiveAdminUid = auth.currentUser?.uid || params.adminUid;
  const targets = params.masterSiswa.filter((s) => !s.siswaUid);
  if (targets.length === 0) return { createdCount: 0 };

  let liveUsersSnap;
  let liveUserDirSnap;
  let liveProfilesSnap;
  try {
    [liveUsersSnap, liveUserDirSnap, liveProfilesSnap] = await Promise.all([
      getDocs(collection(db, 'users')),
      getDocs(collection(db, 'users_directory')),
      getDocs(collection(db, 'siswa_profiles')),
    ]);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'siswa_profiles');
  }

  const usedUids = new Set<string>();
  const usedProfileIds = new Set<string>();
  const existingUsersSet = new Set<string>();
  const existingUserDirSet = new Set<string>();
  const existingByMasterRecordId = new Map<string, { uid: string; profileId: string }>();
  const existingByNisn = new Map<string, { uid: string; profileId: string }>();

  liveUsersSnap.docs.forEach((d) => {
    usedUids.add(d.id);
    existingUsersSet.add(d.id);
  });

  liveUserDirSnap.docs.forEach((d) => {
    usedUids.add(d.id);
    existingUserDirSet.add(d.id);
  });

  const indexSiswaProfile = (sp: Partial<SiswaProfile> & { id: string }) => {
    if (sp.id) {
      usedProfileIds.add(sp.id);
    }
    const uid = sanitizeOptionalUid(sp.uid);
    if (!uid) return;
    const profileId = sp.id || `prof_${uid}`;
    usedUids.add(uid);
    usedProfileIds.add(profileId);
    if (sp.masterRecordId) {
      existingByMasterRecordId.set(sp.masterRecordId, { uid, profileId });
    }
    const rawNisn = (sp.nisn || '').trim().toLowerCase();
    if (rawNisn) {
      existingByNisn.set(rawNisn, { uid, profileId });
      if (rawNisn.startsWith('0000') && rawNisn.length > 4) {
        existingByNisn.set(rawNisn.slice(4), { uid, profileId });
      }
    }
  };

  liveProfilesSnap.docs.forEach((d) => {
    indexSiswaProfile({ id: d.id, ...(d.data() as Omit<SiswaProfile, 'id'>) });
  });
  params.existingSiswaProfiles.forEach((sp) => indexSiswaProfile(sp));

  let currentBatch = writeBatch(db);
  const batches = [currentBatch];
  let ops = 0;

  const enqueue = (fn: (b: ReturnType<typeof writeBatch>) => void) => {
    if (ops >= 380) {
      currentBatch = writeBatch(db);
      batches.push(currentBatch);
      ops = 0;
    }
    fn(currentBatch);
    ops += 1;
  };

  let createdCount = 0;

  for (const s of targets) {
    const sanitizedRow = sanitizeMasterSiswaPayload(s);
    const cleanNisn = clampStr(s.nisNisn, 32) || makeDocId('nis');
    const paddedNisn = cleanNisn.length >= 4 ? cleanNisn : `0000${cleanNisn}`.slice(0, 32);
    const rawName = clampStr(s.namaSiswa, 120);
    const cleanName = rawName.length >= 2 ? rawName : 'Siswa PKL';
    const yearMatch = (s.tanggalMulai || '').match(/\b(20\d{2}|19\d{2})\b/);
    const rawAngkatan = yearMatch ? yearMatch[1] : clampStr((s.tanggalMulai || '').slice(0, 4), 16);
    const angkatan = rawAngkatan.length >= 4 ? rawAngkatan : '2026';
    const rawKelas = clampStr(s.kelas, 40);
    const kelas = rawKelas.length >= 2 ? rawKelas : 'XII';
    const rawJurusan = clampStr(s.konsentrasi || s.programKeahlian, 100);
    const jurusan = rawJurusan.length >= 2 ? rawJurusan : 'PKL SMK';
    const safeSlug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '.')
        .replace(/^\.+|\.+$/g, '')
        .slice(0, 32) || `siswa${sanitizedRow.noUrut}`;
    const email = `${safeSlug}.${cleanNisn.replace(/[^a-zA-Z0-9]/g, '').slice(-4) || '01'}@siswa.smkvokasi.sch.id`;

    const existingMatch =
      existingByMasterRecordId.get(s.id) ||
      existingByNisn.get(cleanNisn.toLowerCase()) ||
      existingByNisn.get(paddedNisn.toLowerCase());

    if (existingMatch && /^[a-zA-Z0-9_-]{1,128}$/.test(existingMatch.uid)) {
      const targetUid = existingMatch.uid;
      usedUids.add(targetUid);
      if (!existingUsersSet.has(targetUid)) {
        existingUsersSet.add(targetUid);
        enqueue((b) =>
          b.set(doc(db, 'users', targetUid), {
            uid: targetUid,
            email,
            displayName: cleanName,
            role: 'siswa',
            isActive: true,
            updatedBy: effectiveAdminUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        );
      }
      if (!existingUserDirSet.has(targetUid)) {
        existingUserDirSet.add(targetUid);
        enqueue((b) =>
          b.set(doc(db, 'users_directory', targetUid), {
            uid: targetUid,
            displayName: cleanName,
            role: 'siswa',
            organization: clampStr(`${kelas} · ${jurusan}`, 160),
            isActive: true,
            updatedBy: effectiveAdminUid,
            updatedAt: serverTimestamp(),
          })
        );
      }

      enqueue((b) =>
        b.update(doc(db, 'database_pkl', s.id), {
          ...sanitizedRow,
          siswaUid: targetUid,
          updatedBy: effectiveAdminUid,
          updatedAt: serverTimestamp(),
        })
      );
      createdCount += 1;
      continue;
    }

    const baseNisnSlug = cleanNisn.replace(/[^a-zA-Z0-9]/g, '').slice(0, 24) || 'nis';
    const rowSuffix = s.id.replace(/[^a-zA-Z0-9]/g, '').slice(-8) || String(createdCount + 1);
    let uid = `usr_siswa_${baseNisnSlug}_${sanitizedRow.noUrut}`.slice(0, 64);
    if (usedUids.has(uid) || usedProfileIds.has(`prof_${uid}`)) {
      uid = `usr_siswa_${baseNisnSlug}_${rowSuffix}`.slice(0, 64);
    }
    while (usedUids.has(uid) || usedProfileIds.has(`prof_${uid}`)) {
      uid = makeDocId('usr_siswa').slice(0, 64);
    }
    const profileId = `prof_${uid}`;
    usedUids.add(uid);
    usedProfileIds.add(profileId);
    existingUsersSet.add(uid);
    existingUserDirSet.add(uid);

    enqueue((b) =>
      b.set(doc(db, 'users', uid), {
        uid,
        email,
        displayName: cleanName,
        role: 'siswa',
        isActive: true,
        updatedBy: effectiveAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    enqueue((b) =>
      b.set(doc(db, 'users_directory', uid), {
        uid,
        displayName: cleanName,
        role: 'siswa',
        organization: clampStr(`${kelas} · ${jurusan}`, 160),
        isActive: true,
        updatedBy: effectiveAdminUid,
        updatedAt: serverTimestamp(),
      })
    );
    enqueue((b) =>
      b.set(doc(db, 'siswa_profiles', profileId), {
        uid,
        nisn: paddedNisn,
        fullName: cleanName,
        kelas,
        jurusan,
        angkatan,
        profileStatus: 'verified',
        ...(/^[a-zA-Z0-9_-]{1,128}$/.test(s.id) ? { masterRecordId: s.id } : {}),
        updatedBy: effectiveAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    enqueue((b) =>
      b.update(doc(db, 'database_pkl', s.id), {
        ...sanitizedRow,
        siswaUid: uid,
        updatedBy: effectiveAdminUid,
        updatedAt: serverTimestamp(),
      })
    );
    existingByNisn.set(cleanNisn.toLowerCase(), { uid, profileId });
    existingByNisn.set(paddedNisn.toLowerCase(), { uid, profileId });
    if (/^[a-zA-Z0-9_-]{1,128}$/.test(s.id)) {
      existingByMasterRecordId.set(s.id, { uid, profileId });
    }
    createdCount += 1;
  }

  try {
    for (const b of batches) {
      await b.commit();
    }
    await logSecurityAudit({
      actorUid: effectiveAdminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'AUTO_CREATE_SISWA_ACCOUNTS',
      targetCollection: 'siswa_profiles',
      targetId: 'batch_provisioning',
      summary: `Membuat & menautkan otomatis ${createdCount} akun Siswa PKL dari Master Data Siswa.`,
    });
    return { createdCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'siswa_profiles');
  }
}

export async function adminResetUserRole(params: {
  adminUid: string;
  adminName: string;
  targetUser: UserAuth;
  reason?: string;
}): Promise<{ resetProfilesCount: number; unclaimedRegistryCount: number }> {
  const effectiveAdminUid = auth.currentUser?.uid || params.adminUid;
  const targetUid = params.targetUser.uid;

  if (!effectiveAdminUid || targetUid === effectiveAdminUid || targetUid === params.adminUid) {
    throw new Error(
      'Keamanan Sistem: Admin Sekolah tidak diperbolehkan mereset akunnya sendiri yang sedang aktif digunakan.'
    );
  }
  if (isBootstrapAdminEmail(params.targetUser.email)) {
    throw new Error(
      'Keamanan Sistem: Akun Admin Sekolah Utama (Bootstrap) dilindungi dan tidak dapat direset.'
    );
  }
  if (isRoleUnassigned(params.targetUser.role)) {
    throw new Error('Akun ini sudah berstatus menunggu pemilihan peran baru.');
  }

  const oldRoleLabel = getUserRoleLabel(params.targetUser.role);
  const safeName = clampStr(params.targetUser.displayName, 120) || 'Pengguna';
  const defaultProfileId = `prof_${targetUid}`;

  const [
    siswaByUidSnap,
    guruByUidSnap,
    dudiByUidSnap,
    adminByUidSnap,
    siswaDefaultSnap,
    guruDefaultSnap,
    dudiDefaultSnap,
    adminDefaultSnap,
    masterClaimSnap,
    adminMarkerSnap,
    userDirSnap,
  ] = await Promise.all([
    getDocs(query(collection(db, 'siswa_profiles'), where('uid', '==', targetUid))),
    getDocs(query(collection(db, 'guru_profiles'), where('uid', '==', targetUid))),
    getDocs(query(collection(db, 'dudi_profiles'), where('uid', '==', targetUid))),
    getDocs(query(collection(db, 'admin_profiles'), where('uid', '==', targetUid))),
    getDoc(doc(db, 'siswa_profiles', defaultProfileId)).catch(() => null),
    getDoc(doc(db, 'guru_profiles', defaultProfileId)).catch(() => null),
    getDoc(doc(db, 'dudi_profiles', defaultProfileId)).catch(() => null),
    getDoc(doc(db, 'admin_profiles', defaultProfileId)).catch(() => null),
    getDocs(query(collection(db, 'master_role_registry'), where('claimedUid', '==', targetUid))),
    getDoc(doc(db, 'admins', targetUid)).catch(() => null),
    getDoc(doc(db, 'users_directory', targetUid)).catch(() => null),
  ]);

  const batch = writeBatch(db);

  batch.update(doc(db, 'users', targetUid), {
    role: null,
    updatedBy: effectiveAdminUid,
    updatedAt: serverTimestamp(),
  });

  if (userDirSnap?.exists()) {
    batch.update(doc(db, 'users_directory', targetUid), {
      role: null,
      organization: 'Menunggu Pemilihan Peran',
      updatedBy: effectiveAdminUid,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'users_directory', targetUid), {
      uid: targetUid,
      displayName: safeName,
      role: null,
      organization: 'Menunggu Pemilihan Peran',
      isActive: Boolean(params.targetUser.isActive),
      updatedBy: effectiveAdminUid,
      updatedAt: serverTimestamp(),
    });
  }

  if (adminMarkerSnap?.exists()) {
    batch.delete(doc(db, 'admins', targetUid));
  }

  const profileRefs = new Map<string, ReturnType<typeof doc>>();
  const collectProfileDoc = (
    colName: 'siswa_profiles' | 'guru_profiles' | 'dudi_profiles' | 'admin_profiles',
    docId: string
  ) => {
    const key = `${colName}/${docId}`;
    if (!profileRefs.has(key)) {
      profileRefs.set(key, doc(db, colName, docId));
    }
  };

  siswaByUidSnap.docs.forEach((d) => collectProfileDoc('siswa_profiles', d.id));
  guruByUidSnap.docs.forEach((d) => collectProfileDoc('guru_profiles', d.id));
  dudiByUidSnap.docs.forEach((d) => collectProfileDoc('dudi_profiles', d.id));
  adminByUidSnap.docs.forEach((d) => collectProfileDoc('admin_profiles', d.id));
  if (siswaDefaultSnap?.exists()) collectProfileDoc('siswa_profiles', siswaDefaultSnap.id);
  if (guruDefaultSnap?.exists()) collectProfileDoc('guru_profiles', guruDefaultSnap.id);
  if (dudiDefaultSnap?.exists()) collectProfileDoc('dudi_profiles', dudiDefaultSnap.id);
  if (adminDefaultSnap?.exists()) collectProfileDoc('admin_profiles', adminDefaultSnap.id);

  for (const ref of profileRefs.values()) {
    batch.update(ref, {
      profileStatus: 'incomplete',
      lastResetAt: serverTimestamp(),
      updatedBy: effectiveAdminUid,
      updatedAt: serverTimestamp(),
    });
  }

  masterClaimSnap.docs.forEach((d) => {
    batch.update(doc(db, 'master_role_registry', d.id), {
      claimedUid: '',
      verifiedStatus: 'unclaimed',
      updatedBy: effectiveAdminUid,
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
    const cleanReason = clampStr(params.reason || '', 120);
    const timeStampIso = new Date().toISOString().slice(0, 16).replace('T', ' ');
    await logSecurityAudit({
      actorUid: effectiveAdminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'RESET_USER_ROLE',
      targetCollection: 'users',
      targetId: targetUid,
      summary: clampStr(
        `Admin ${params.adminName} mereset peran ${safeName} (${params.targetUser.email}) dari ${oldRoleLabel} ke unassigned pada ${timeStampIso}${cleanReason ? ` · Alasan: ${cleanReason}` : ''}.`,
        300
      ),
    });
    return {
      resetProfilesCount: profileRefs.size,
      unclaimedRegistryCount: masterClaimSnap.size,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${targetUid}`);
  }
}

export async function adminRequestPasswordReset(params: {
  adminUid: string;
  adminName: string;
  targetUser: UserAuth;
}): Promise<string> {
  const email = (params.targetUser.email || '').trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('Alamat email pengguna tidak valid.');
  }
  try {
    await sendPasswordResetEmail(auth, email);
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'RESET_PASSWORD_EMAIL_SENT',
      targetCollection: 'users',
      targetId: params.targetUser.uid,
      summary: `Mengirim tautan atur ulang kata sandi ke ${email} (${params.targetUser.displayName}).`,
    });
    return `Tautan atur ulang kata sandi berhasil dikirim ke ${email}.`;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    if (code.includes('user-not-found')) {
      await logSecurityAudit({
        actorUid: params.adminUid,
        actorName: params.adminName,
        actorRole: 'admin',
        action: 'RESET_PASSWORD_UNLINKED_ACCOUNT',
        targetCollection: 'users',
        targetId: params.targetUser.uid,
        summary: `Permintaan reset sandi dicatat untuk akun direktori ${email} (pengguna login dengan Google / belum mendaftar Auth email-sandi).`,
      });
      return `Akun ${email} menggunakan login Google / belum memiliki kredensial sandi Firebase; catatan reset dicatat di log audit.`;
    }
    throw new Error(
      err instanceof Error ? err.message : 'Gagal mengirim email reset kata sandi.'
    );
  }
}

export function subscribePengajuanDudi(
  uid: string,
  role: UserRole,
  onData: (items: PengajuanDudi[]) => void
): Unsubscribe {
  if (role !== 'admin' && role !== 'siswa') {
    onData([]);
    return () => {};
  }
  const colRef = collection(db, 'pengajuan_dudi');
  const q = role === 'admin' ? colRef : query(colRef, where('siswaUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<PengajuanDudi, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'pengajuan_dudi')
  );
}

export async function submitPengajuanDudi(params: {
  siswaUid: string;
  siswaName: string;
  siswaKelas: string;
  siswaJurusan: string;
  anggotaKelompok: string;
  namaPerusahaan: string;
  bidangUsaha: string;
  alamatDudi: string;
  kota: string;
  namaPic: string;
  noTelpPic: string;
  gelombang: string;
  catatanPengajuan: string;
}): Promise<string> {
  const id = makeDocId('pgj');
  const path = `pengajuan_dudi/${id}`;
  const rawName = clampStr(params.siswaName, 120);
  const rawJurusan = clampStr(params.siswaJurusan, 100);
  const rawPerusahaan = clampStr(params.namaPerusahaan, 160);
  const rawBidang = clampStr(params.bidangUsaha, 120);
  const rawAlamat = clampStr(params.alamatDudi, 300);
  try {
    await setDoc(doc(db, 'pengajuan_dudi', id), {
      siswaUid: params.siswaUid,
      siswaName: rawName.length >= 2 ? rawName : 'Siswa PKL',
      siswaKelas: clampStr(params.siswaKelas, 40) || 'XII',
      siswaJurusan: rawJurusan.length >= 2 ? rawJurusan : 'Kompetensi Keahlian',
      anggotaKelompok: clampStr(params.anggotaKelompok, 400),
      namaPerusahaan: rawPerusahaan.length >= 2 ? rawPerusahaan : 'Mitra Industri PKL',
      bidangUsaha: rawBidang.length >= 2 ? rawBidang : 'Industri & Jasa',
      alamatDudi: rawAlamat.length >= 3 ? rawAlamat : 'Alamat DU/DI',
      kota: clampStr(params.kota, 80),
      namaPic: clampStr(params.namaPic, 120),
      noTelpPic: clampStr(params.noTelpPic, 60),
      gelombang: clampStr(params.gelombang, 60),
      catatanPengajuan: clampStr(params.catatanPengajuan, 600),
      status: 'menunggu',
      catatanAdmin: '',
      reviewedByUid: '',
      updatedBy: params.siswaUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reviewPengajuanDudi(params: {
  pengajuan: PengajuanDudi;
  status: 'disetujui' | 'ditolak';
  catatanAdmin: string;
  adminUid: string;
  adminName: string;
  autoAddMitraDudi?: boolean;
  existingDudi?: MitraDudi[];
}): Promise<void> {
  const path = `pengajuan_dudi/${params.pengajuan.id}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'pengajuan_dudi', params.pengajuan.id), {
    status: params.status,
    catatanAdmin: clampStr(params.catatanAdmin, 600),
    reviewedByUid: params.adminUid,
    updatedBy: params.adminUid,
    updatedAt: serverTimestamp(),
  });

  if (params.status === 'disetujui' && params.autoAddMitraDudi) {
    const alreadyExists = (params.existingDudi || []).some(
      (d) =>
        d.namaPerusahaan.trim().toLowerCase() ===
        params.pengajuan.namaPerusahaan.trim().toLowerCase()
    );
    if (!alreadyExists && (params.existingDudi?.length ?? 0) < MAX_DUDI_CAPACITY) {
      const dudiId = makeDocId('dudi');
      const nextNo = (params.existingDudi?.length ?? 0) + 1;
      const safeCompany = clampStr(params.pengajuan.namaPerusahaan, 160);
      const safeJurusan = clampStr(params.pengajuan.siswaJurusan, 200) || 'Kompetensi Keahlian';
      const safeKuotaJurusan = clampStr(params.pengajuan.siswaJurusan, 100) || 'Kompetensi Keahlian';
      batch.set(doc(db, 'mitra_dudi', dudiId), {
        adminUid: params.adminUid,
        dudiUid: '',
        noUrut: nextNo,
        kodeDudi: `DU-M${String(nextNo).padStart(3, '0')}`,
        namaPerusahaan: safeCompany.length >= 2 ? safeCompany : 'Mitra Industri PKL',
        programKeahlianRelevan: safeJurusan,
        alamatLengkap: clampStr(params.pengajuan.alamatDudi, 300),
        kotaKabupaten: clampStr(params.pengajuan.kota, 100),
        namaPimpinanHrd: clampStr(params.pengajuan.namaPic, 120),
        noTelpPic: clampStr(params.pengajuan.noTelpPic, 60),
        kuotaSiswa: 4,
        kuotaJurusanList: [{ jurusan: safeKuotaJurusan, kuota: 4 }],
        latitude: null,
        longitude: null,
        radiusToleransiMeter: DEFAULT_RADIUS_TOLERANSI_METER,
        updatedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  }

  const ntfId = makeDocId('ntf');
  batch.set(doc(db, 'notifications', ntfId), {
    recipientUid: params.pengajuan.siswaUid,
    actorUid: params.adminUid,
    actorName: clampStr(params.adminName, 120),
    penempatanId: 'global',
    relatedId: params.pengajuan.id,
    type: 'pengajuan_dudi',
    title:
      params.status === 'disetujui'
        ? 'Pengajuan Tempat PKL Disetujui'
        : 'Pengajuan Tempat PKL Ditolak',
    message: `Pengajuan lokasi ${params.pengajuan.namaPerusahaan} ${
      params.status === 'disetujui' ? 'telah disetujui' : 'ditolak'
    } oleh Koordinator PKL.${params.catatanAdmin ? ` Catatan: ${clampStr(params.catatanAdmin, 200)}` : ''}`,
    isRead: false,
    updatedBy: params.adminUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: params.status === 'disetujui' ? 'APPROVE_PENGAJUAN_DUDI' : 'REJECT_PENGAJUAN_DUDI',
      targetCollection: 'pengajuan_dudi',
      targetId: params.pengajuan.id,
      summary: `${params.status === 'disetujui' ? 'Menyetujui' : 'Menolak'} pengajuan DUDI mandiri ${params.pengajuan.namaPerusahaan} (${params.pengajuan.siswaName}).`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeLaporanKendala(
  uid: string,
  role: UserRole,
  onData: (items: LaporanKendala[]) => void
): Unsubscribe {
  if (role === 'siswa') {
    onData([]);
    return () => {};
  }
  const colRef = collection(db, 'laporan_kendala');
  const q = role === 'admin' ? colRef : query(colRef, where('pelaporUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<LaporanKendala, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'laporan_kendala')
  );
}

export async function submitLaporanKendala(params: {
  pelaporUid: string;
  pelaporName: string;
  pelaporRole: 'guru' | 'dudi' | 'admin';
  penempatanId?: string;
  siswaName?: string;
  perusahaanName?: string;
  tingkat: 'normal' | 'darurat';
  judul: string;
  deskripsi: string;
}): Promise<string> {
  const id = makeDocId('kdl');
  const path = `laporan_kendala/${id}`;
  try {
    await setDoc(doc(db, 'laporan_kendala', id), {
      pelaporUid: params.pelaporUid,
      pelaporName: clampStr(params.pelaporName, 120) || 'Pembimbing',
      pelaporRole: params.pelaporRole,
      penempatanId: sanitizeOptionalUid(params.penempatanId),
      siswaName: clampStr(params.siswaName || '', 120),
      perusahaanName: clampStr(params.perusahaanName || '', 160),
      tingkat: params.tingkat,
      judul: clampStr(params.judul, 160),
      deskripsi: clampStr(params.deskripsi, 1200),
      status: 'terbuka',
      tindakLanjutAdmin: '',
      updatedBy: params.pelaporUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateLaporanKendalaStatus(params: {
  laporanId: string;
  status: 'terbuka' | 'ditangani' | 'selesai';
  tindakLanjutAdmin: string;
  adminUid: string;
  adminName: string;
}): Promise<void> {
  const path = `laporan_kendala/${params.laporanId}`;
  try {
    await updateDoc(doc(db, 'laporan_kendala', params.laporanId), {
      status: params.status,
      tindakLanjutAdmin: clampStr(params.tindakLanjutAdmin, 800),
      updatedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    });
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'UPDATE_LAPORAN_KENDALA',
      targetCollection: 'laporan_kendala',
      targetId: params.laporanId,
      summary: `Menindaklanjuti laporan kendala (${params.status}): ${clampStr(params.tindakLanjutAdmin, 120) || '-'}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export function subscribeSertifikatPkl(
  uid: string,
  role: UserRole,
  onData: (items: SertifikatPkl[]) => void
): Unsubscribe {
  if (role !== 'admin' && role !== 'siswa') {
    onData([]);
    return () => {};
  }
  const colRef = collection(db, 'sertifikat_pkl');
  const q = role === 'admin' ? colRef : query(colRef, where('siswaUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<SertifikatPkl, 'id'>) }))
        .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, 'sertifikat_pkl')
  );
}

export async function issueSertifikatPklBatch(params: {
  adminUid: string;
  adminName: string;
  prefixNomor: string;
  startSequence: number;
  tanggalTerbit: string;
  periodeLabel: string;
  penandatanganNama: string;
  penandatanganJabatan: string;
  items: Array<{
    siswaUid?: string;
    masterSiswaId?: string;
    siswaName: string;
    kelas: string;
    jurusan: string;
    perusahaanName: string;
    nilaiAkhir: number;
    predikat: 'Sangat Baik' | 'Baik' | 'Cukup' | 'Kurang';
  }>;
}): Promise<SertifikatPkl[]> {
  if (params.items.length === 0) return [];
  let currentBatch = writeBatch(db);
  const batches = [currentBatch];
  let ops = 0;

  const enqueue = (fn: (b: ReturnType<typeof writeBatch>) => void) => {
    if (ops >= 380) {
      currentBatch = writeBatch(db);
      batches.push(currentBatch);
      ops = 0;
    }
    fn(currentBatch);
    ops += 1;
  };

  const issuedList: SertifikatPkl[] = [];

  params.items.forEach((item, idx) => {
    const id = makeDocId('cert');
    const seq = String(params.startSequence + idx).padStart(4, '0');
    const rawCertNumber = clampStr(`${seq}/${params.prefixNomor || 'SERT-PKL'}`, 80);
    const certNumber = rawCertNumber.length >= 3 ? rawCertNumber : `SERT-${seq}`;
    const rawSiswaName = clampStr(item.siswaName, 120);
    const rawJurusan = clampStr(item.jurusan, 100);
    const rawPeriode = clampStr(params.periodeLabel, 100);
    const rawTanggal = clampStr(params.tanggalTerbit, 40);
    const rawSignerName = clampStr(params.penandatanganNama, 120);
    const rawSignerRole = clampStr(params.penandatanganJabatan, 120);

    const record: SertifikatPkl = {
      id,
      certNumber,
      siswaUid: sanitizeOptionalUid(item.siswaUid),
      masterSiswaId: sanitizeOptionalUid(item.masterSiswaId),
      siswaName: rawSiswaName.length >= 2 ? rawSiswaName : 'Siswa PKL',
      kelas: clampStr(item.kelas, 40) || 'XII',
      jurusan: rawJurusan.length >= 2 ? rawJurusan : 'Kompetensi Keahlian',
      perusahaanName: clampStr(item.perusahaanName, 160) || 'Mitra Industri PKL',
      periodeLabel: rawPeriode.length >= 2 ? rawPeriode : 'Tahun Ajaran 2026/2027',
      nilaiAkhir: Math.min(100, Math.max(0, Number(item.nilaiAkhir) || 0)),
      predikat: item.predikat,
      tanggalTerbit: rawTanggal.length >= 4 ? rawTanggal : todayLocalISO(),
      penandatanganNama: rawSignerName.length >= 2 ? rawSignerName : 'Kepala Sekolah',
      penandatanganJabatan: rawSignerRole.length >= 2 ? rawSignerRole : 'Kepala Sekolah',
      adminUid: params.adminUid,
      status: 'valid',
    };
    issuedList.push(record);

    enqueue((b) =>
      b.set(doc(db, 'sertifikat_pkl', id), {
        certNumber: record.certNumber,
        siswaUid: record.siswaUid,
        masterSiswaId: record.masterSiswaId,
        siswaName: record.siswaName,
        kelas: record.kelas,
        jurusan: record.jurusan,
        perusahaanName: record.perusahaanName,
        periodeLabel: record.periodeLabel,
        nilaiAkhir: record.nilaiAkhir,
        predikat: record.predikat,
        tanggalTerbit: record.tanggalTerbit,
        penandatanganNama: record.penandatanganNama,
        penandatanganJabatan: record.penandatanganJabatan,
        adminUid: record.adminUid,
        status: 'valid',
        updatedBy: params.adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    if (record.masterSiswaId) {
      enqueue((b) =>
        b.update(doc(db, 'database_pkl', record.masterSiswaId), {
          statusSertifikat: 'Sudah Diterima Siswa',
          updatedBy: params.adminUid,
          updatedAt: serverTimestamp(),
        })
      );
    }
  });

  try {
    for (const b of batches) {
      await b.commit();
    }
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'ISSUE_SERTIFIKAT_PKL',
      targetCollection: 'sertifikat_pkl',
      targetId: issuedList[0]?.id || 'batch',
      summary: `Menerbitkan ${issuedList.length} sertifikat kelulusan PKL resmi dengan validasi QR Code.`,
    });
    return issuedList;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'sertifikat_pkl');
  }
}

export async function updateSertifikatStatus(params: {
  certId: string;
  status: 'valid' | 'dicabut';
  adminUid: string;
  adminName: string;
}): Promise<void> {
  const path = `sertifikat_pkl/${params.certId}`;
  try {
    await updateDoc(doc(db, 'sertifikat_pkl', params.certId), {
      status: params.status,
      updatedBy: params.adminUid,
      updatedAt: serverTimestamp(),
    });
    await logSecurityAudit({
      actorUid: params.adminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'UPDATE_SERTIFIKAT_STATUS',
      targetCollection: 'sertifikat_pkl',
      targetId: params.certId,
      summary: `Status sertifikat ${params.certId} diubah menjadi ${params.status.toUpperCase()}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function verifySertifikatById(certId: string): Promise<SertifikatPkl | null> {
  const cleanId = clampStr(certId, 128);
  if (!cleanId) return null;
  try {
    const snap = await getDoc(doc(db, 'sertifikat_pkl', cleanId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<SertifikatPkl, 'id'>) };
  } catch {
    return null;
  }
}

export async function syncGuruPembimbingFromExcel(params: {
  adminUid: string;
  adminName: string;
  rows: ParsedGuruSyncRow[];
  existingGurus: GuruProfile[];
  existingUsers: UserAuth[];
}): Promise<{ insertedCount: number; updatedCount: number; failedCount: number }> {
  const effectiveAdminUid = auth.currentUser?.uid || params.adminUid;
  const validRows = params.rows.filter(
    (r) => r.action === 'insert' || r.action === 'update'
  );
  const failedCount = params.rows.filter((r) => r.action === 'invalid').length;

  if (validRows.length === 0) {
    return { insertedCount: 0, updatedCount: 0, failedCount };
  }

  const [
    liveUsersSnap,
    liveDirSnap,
    liveGurusSnap,
    liveMasterRegSnap,
    liveOnboardingDirSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'users')).catch(() => null),
    getDocs(collection(db, 'users_directory')).catch(() => null),
    getDocs(collection(db, 'guru_profiles')).catch(() => null),
    getDocs(collection(db, 'master_role_registry')).catch(() => null),
    getDocs(collection(db, 'onboarding_directory')).catch(() => null),
  ]);

  const existingUsersMap = new Map<string, UserAuth>();
  const usedUids = new Set<string>();
  const usedEmails = new Set<string>();
  const uidByEmail = new Map<string, string>();

  const registerUser = (u: UserAuth) => {
    existingUsersMap.set(u.uid, u);
    usedUids.add(u.uid);
    const em = (u.email || '').trim().toLowerCase();
    if (em) {
      usedEmails.add(em);
      uidByEmail.set(em, u.uid);
    }
  };

  if (liveUsersSnap) {
    liveUsersSnap.docs.forEach((d) =>
      registerUser({ ...(d.data() as UserAuth), uid: d.id })
    );
  } else {
    params.existingUsers.forEach(registerUser);
  }

  const existingUserDirIds = new Set<string>(
    liveDirSnap ? liveDirSnap.docs.map((d) => d.id) : []
  );

  const liveGurusById = new Map<string, GuruProfile>();
  const liveGurusByNip = new Map<string, GuruProfile>();
  const liveGurusByEmail = new Map<string, GuruProfile>();
  const usedProfileIds = new Set<string>();

  const registerGuru = (g: GuruProfile) => {
    liveGurusById.set(g.id, g);
    usedProfileIds.add(g.id);
    usedUids.add(g.uid);
    const nipKey = g.nip.trim().toLowerCase().replace(/\s+/g, '');
    if (nipKey) liveGurusByNip.set(nipKey, g);
    const linkedEmail = (existingUsersMap.get(g.uid)?.email || '').trim().toLowerCase();
    if (linkedEmail) liveGurusByEmail.set(linkedEmail, g);
  };

  if (liveGurusSnap) {
    liveGurusSnap.docs.forEach((d) =>
      registerGuru({ id: d.id, ...(d.data() as Omit<GuruProfile, 'id'>) })
    );
  } else {
    params.existingGurus.forEach(registerGuru);
  }

  const existingMasterRegIds = new Set<string>(
    liveMasterRegSnap ? liveMasterRegSnap.docs.map((d) => d.id) : []
  );
  const existingOnboardingDirIds = new Set<string>(
    liveOnboardingDirSnap ? liveOnboardingDirSnap.docs.map((d) => d.id) : []
  );

  let currentBatch = writeBatch(db);
  const batches = [currentBatch];
  let ops = 0;

  const enqueue = (fn: (b: ReturnType<typeof writeBatch>) => void) => {
    if (ops >= 360) {
      currentBatch = writeBatch(db);
      batches.push(currentBatch);
      ops = 0;
    }
    fn(currentBatch);
    ops += 1;
  };

  const writtenMasterIds = new Set<string>();
  const writtenDirIds = new Set<string>();

  let insertedCount = 0;
  let updatedCount = 0;

  for (let i = 0; i < validRows.length; i += 1) {
    const row = validRows[i];
    const rawName = clampStr(row.data.fullName, 120);
    const safeName = rawName.length >= 2 ? rawName : 'Guru Pembimbing';
    const rawNip = clampStr(row.data.nip, 40);
    const safeNip = rawNip.length >= 4 ? rawNip : rawNip ? `0000${rawNip}`.slice(0, 40) : '0000';
    const rawBidang = clampStr(row.data.bidangKeahlian, 120);
    const safeBidang = rawBidang.length >= 2 ? rawBidang : 'Teknologi & Kejuruan';
    const rawJabatan = clampStr(row.data.jabatan, 100);
    const safeJabatan = rawJabatan.length >= 2 ? rawJabatan : 'Guru Pembimbing PKL';
    const safeKontak = clampStr(row.data.noKontak || '', 40);
    const safeKuota = Math.min(100, Math.max(1, Math.round(Number(row.data.kuotaMaksimal) || 15)));

    const nipKey = safeNip.toLowerCase().replace(/\s+/g, '');
    const emailNorm = (row.data.email || '').trim().toLowerCase();

    const matchedProfile =
      (row.matchedProfileId ? liveGurusById.get(row.matchedProfileId) : undefined) ||
      (nipKey ? liveGurusByNip.get(nipKey) : undefined) ||
      (emailNorm ? liveGurusByEmail.get(emailNorm) : undefined);

    let targetUid = '';
    let targetProfileId = '';

    if (matchedProfile) {
      targetUid = matchedProfile.uid;
      targetProfileId = matchedProfile.id;

      enqueue((b) =>
        b.update(doc(db, 'guru_profiles', targetProfileId), {
          nip: safeNip.length >= 4 ? safeNip : matchedProfile.nip,
          fullName: safeName.length >= 2 ? safeName : matchedProfile.fullName,
          bidangKeahlian: safeBidang.length >= 2 ? safeBidang : matchedProfile.bidangKeahlian,
          jabatan: safeJabatan.length >= 2 ? safeJabatan : matchedProfile.jabatan,
          noKontak: safeKontak,
          kuotaMaksimal: safeKuota,
          updatedBy: effectiveAdminUid,
          updatedAt: serverTimestamp(),
        })
      );

      if (existingUsersMap.has(targetUid)) {
        enqueue((b) =>
          b.update(doc(db, 'users', targetUid), {
            displayName: safeName,
            updatedBy: effectiveAdminUid,
            updatedAt: serverTimestamp(),
          })
        );
      }

      if (existingUserDirIds.has(targetUid)) {
        enqueue((b) =>
          b.update(doc(db, 'users_directory', targetUid), {
            displayName: safeName,
            organization: clampStr(safeBidang, 160),
            updatedBy: effectiveAdminUid,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        existingUserDirIds.add(targetUid);
        enqueue((b) =>
          b.set(doc(db, 'users_directory', targetUid), {
            uid: targetUid,
            displayName: safeName,
            role: 'guru',
            organization: clampStr(safeBidang, 160),
            isActive: true,
            updatedBy: effectiveAdminUid,
            updatedAt: serverTimestamp(),
          })
        );
      }

      updatedCount += 1;
    } else {
      let uid = makeDocId('usr_guru').slice(0, 64);
      while (usedUids.has(uid) || usedProfileIds.has(`prof_${uid}`)) {
        uid = makeDocId('usr_guru').slice(0, 64);
      }
      targetUid = uid;
      targetProfileId = `prof_${uid}`;
      usedUids.add(uid);
      usedProfileIds.add(targetProfileId);

      const safeSlug =
        safeName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '.')
          .replace(/^\.+|\.+$/g, '')
          .slice(0, 28) || `guru${i + 1}`;
      const nipTail = safeNip.replace(/[^a-zA-Z0-9]/g, '').slice(-4) || String(1000 + i);
      let resolvedEmail = emailNorm || `${safeSlug}.${nipTail}@guru.smkvokasi.sch.id`;
      if (usedEmails.has(resolvedEmail)) {
        resolvedEmail = `${safeSlug}.${nipTail}.${i + 1}@guru.smkvokasi.sch.id`;
      }
      usedEmails.add(resolvedEmail);

      enqueue((b) =>
        b.set(doc(db, 'users', targetUid), {
          uid: targetUid,
          email: clampStr(resolvedEmail, 200),
          displayName: safeName,
          role: 'guru',
          isActive: true,
          updatedBy: effectiveAdminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      existingUsersMap.set(targetUid, {
        uid: targetUid,
        email: resolvedEmail,
        displayName: safeName,
        role: 'guru',
        isActive: true,
      });

      existingUserDirIds.add(targetUid);
      enqueue((b) =>
        b.set(doc(db, 'users_directory', targetUid), {
          uid: targetUid,
          displayName: safeName,
          role: 'guru',
          organization: clampStr(safeBidang, 160),
          isActive: true,
          updatedBy: effectiveAdminUid,
          updatedAt: serverTimestamp(),
        })
      );

      enqueue((b) =>
        b.set(doc(db, 'guru_profiles', targetProfileId), {
          uid: targetUid,
          nip: safeNip.length >= 4 ? safeNip : `0000${safeNip}`.slice(0, 40),
          fullName: safeName,
          bidangKeahlian: safeBidang,
          jabatan: safeJabatan,
          noKontak: safeKontak,
          kuotaMaksimal: safeKuota,
          updatedBy: effectiveAdminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      insertedCount += 1;
    }

    // Sync Master Role Registry & Onboarding Directory
    if (safeName.length >= 2) {
      const masterPayload = buildMasterGuruRegistryPayload({
        adminUid: effectiveAdminUid,
        sourceCollection: 'guru_profiles',
        sourceRecordId: targetProfileId,
        fullName: safeName,
        nip: safeNip,
        bidangKeahlian: safeBidang,
        jabatan: safeJabatan,
      });

      if (!writtenMasterIds.has(masterPayload.masterId)) {
        writtenMasterIds.add(masterPayload.masterId);
        const masterRef = doc(db, 'master_role_registry', masterPayload.masterId);
        if (existingMasterRegIds.has(masterPayload.masterId)) {
          enqueue((b) =>
            b.update(masterRef, {
              sourceCollection: masterPayload.fields.sourceCollection,
              sourceRecordId: masterPayload.fields.sourceRecordId,
              fullName: masterPayload.fields.fullName,
              fullNameLower: masterPayload.fields.fullNameLower,
              identifierNumber: masterPayload.fields.identifierNumber,
              bidangKeahlian: masterPayload.fields.bidangKeahlian,
              jabatan: masterPayload.fields.jabatan,
              updatedBy: effectiveAdminUid,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          existingMasterRegIds.add(masterPayload.masterId);
          enqueue((b) =>
            b.set(masterRef, {
              ...masterPayload.fields,
              updatedBy: effectiveAdminUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }

      if (!writtenDirIds.has(masterPayload.masterId)) {
        writtenDirIds.add(masterPayload.masterId);
        const dirPayload = buildOnboardingDirectoryFromMaster(masterPayload.fields);
        const dirRef = doc(db, 'onboarding_directory', masterPayload.masterId);
        if (existingOnboardingDirIds.has(masterPayload.masterId)) {
          enqueue((b) =>
            b.update(dirRef, {
              role: dirPayload.role,
              fullName: dirPayload.fullName,
              fullNameLower: dirPayload.fullNameLower,
              subtitle: dirPayload.subtitle,
              updatedBy: effectiveAdminUid,
              updatedAt: serverTimestamp(),
            })
          );
        } else {
          existingOnboardingDirIds.add(masterPayload.masterId);
          enqueue((b) =>
            b.set(dirRef, {
              ...dirPayload,
              updatedBy: effectiveAdminUid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            })
          );
        }
      }
    }
  }

  try {
    for (const batch of batches) {
      await batch.commit();
    }
    await logSecurityAudit({
      actorUid: effectiveAdminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'SYNC_EXCEL_GURU_PEMBIMBING',
      targetCollection: 'guru_profiles',
      targetId: 'bulk_excel_sync',
      summary: `Sinkronisasi Excel Guru Pembimbing: ${insertedCount} ditambahkan, ${updatedCount} diperbarui, ${failedCount} gagal validasi.`,
    });
    return { insertedCount, updatedCount, failedCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'guru_profiles');
  }
}

export async function syncDudiInstrukturFromExcel(params: {
  adminUid: string;
  adminName: string;
  rows: ParsedDudiSyncRow[];
  existingDudis: DudiProfile[];
  existingMitraDudi: MitraDudi[];
  existingUsers: UserAuth[];
}): Promise<{ insertedCount: number; updatedCount: number; failedCount: number }> {
  const effectiveAdminUid = auth.currentUser?.uid || params.adminUid;
  const validRows = params.rows.filter(
    (r) => r.action === 'insert' || r.action === 'update'
  );
  const failedCount = params.rows.filter((r) => r.action === 'invalid').length;

  if (validRows.length === 0) {
    return { insertedCount: 0, updatedCount: 0, failedCount };
  }

  const [
    liveUsersSnap,
    liveDirSnap,
    liveDudisSnap,
    liveMitraSnap,
  ] = await Promise.all([
    getDocs(collection(db, 'users')).catch(() => null),
    getDocs(collection(db, 'users_directory')).catch(() => null),
    getDocs(collection(db, 'dudi_profiles')).catch(() => null),
    getDocs(collection(db, 'mitra_dudi')).catch(() => null),
  ]);

  const existingUsersMap = new Map<string, UserAuth>();
  const usedUids = new Set<string>();
  const usedEmails = new Set<string>();

  const registerUser = (u: UserAuth) => {
    existingUsersMap.set(u.uid, u);
    usedUids.add(u.uid);
    const em = (u.email || '').trim().toLowerCase();
    if (em) usedEmails.add(em);
  };

  if (liveUsersSnap) {
    liveUsersSnap.docs.forEach((d) =>
      registerUser({ ...(d.data() as UserAuth), uid: d.id })
    );
  } else {
    params.existingUsers.forEach(registerUser);
  }

  const existingUserDirIds = new Set<string>(
    liveDirSnap ? liveDirSnap.docs.map((d) => d.id) : []
  );

  const liveDudisById = new Map<string, DudiProfile>();
  const liveDudisByComposite = new Map<string, DudiProfile>();
  const usedProfileIds = new Set<string>();

  const registerDudi = (d: DudiProfile) => {
    liveDudisById.set(d.id, d);
    usedProfileIds.add(d.id);
    usedUids.add(d.uid);
    const key = `${normalizePersonName(d.namaPerusahaan)}::${normalizePersonName(d.namaPembimbing)}`;
    if (key !== '::') liveDudisByComposite.set(key, d);
  };

  if (liveDudisSnap) {
    liveDudisSnap.docs.forEach((d) =>
      registerDudi({ id: d.id, ...(d.data() as Omit<DudiProfile, 'id'>) })
    );
  } else {
    params.existingDudis.forEach(registerDudi);
  }

  const liveMitraById = new Map<string, MitraDudi>();
  const liveMitraByCompany = new Map<string, MitraDudi>();
  const usedKodeDudi = new Set<string>();
  let maxNoUrut = 0;

  const registerMitra = (m: MitraDudi) => {
    liveMitraById.set(m.id, m);
    if (m.kodeDudi) usedKodeDudi.add(m.kodeDudi.trim().toLowerCase());
    if (typeof m.noUrut === 'number' && m.noUrut > maxNoUrut) {
      maxNoUrut = m.noUrut;
    }
    const compKey = normalizePersonName(m.namaPerusahaan);
    if (compKey && !liveMitraByCompany.has(compKey)) {
      liveMitraByCompany.set(compKey, m);
    }
  };

  if (liveMitraSnap) {
    liveMitraSnap.docs.forEach((d) =>
      registerMitra({ id: d.id, ...(d.data() as Omit<MitraDudi, 'id'>) })
    );
  } else {
    params.existingMitraDudi.forEach(registerMitra);
  }

  let currentBatch = writeBatch(db);
  const batches = [currentBatch];
  let ops = 0;

  const enqueue = (fn: (b: ReturnType<typeof writeBatch>) => void) => {
    if (ops >= 360) {
      currentBatch = writeBatch(db);
      batches.push(currentBatch);
      ops = 0;
    }
    fn(currentBatch);
    ops += 1;
  };

  let insertedCount = 0;
  let updatedCount = 0;

  // Coalesce mitra_dudi upserts by normalized company name so multiple instructors
  // at the same company merge cleanly into one mitra_dudi write.
  const mitraUpdates = new Map<
    string,
    { id: string; payload: ReturnType<typeof sanitizeMitraDudiPayload> }
  >();
  const mitraCreates = new Map<
    string,
    { id: string; payload: ReturnType<typeof sanitizeMitraDudiPayload> }
  >();
  let currentMitraTotal = liveMitraById.size;

  for (let i = 0; i < validRows.length; i += 1) {
    const row = validRows[i];
    const rawName = clampStr(row.data.namaPembimbing, 120);
    const safeName = rawName.length >= 2 ? rawName : 'Pembimbing Industri';
    const rawJabatan = clampStr(row.data.jabatan, 100);
    const safeJabatan = rawJabatan.length >= 2 ? rawJabatan : 'Pembimbing Industri';
    const rawPerusahaan = clampStr(row.data.namaPerusahaan, 140);
    const safePerusahaan = rawPerusahaan.length >= 2 ? rawPerusahaan : 'Mitra Industri PKL';
    const rawBidang = clampStr(row.data.bidangUsaha, 120);
    const safeBidang = rawBidang.length >= 2 ? rawBidang : 'Teknologi & Industri';
    const safeAlamat = clampStr(row.data.alamatLengkap, 300);
    const rawKota = clampStr(row.data.kota, 80);
    const safeKota = rawKota.length >= 2 ? rawKota : 'Indonesia';
    const safeKontak = clampStr(row.data.noKontak || '', 40);
    const emailNorm = (row.data.email || '').trim().toLowerCase();

    const compositeKey = `${normalizePersonName(safePerusahaan)}::${normalizePersonName(safeName)}`;
    const matchedProfile =
      (row.matchedProfileId ? liveDudisById.get(row.matchedProfileId) : undefined) ||
      liveDudisByComposite.get(compositeKey);

    let targetUid = '';
    let targetProfileId = '';

    if (matchedProfile) {
      targetUid = matchedProfile.uid;
      targetProfileId = matchedProfile.id;

      enqueue((b) =>
        b.update(doc(db, 'dudi_profiles', targetProfileId), {
          namaPerusahaan: safePerusahaan.length >= 2 ? safePerusahaan : matchedProfile.namaPerusahaan,
          bidangUsaha: safeBidang.length >= 2 ? safeBidang : matchedProfile.bidangUsaha,
          namaPembimbing: safeName.length >= 2 ? safeName : matchedProfile.namaPembimbing,
          jabatan: safeJabatan.length >= 2 ? safeJabatan : matchedProfile.jabatan,
          kota: safeKota.length >= 2 ? safeKota : matchedProfile.kota,
          noKontak: safeKontak,
          updatedBy: effectiveAdminUid,
          updatedAt: serverTimestamp(),
        })
      );

      if (existingUsersMap.has(targetUid)) {
        enqueue((b) =>
          b.update(doc(db, 'users', targetUid), {
            displayName: safeName,
            updatedBy: effectiveAdminUid,
            updatedAt: serverTimestamp(),
          })
        );
      }

      if (existingUserDirIds.has(targetUid)) {
        enqueue((b) =>
          b.update(doc(db, 'users_directory', targetUid), {
            displayName: safeName,
            organization: clampStr(safePerusahaan, 160),
            updatedBy: effectiveAdminUid,
            updatedAt: serverTimestamp(),
          })
        );
      } else {
        existingUserDirIds.add(targetUid);
        enqueue((b) =>
          b.set(doc(db, 'users_directory', targetUid), {
            uid: targetUid,
            displayName: safeName,
            role: 'dudi',
            organization: clampStr(safePerusahaan, 160),
            isActive: true,
            updatedBy: effectiveAdminUid,
            updatedAt: serverTimestamp(),
          })
        );
      }

      updatedCount += 1;
    } else {
      let uid = makeDocId('usr_dudi').slice(0, 64);
      while (usedUids.has(uid) || usedProfileIds.has(`prof_${uid}`)) {
        uid = makeDocId('usr_dudi').slice(0, 64);
      }
      targetUid = uid;
      targetProfileId = `prof_${uid}`;
      usedUids.add(uid);
      usedProfileIds.add(targetProfileId);

      const safeSlug =
        safeName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '.')
          .replace(/^\.+|\.+$/g, '')
          .slice(0, 28) || `instruktur${i + 1}`;
      let resolvedEmail = emailNorm || `${safeSlug}.${1000 + i}@dudi.smkvokasi.sch.id`;
      if (usedEmails.has(resolvedEmail)) {
        resolvedEmail = `${safeSlug}.${1000 + i}.${Date.now().toString().slice(-4)}@dudi.smkvokasi.sch.id`;
      }
      usedEmails.add(resolvedEmail);

      enqueue((b) =>
        b.set(doc(db, 'users', targetUid), {
          uid: targetUid,
          email: clampStr(resolvedEmail, 200),
          displayName: safeName,
          role: 'dudi',
          isActive: true,
          updatedBy: effectiveAdminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
      existingUsersMap.set(targetUid, {
        uid: targetUid,
        email: resolvedEmail,
        displayName: safeName,
        role: 'dudi',
        isActive: true,
      });

      existingUserDirIds.add(targetUid);
      enqueue((b) =>
        b.set(doc(db, 'users_directory', targetUid), {
          uid: targetUid,
          displayName: safeName,
          role: 'dudi',
          organization: clampStr(safePerusahaan, 160),
          isActive: true,
          updatedBy: effectiveAdminUid,
          updatedAt: serverTimestamp(),
        })
      );

      enqueue((b) =>
        b.set(doc(db, 'dudi_profiles', targetProfileId), {
          uid: targetUid,
          namaPerusahaan: safePerusahaan,
          bidangUsaha: safeBidang,
          namaPembimbing: safeName,
          jabatan: safeJabatan,
          kota: safeKota,
          noKontak: safeKontak,
          updatedBy: effectiveAdminUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );

      insertedCount += 1;
    }

    // Coalesce corresponding mitra_dudi company entry
    const companyKey = normalizePersonName(safePerusahaan);
    if (companyKey) {
      const existingMitra =
        (row.matchedMitraId ? liveMitraById.get(row.matchedMitraId) : undefined) ||
        liveMitraByCompany.get(companyKey);

      if (existingMitra) {
        const prevDraft = mitraUpdates.get(companyKey)?.payload;
        const base = prevDraft || existingMitra;
        const mergedPayload = sanitizeMitraDudiPayload({
          dudiUid: base.dudiUid || targetUid,
          noUrut: base.noUrut,
          kodeDudi: base.kodeDudi,
          namaPerusahaan: safePerusahaan,
          programKeahlianRelevan:
            row.data.kuotaJurusanList.length > 0
              ? row.data.kuotaJurusanList.map((k) => k.jurusan).join(', ')
              : base.programKeahlianRelevan && base.programKeahlianRelevan !== 'Umum'
                ? base.programKeahlianRelevan
                : safeBidang,
          alamatLengkap: safeAlamat || base.alamatLengkap,
          kotaKabupaten: safeKota || base.kotaKabupaten,
          namaPimpinanHrd: base.namaPimpinanHrd || safeName,
          noTelpPic: safeKontak || base.noTelpPic,
          kuotaSiswa: row.data.hasExplicitKuota ? row.data.kuotaSiswa : base.kuotaSiswa,
          kuotaJurusanList: row.data.hasExplicitKuota
            ? row.data.kuotaJurusanList
            : base.kuotaJurusanList,
          latitude: base.latitude ?? null,
          longitude: base.longitude ?? null,
          radiusToleransiMeter: base.radiusToleransiMeter ?? DEFAULT_RADIUS_TOLERANSI_METER,
        });
        mitraUpdates.set(companyKey, { id: existingMitra.id, payload: mergedPayload });
      } else {
        const existingPending = mitraCreates.get(companyKey);
        if (existingPending) {
          const prev = existingPending.payload;
          const mergedCreate = sanitizeMitraDudiPayload({
            ...prev,
            alamatLengkap: safeAlamat || prev.alamatLengkap,
            kotaKabupaten: safeKota || prev.kotaKabupaten,
            noTelpPic: safeKontak || prev.noTelpPic,
            kuotaSiswa: row.data.hasExplicitKuota ? row.data.kuotaSiswa : prev.kuotaSiswa,
            kuotaJurusanList: row.data.hasExplicitKuota
              ? row.data.kuotaJurusanList
              : prev.kuotaJurusanList,
            programKeahlianRelevan:
              row.data.kuotaJurusanList.length > 0
                ? row.data.kuotaJurusanList.map((k) => k.jurusan).join(', ')
                : prev.programKeahlianRelevan,
          });
          mitraCreates.set(companyKey, { id: existingPending.id, payload: mergedCreate });
        } else if (currentMitraTotal < MAX_DUDI_CAPACITY) {
          currentMitraTotal += 1;
          maxNoUrut = Math.min(5000, maxNoUrut + 1);
          let codeSeq = maxNoUrut;
          let kodeDudi = `DU-${String(codeSeq).padStart(3, '0')}`;
          while (usedKodeDudi.has(kodeDudi.toLowerCase())) {
            codeSeq += 1;
            kodeDudi = `DU-${String(codeSeq).padStart(3, '0')}`;
          }
          usedKodeDudi.add(kodeDudi.toLowerCase());

          const mitraId = makeDocId('dudi');
          const createPayload = sanitizeMitraDudiPayload({
            dudiUid: targetUid,
            noUrut: maxNoUrut,
            kodeDudi,
            namaPerusahaan: safePerusahaan,
            programKeahlianRelevan:
              row.data.kuotaJurusanList.length > 0
                ? row.data.kuotaJurusanList.map((k) => k.jurusan).join(', ')
                : safeBidang,
            alamatLengkap: safeAlamat,
            kotaKabupaten: safeKota,
            namaPimpinanHrd: safeName,
            noTelpPic: safeKontak,
            kuotaSiswa: row.data.hasExplicitKuota ? row.data.kuotaSiswa : 5,
            kuotaJurusanList: row.data.hasExplicitKuota ? row.data.kuotaJurusanList : [],
            latitude: null,
            longitude: null,
            radiusToleransiMeter: DEFAULT_RADIUS_TOLERANSI_METER,
          });
          mitraCreates.set(companyKey, { id: mitraId, payload: createPayload });
        }
      }
    }
  }

  for (const entry of mitraUpdates.values()) {
    enqueue((b) =>
      b.update(doc(db, 'mitra_dudi', entry.id), {
        ...entry.payload,
        updatedBy: effectiveAdminUid,
        updatedAt: serverTimestamp(),
      })
    );
  }

  for (const entry of mitraCreates.values()) {
    enqueue((b) =>
      b.set(doc(db, 'mitra_dudi', entry.id), {
        adminUid: effectiveAdminUid,
        ...entry.payload,
        updatedBy: effectiveAdminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  }

  try {
    for (const batch of batches) {
      await batch.commit();
    }
    await logSecurityAudit({
      actorUid: effectiveAdminUid,
      actorName: params.adminName,
      actorRole: 'admin',
      action: 'SYNC_EXCEL_DUDI_INSTRUKTUR',
      targetCollection: 'dudi_profiles',
      targetId: 'bulk_excel_sync',
      summary: `Sinkronisasi Excel Mitra DU/DI & Instruktur: ${insertedCount} ditambahkan, ${updatedCount} diperbarui, ${failedCount} gagal validasi.`,
    });
    return { insertedCount, updatedCount, failedCount };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'dudi_profiles');
  }
}


