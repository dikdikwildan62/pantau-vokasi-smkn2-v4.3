import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  AlertCircle,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  LockKeyhole,
  LogIn,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { auth, FIREBASE_PROJECT_ID, googleAuthProvider } from '../lib/firebase';
import { normalizePersonName } from '../lib/masterRegistry';
import { fetchUserAuth, registerUserWithProfile } from '../lib/pklService';
import { isSafeImageDataUrl } from '../lib/presensiUtils';
import type { PublicSchoolBranding, UserAuth, UserRole } from '../types/pkl';
import { AdminCaptchaField } from './AdminCaptchaField';
import { BrandLogo } from './BrandLogo';
import { ThemeSwitcher } from './ThemeSwitcher';

const DEFAULT_SCHOOL_LOGO =
  '/assets/aistudio/LOGO_SMKN2GARUT_BARU-removebg-preview__1__fac0ef89.png';

interface GateStatus {
  envConfigured: boolean;
  claimed: boolean;
  ready: boolean;
}

type MatchStatus =
  | 'idle'
  | 'loading'
  | 'found'
  | 'not_found'
  | 'already_claimed'
  | 'error';

interface MatchedMasterRecord {
  masterId: string;
  role: 'siswa' | 'guru';
  fullName: string;
  identifierNumber: string;
  kelas: string;
  jurusan: string;
  angkatan: string;
  bidangKeahlian: string;
  jabatan: string;
  alreadyOwnedByMe?: boolean;
}

interface AutocompleteSuggestion {
  id: string;
  role: 'siswa' | 'guru';
  fullName: string;
  subtitle: string;
}

const NOT_FOUND_MESSAGE =
  'Data tidak ditemukan. Pastikan penulisan Nama Lengkap sudah sesuai. Jika data Anda belum terdaftar, silakan hubungi Admin Sekolah untuk pengimputan data Anda ke dalam database aplikasi PantauVokasi.';

function renderHighlightedMatch(text: string, query: string) {
  const normalizedQuery = normalizePersonName(query);
  if (!normalizedQuery) return text;
  const lowerText = text.toLowerCase();
  const matchIdx = lowerText.indexOf(normalizedQuery);
  if (matchIdx === -1) return text;

  const before = text.slice(0, matchIdx);
  const match = text.slice(matchIdx, matchIdx + normalizedQuery.length);
  const after = text.slice(matchIdx + normalizedQuery.length);

  return (
    <>
      {before}
      <mark className="bg-transparent font-bold pv-accent-text">{match}</mark>
      {after}
    </>
  );
}

interface AuthGateProps {
  firebaseUser: User | null;
  needsOnboarding: boolean;
  wasRoleReset?: boolean;
  schoolBranding?: PublicSchoolBranding | null;
  initialOnboardingRole?: UserRole | null;
  externalErrorMsg?: string;
  onClearExternalError?: () => void;
  onBeforeGoogleLogin?: (intendedRole: UserRole) => void;
  onCancelGoogleLogin?: () => void;
  onRegistered: (userAuth: UserAuth, adminGateToken?: string) => void;
}

export function AuthGate({
  firebaseUser,
  needsOnboarding,
  wasRoleReset = false,
  schoolBranding,
  initialOnboardingRole = null,
  externalErrorMsg = '',
  onClearExternalError,
  onBeforeGoogleLogin,
  onCancelGoogleLogin,
  onRegistered,
}: AuthGateProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [loginRole, setLoginRole] = useState<UserRole | null>(null);
  const loginCardRef = useRef<HTMLDivElement | null>(null);
  const [loginLogoError, setLoginLogoError] = useState(false);
  const resolvedSchoolName =
    (schoolBranding?.namaSekolah || '').trim() || 'SMKN 2 Garut';
  const resolvedSchoolLogo = isSafeImageDataUrl(schoolBranding?.logoDataUrl)
    ? schoolBranding.logoDataUrl
    : DEFAULT_SCHOOL_LOGO;

  useEffect(() => {
    setLoginLogoError(false);
  }, [resolvedSchoolLogo]);
  const [errorMsg, setErrorMsg] = useState('');
  const [unauthorizedHost, setUnauthorizedHost] = useState('');
  const [copiedHost, setCopiedHost] = useState(false);

  // Onboarding state across all 4 PKL roles
  const [selectedRole, setSelectedRole] = useState<UserRole>(
    initialOnboardingRole || 'siswa'
  );
  const [fullName, setFullName] = useState(firebaseUser?.displayName || '');

  useEffect(() => {
    if (needsOnboarding && initialOnboardingRole) {
      setSelectedRole(initialOnboardingRole);
    }
  }, [needsOnboarding, initialOnboardingRole]);

  // Master-verified onboarding state for Siswa PKL & Guru Pembimbing
  const [matchStatus, setMatchStatus] = useState<MatchStatus>('idle');
  const [matchedRecord, setMatchedRecord] = useState<MatchedMasterRecord | null>(null);
  const [matchMessage, setMatchMessage] = useState('');
  const lastSearchedKeyRef = useRef('');
  const searchAbortRef = useRef<AbortController | null>(null);

  // Role-filtered autocomplete state
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestion[]>([]);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestFetchedKey, setSuggestFetchedKey] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const [isNameInputFocused, setIsNameInputFocused] = useState(false);
  const suggestAbortRef = useRef<AbortController | null>(null);
  const skipNextSuggestRef = useRef(false);
  const autocompleteContainerRef = useRef<HTMLDivElement | null>(null);
  const activeOptionRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // DUDI onboarding state
  const [namaPerusahaan, setNamaPerusahaan] = useState('');
  const [bidangUsaha, setBidangUsaha] = useState('Teknologi & Rekayasa');
  const [jabatanDudi, setJabatanDudi] = useState('Pembimbing Lapangan');
  const [kota, setKota] = useState('Bandung');

  // Admin Sekolah onboarding state & security gate
  const [nipAdmin, setNipAdmin] = useState('');
  const [unitKerja, setUnitKerja] = useState('SMK Vokasi — Pokja PKL');
  const [jabatanAdmin, setJabatanAdmin] = useState('Admin Sekolah / Pokja PKL');

  const [gateStatus, setGateStatus] = useState<GateStatus | null>(null);
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaRefresh, setCaptchaRefresh] = useState(0);

  const [submitting, setSubmitting] = useState(false);

  const fetchGateStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin-gate/status', {
        method: 'GET',
        cache: 'no-store',
      });
      if (res.ok) {
        setGateStatus((await res.json()) as GateStatus);
      }
    } catch {
      // Handled at submit time if server is temporarily unreachable
    }
  }, []);

  const runMasterSearch = useCallback(
    async (role: 'siswa' | 'guru', rawName: string, force = false) => {
      if (!firebaseUser) return;
      const normalized = normalizePersonName(rawName);
      if (normalized.length < 2) {
        searchAbortRef.current?.abort();
        lastSearchedKeyRef.current = '';
        setMatchStatus('idle');
        setMatchedRecord(null);
        setMatchMessage('');
        return;
      }

      const searchKey = `${role}:${normalized}`;
      if (!force && lastSearchedKeyRef.current === searchKey) {
        return;
      }

      lastSearchedKeyRef.current = searchKey;
      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setMatchStatus('loading');
      setMatchedRecord(null);
      setMatchMessage('');

      try {
        const idToken = await firebaseUser.getIdToken();
        if (controller.signal.aborted) return;

        const res = await fetch('/api/onboarding/search', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            role,
            fullName: rawName,
          }),
          signal: controller.signal,
        });

        const data = (await res.json().catch(() => ({}))) as {
          status?: string;
          record?: MatchedMasterRecord;
          message?: string;
          error?: string;
        };

        if (controller.signal.aborted) return;

        if (!res.ok) {
          lastSearchedKeyRef.current = '';
          setMatchStatus('error');
          setMatchedRecord(null);
          setMatchMessage(
            data.error || 'Gagal memeriksa data master di server. Silakan coba kembali.'
          );
          return;
        }

        if (data.status === 'found' && data.record) {
          setMatchStatus('found');
          setMatchedRecord(data.record);
          setMatchMessage('');
          return;
        }

        if (data.status === 'already_claimed') {
          setMatchStatus('already_claimed');
          setMatchedRecord(null);
          setMatchMessage(
            data.message ||
              'Data master untuk Nama Lengkap ini sudah diklaim oleh akun pengguna lain. Silakan hubungi Admin Sekolah untuk verifikasi akun.'
          );
          return;
        }

        setMatchStatus('not_found');
        setMatchedRecord(null);
        setMatchMessage(NOT_FOUND_MESSAGE);
      } catch (err: unknown) {
        if (controller.signal.aborted) return;
        lastSearchedKeyRef.current = '';
        setMatchStatus('error');
        setMatchedRecord(null);
        setMatchMessage(
          err instanceof Error
            ? err.message
            : 'Koneksi terputus saat mencari data master di database.'
        );
      }
    },
    [firebaseUser]
  );

  const fetchSuggestions = useCallback(
    async (role: 'siswa' | 'guru', rawQuery: string) => {
      if (!firebaseUser) return;
      const normalized = normalizePersonName(rawQuery);
      if (normalized.length < 2) {
        suggestAbortRef.current?.abort();
        setSuggestions([]);
        setSuggestLoading(false);
        setSuggestFetchedKey('');
        setIsDropdownOpen(false);
        setActiveSuggestionIndex(-1);
        return;
      }

      const suggestKey = `${role}:${normalized}`;
      suggestAbortRef.current?.abort();
      const controller = new AbortController();
      suggestAbortRef.current = controller;

      setSuggestLoading(true);
      setIsDropdownOpen(true);

      try {
        const idToken = await firebaseUser.getIdToken();
        if (controller.signal.aborted) return;

        const res = await fetch('/api/onboarding/suggest', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            role,
            query: rawQuery,
          }),
          signal: controller.signal,
        });

        const data = (await res.json().catch(() => ({}))) as {
          suggestions?: AutocompleteSuggestion[];
        };
        if (controller.signal.aborted) return;

        if (!res.ok) {
          setSuggestions([]);
          setSuggestFetchedKey(suggestKey);
          setActiveSuggestionIndex(-1);
          return;
        }

        const list = Array.isArray(data.suggestions) ? data.suggestions : [];
        setSuggestions(list);
        setSuggestFetchedKey(suggestKey);
        setActiveSuggestionIndex(list.length > 0 ? 0 : -1);
        setIsDropdownOpen(true);
      } catch {
        if (controller.signal.aborted) return;
        setSuggestions([]);
        setActiveSuggestionIndex(-1);
      } finally {
        if (!controller.signal.aborted) {
          setSuggestLoading(false);
        }
      }
    },
    [firebaseUser]
  );

  useEffect(() => {
    if (firebaseUser?.displayName) {
      setFullName((prev) => prev || firebaseUser.displayName || '');
    }
    if (firebaseUser && needsOnboarding && selectedRole === 'admin') {
      void fetchGateStatus();
    }
  }, [firebaseUser, needsOnboarding, selectedRole, fetchGateStatus]);

  useEffect(() => {
    if (!firebaseUser || !needsOnboarding) return;
    if (selectedRole !== 'siswa' && selectedRole !== 'guru') {
      searchAbortRef.current?.abort();
      suggestAbortRef.current?.abort();
      lastSearchedKeyRef.current = '';
      setMatchStatus('idle');
      setMatchedRecord(null);
      setMatchMessage('');
      setSuggestions([]);
      setSuggestLoading(false);
      setSuggestFetchedKey('');
      setIsDropdownOpen(false);
      setActiveSuggestionIndex(-1);
      return;
    }

    const normalized = normalizePersonName(fullName);
    if (normalized.length < 2) {
      searchAbortRef.current?.abort();
      lastSearchedKeyRef.current = '';
      setMatchStatus('idle');
      setMatchedRecord(null);
      setMatchMessage('');
      return;
    }

    const searchKey = `${selectedRole}:${normalized}`;
    if (lastSearchedKeyRef.current === searchKey) {
      return;
    }

    const timer = window.setTimeout(() => {
      void runMasterSearch(selectedRole, fullName);
    }, 500);

    return () => {
      window.clearTimeout(timer);
    };
  }, [firebaseUser, needsOnboarding, selectedRole, fullName, runMasterSearch]);

  useEffect(() => {
    if (!firebaseUser || !needsOnboarding) return;
    if (selectedRole !== 'siswa' && selectedRole !== 'guru') return;
    if (!isNameInputFocused) return;
    if (skipNextSuggestRef.current) {
      skipNextSuggestRef.current = false;
      return;
    }

    const normalized = normalizePersonName(fullName);
    if (normalized.length < 2) {
      suggestAbortRef.current?.abort();
      setSuggestions([]);
      setSuggestLoading(false);
      setSuggestFetchedKey('');
      setIsDropdownOpen(false);
      setActiveSuggestionIndex(-1);
      return;
    }

    const timer = window.setTimeout(() => {
      void fetchSuggestions(selectedRole, fullName);
    }, 180);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    firebaseUser,
    needsOnboarding,
    selectedRole,
    fullName,
    isNameInputFocused,
    fetchSuggestions,
  ]);

  useEffect(() => {
    const handleOutsidePointer = (event: MouseEvent | TouchEvent) => {
      const container = autocompleteContainerRef.current;
      if (!container) return;
      if (!container.contains(event.target as Node)) {
        setIsDropdownOpen(false);
        setActiveSuggestionIndex(-1);
        setIsNameInputFocused(false);
      }
    };
    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
    };
  }, []);

  useEffect(() => {
    if (activeSuggestionIndex >= 0) {
      activeOptionRefs.current[activeSuggestionIndex]?.scrollIntoView({
        block: 'nearest',
      });
    }
  }, [activeSuggestionIndex]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
      suggestAbortRef.current?.abort();
    };
  }, []);

  const handleGoogleLogin = async () => {
    setErrorMsg('');
    setUnauthorizedHost('');
    setCopiedHost(false);
    onClearExternalError?.();

    if (!loginRole) {
      setErrorMsg(
        'Silakan pilih satu peran terlebih dahulu (Siswa, Guru Pembimbing, Pembimbing Industri, atau Admin Sekolah) sebelum masuk dengan Akun Google.'
      );
      loginCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }

    onBeforeGoogleLogin?.(loginRole);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: unknown) {
      onCancelGoogleLogin?.();
      const code =
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        typeof (err as { code?: unknown }).code === 'string'
          ? (err as { code: string }).code
          : '';
      const rawMessage =
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';

      if (
        code === 'auth/unauthorized-domain' ||
        rawMessage.includes('auth/unauthorized-domain')
      ) {
        const currentHost =
          typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedHost(currentHost);
        setErrorMsg(
          currentHost
            ? `Domain "${currentHost}" belum diizinkan pada Firebase Authentication.`
            : 'Domain aplikasi ini belum diizinkan pada Firebase Authentication.'
        );
      } else if (
        code === 'auth/popup-blocked' ||
        rawMessage.includes('auth/popup-blocked')
      ) {
        setErrorMsg(
          'Pop-up login Google diblokir oleh browser. Izinkan pop-up untuk situs ini lalu coba lagi.'
        );
      } else if (
        code === 'auth/popup-closed-by-user' ||
        code === 'auth/cancelled-popup-request'
      ) {
        setErrorMsg(
          'Jendela login Google ditutup sebelum proses selesai. Silakan coba masuk kembali.'
        );
      } else if (code === 'auth/network-request-failed') {
        setErrorMsg(
          'Koneksi jaringan ke layanan otentikasi Google terputus. Periksa internet Anda lalu coba lagi.'
        );
      } else {
        setErrorMsg(rawMessage);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleCopyUnauthorizedHost = async () => {
    if (!unauthorizedHost || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(unauthorizedHost);
      setCopiedHost(true);
      setTimeout(() => setCopiedHost(false), 2000);
    } catch {
      // Ignore clipboard permission errors cleanly
    }
  };

  const handleSelectSuggestion = (item: AutocompleteSuggestion) => {
    skipNextSuggestRef.current = true;
    suggestAbortRef.current?.abort();
    setFullName(item.fullName);
    setErrorMsg('');
    setSuggestions([]);
    setSuggestLoading(false);
    setIsDropdownOpen(false);
    setActiveSuggestionIndex(-1);
    if (selectedRole === 'siswa' || selectedRole === 'guru') {
      void runMasterSearch(selectedRole, item.fullName, true);
    }
  };

  const handleFullNameChange = (value: string) => {
    skipNextSuggestRef.current = false;
    setFullName(value);
    setErrorMsg('');
    if (selectedRole === 'siswa' || selectedRole === 'guru') {
      setIsNameInputFocused(true);
      lastSearchedKeyRef.current = '';
      const normalized = normalizePersonName(value);
      if (normalized.length < 2) {
        searchAbortRef.current?.abort();
        suggestAbortRef.current?.abort();
        setMatchStatus('idle');
        setMatchedRecord(null);
        setMatchMessage('');
        setSuggestions([]);
        setSuggestLoading(false);
        setSuggestFetchedKey('');
        setIsDropdownOpen(false);
        setActiveSuggestionIndex(-1);
      } else {
        setIsDropdownOpen(true);
        if (
          matchedRecord &&
          normalized !== normalizePersonName(matchedRecord.fullName)
        ) {
          setMatchedRecord(null);
          setMatchStatus('idle');
          setMatchMessage('');
        }
      }
    }
  };

  const handleFullNameFocus = () => {
    setIsNameInputFocused(true);
    if (
      firebaseUser &&
      needsOnboarding &&
      (selectedRole === 'siswa' || selectedRole === 'guru') &&
      normalizePersonName(fullName).length >= 2 &&
      matchStatus !== 'found'
    ) {
      skipNextSuggestRef.current = false;
      void fetchSuggestions(selectedRole, fullName);
    }
  };

  const handleFullNameKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (selectedRole !== 'siswa' && selectedRole !== 'guru') return;

    if (e.key === 'ArrowDown') {
      if (suggestions.length > 0) {
        e.preventDefault();
        if (!isDropdownOpen) {
          setIsDropdownOpen(true);
          setActiveSuggestionIndex(0);
        } else {
          setActiveSuggestionIndex((prev) =>
            prev < suggestions.length - 1 ? prev + 1 : 0
          );
        }
      } else if (normalizePersonName(fullName).length >= 2 && !isDropdownOpen) {
        void fetchSuggestions(selectedRole, fullName);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      if (isDropdownOpen && suggestions.length > 0) {
        e.preventDefault();
        setActiveSuggestionIndex((prev) =>
          prev > 0 ? prev - 1 : suggestions.length - 1
        );
      }
      return;
    }

    if (e.key === 'Enter') {
      if (
        isDropdownOpen &&
        activeSuggestionIndex >= 0 &&
        suggestions[activeSuggestionIndex]
      ) {
        e.preventDefault();
        handleSelectSuggestion(suggestions[activeSuggestionIndex]);
        return;
      }
      if (matchStatus !== 'found') {
        e.preventDefault();
        setIsDropdownOpen(false);
        setActiveSuggestionIndex(-1);
        if (normalizePersonName(fullName).length >= 2) {
          void runMasterSearch(selectedRole, fullName, true);
        }
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isDropdownOpen) {
        e.preventDefault();
        setIsDropdownOpen(false);
        setActiveSuggestionIndex(-1);
      }
    }
  };

  const handleFullNameBlur = () => {
    setIsNameInputFocused(false);
    setIsDropdownOpen(false);
    setActiveSuggestionIndex(-1);
    if (
      firebaseUser &&
      needsOnboarding &&
      (selectedRole === 'siswa' || selectedRole === 'guru') &&
      normalizePersonName(fullName).length >= 2
    ) {
      void runMasterSearch(selectedRole, fullName);
    }
  };

  const handleCompleteOnboarding = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !firebaseUser.email) return;
    setErrorMsg('');

    if (selectedRole === 'siswa' || selectedRole === 'guru') {
      if (matchStatus !== 'found' || !matchedRecord) {
        setErrorMsg(
          'Pastikan Nama Lengkap Anda telah ditemukan pada data master sebelum menyimpan profil.'
        );
        return;
      }

      setSubmitting(true);
      try {
        const idToken = await firebaseUser.getIdToken();
        const claimRes = await fetch('/api/onboarding/claim', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            role: selectedRole,
            masterId: matchedRecord.masterId,
          }),
        });

        const claimData = (await claimRes.json().catch(() => ({}))) as {
          ok?: boolean;
          userAuth?: UserAuth;
          error?: string;
        };

        if (!claimRes.ok) {
          if (claimRes.status === 409) {
            void runMasterSearch(selectedRole, fullName, true);
          }
          throw new Error(
            claimData.error ||
              'Gagal memverifikasi dan menautkan akun ke data master database.'
          );
        }

        const created =
          (await fetchUserAuth(firebaseUser.uid).catch(() => null)) ||
          claimData.userAuth;
        if (!created) {
          throw new Error(
            'Profil berhasil ditautkan, namun data sesi gagal dimuat. Silakan muat ulang halaman.'
          );
        }
        onRegistered(created);
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan profil.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      let issuedGateToken: string | undefined;

      if (selectedRole === 'admin') {
        let currentStatus = gateStatus;
        if (!currentStatus) {
          const statusRes = await fetch('/api/admin-gate/status', {
            method: 'GET',
            cache: 'no-store',
          });
          if (!statusRes.ok) {
            throw new Error('Gagal terhubung ke layanan verifikasi Admin Sekolah.');
          }
          currentStatus = (await statusRes.json()) as GateStatus;
          setGateStatus(currentStatus);
        }

        const endpoint = currentStatus.ready
          ? '/api/admin-gate/verify'
          : '/api/admin-gate/claim';

        const gateRes = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            uid: firebaseUser.uid,
            username: adminUsername.trim(),
            password: adminPassword,
            captchaToken,
            captchaAnswer: captchaAnswer.trim(),
          }),
        });

        const gateData = (await gateRes.json().catch(() => ({}))) as {
          token?: string;
          error?: string;
        };

        if (!gateRes.ok || !gateData.token) {
          if (gateRes.status === 409 || gateRes.status === 412) {
            await fetchGateStatus();
          }
          setCaptchaRefresh((n) => n + 1);
          throw new Error(
            gateData.error || 'Verifikasi Username, Password, atau Kaptcha gagal.'
          );
        }

        issuedGateToken = gateData.token;
      }

      const created = await registerUserWithProfile({
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        displayName: fullName.trim() || firebaseUser.displayName || 'Pengguna PKL',
        role: selectedRole,
        dudiData:
          selectedRole === 'dudi'
            ? {
                namaPerusahaan: namaPerusahaan || 'Mitra Industri Vokasi',
                bidangUsaha,
                jabatan: jabatanDudi,
                kota,
              }
            : undefined,
        adminData:
          selectedRole === 'admin'
            ? {
                nip: nipAdmin.trim() || 'ADM-002',
                unitKerja: unitKerja.trim() || 'SMK Vokasi — Pokja PKL',
                jabatan: jabatanAdmin.trim() || 'Admin Sekolah',
              }
            : undefined,
      });

      setAdminPassword('');
      setCaptchaAnswer('');
      onRegistered(created, issuedGateToken);
    } catch (err: unknown) {
      if (selectedRole === 'admin') {
        void fetchGateStatus();
        setCaptchaRefresh((n) => n + 1);
      }
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan profil.');
    } finally {
      setSubmitting(false);
    }
  };

  if (firebaseUser && needsOnboarding) {
    const isAdminClaimMode = gateStatus ? !gateStatus.ready : false;
    const isMasterRole = selectedRole === 'siswa' || selectedRole === 'guru';
    const isMasterSubmitLocked =
      isMasterRole && (matchStatus !== 'found' || !matchedRecord);

    return (
      <div className="min-h-[100dvh] pv-canvas safe-top safe-bottom safe-x flex flex-col justify-center py-8 sm:py-10 px-4 sm:px-6 overflow-y-auto">
        <div className="max-w-2xl w-full mx-auto pv-surface border rounded-2xl p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-5 sm:pb-6 border-b pv-divider">
            <BrandLogo />
            <div className="flex items-center gap-2">
              <ThemeSwitcher />
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="min-h-[40px] px-3 rounded-xl pv-btn-ghost text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                Ganti Akun
              </button>
            </div>
          </div>

          <div className="mt-6 space-y-3">
            <h1 className="font-display text-xl font-bold pv-heading">
              {wasRoleReset
                ? 'Pilih Ulang Peran PKL Anda'
                : 'Lengkapi Profil Peran PKL Anda'}
            </h1>
            <p className="text-sm pv-text-secondary break-words">
              Akun <span className="font-medium pv-text break-all">{firebaseUser.email}</span>{' '}
              {wasRoleReset
                ? 'telah direset perannya oleh Admin Sekolah. Silakan pilih peran yang benar di bawah ini untuk mengaktifkan kembali akses PantauVokasi.'
                : 'telah terverifikasi. Pilih peran Anda untuk langsung mengaktifkan akses PantauVokasi.'}
            </p>
            {wasRoleReset && (
              <div className="p-3.5 rounded-xl border pv-warn-box text-xs leading-relaxed">
                <strong>Status Peran Direset:</strong>{' '}
                Peran akun Anda sebelumnya telah dihapus oleh Admin Sekolah agar Anda dapat memilih
                peran yang benar. Data riwayat PKL sebelumnya tetap aman terjaga.
              </div>
            )}
            <div className="p-3.5 rounded-xl border pv-info-box text-xs leading-relaxed">
              <strong className="pv-heading">Ketentuan Pendaftaran Permanen:</strong>{' '}
              Satu alamat email Google hanya dapat didaftarkan untuk <strong>satu peran saja</strong> (Siswa, Guru Pembimbing, Pembimbing Industri, atau Admin Sekolah). Setelah disimpan, email ini terikat permanen dan tidak dapat digunakan untuk mendaftar atau mengakses peran lainnya.
            </div>
          </div>

          <form onSubmit={handleCompleteOnboarding} className="mt-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  id: 'siswa' as const,
                  label: 'Siswa PKL',
                  desc: 'Verifikasi otomatis data master siswa & presensi',
                  icon: GraduationCap,
                },
                {
                  id: 'guru' as const,
                  label: 'Guru Pembimbing',
                  desc: 'Verifikasi otomatis data master guru & supervisi',
                  icon: UserCheck,
                },
                {
                  id: 'dudi' as const,
                  label: 'Pembimbing DUDI',
                  desc: 'Verifikasi cepat & penilaian industri',
                  icon: Building2,
                },
                {
                  id: 'admin' as const,
                  label: 'Admin Sekolah',
                  desc: 'Kelola penempatan, profil 4 peran & audit',
                  icon: ShieldCheck,
                },
              ].map((item) => {
                const Icon = item.icon;
                const active = selectedRole === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedRole(item.id);
                      setErrorMsg('');
                      lastSearchedKeyRef.current = '';
                      searchAbortRef.current?.abort();
                      suggestAbortRef.current?.abort();
                      skipNextSuggestRef.current = false;
                      setMatchStatus('idle');
                      setMatchedRecord(null);
                      setMatchMessage('');
                      setSuggestions([]);
                      setSuggestLoading(false);
                      setSuggestFetchedKey('');
                      setIsDropdownOpen(false);
                      setActiveSuggestionIndex(-1);
                    }}
                    className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--pv-accent-text)] pv-accent-soft'
                        : 'pv-surface hover:opacity-95'
                    }`}
                  >
                    <Icon
                      className={`w-5 h-5 ${active ? 'pv-accent-text' : 'pv-text-muted'}`}
                    />
                    <div className="mt-2.5 font-display text-sm font-semibold pv-heading">
                      {item.label}
                    </div>
                    <div className="mt-0.5 text-xs pv-text-muted">{item.desc}</div>
                  </button>
                );
              })}
            </div>

            <div ref={autocompleteContainerRef}>
              <label
                htmlFor="onboarding-full-name"
                className="block text-xs font-medium pv-text-secondary mb-1.5"
              >
                Nama Lengkap
              </label>
              <div className="relative">
                {isMasterRole && (
                  <Search className="w-4 h-4 pv-text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                )}
                <input
                  id="onboarding-full-name"
                  type="text"
                  required
                  minLength={2}
                  autoComplete="off"
                  role={isMasterRole ? 'combobox' : undefined}
                  aria-autocomplete={isMasterRole ? 'list' : undefined}
                  aria-expanded={isMasterRole ? isDropdownOpen : undefined}
                  aria-controls={
                    isMasterRole ? 'onboarding-name-suggestions' : undefined
                  }
                  aria-activedescendant={
                    isMasterRole && isDropdownOpen && activeSuggestionIndex >= 0
                      ? `onboarding-suggestion-${activeSuggestionIndex}`
                      : undefined
                  }
                  value={fullName}
                  onChange={(e) => handleFullNameChange(e.target.value)}
                  onFocus={handleFullNameFocus}
                  onKeyDown={handleFullNameKeyDown}
                  onBlur={handleFullNameBlur}
                  placeholder={
                    isMasterRole
                      ? 'Ketik minimal 2 huruf Nama Lengkap Anda...'
                      : 'Nama lengkap sesuai identitas resmi'
                  }
                  className={`w-full min-h-[44px] py-2.5 text-sm rounded-xl border pv-input ${
                    isMasterRole ? 'pl-10 pr-10' : 'px-3.5'
                  }`}
                />
                {isMasterRole && (matchStatus === 'loading' || suggestLoading) && (
                  <Loader2 className="w-4 h-4 pv-accent-text animate-spin absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                )}

                {isMasterRole &&
                  isDropdownOpen &&
                  normalizePersonName(fullName).length >= 2 && (
                    <div
                      id="onboarding-name-suggestions"
                      role="listbox"
                      aria-label={
                        selectedRole === 'siswa'
                          ? 'Saran Nama Siswa PKL'
                          : 'Saran Nama Guru Pembimbing'
                      }
                      className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl border pv-surface-elevated overflow-hidden"
                    >
                      <div className="px-3.5 py-2 border-b pv-divider flex items-center justify-between gap-2 text-[11px] pv-text-muted">
                        <span className="font-semibold pv-text-secondary">
                          {selectedRole === 'siswa'
                            ? 'Daftar Nama Siswa PKL'
                            : 'Daftar Nama Guru Pembimbing'}
                        </span>
                        <span className="hidden sm:inline">
                          Gunakan ↑ ↓ lalu Enter untuk memilih
                        </span>
                      </div>

                      {suggestLoading && suggestions.length === 0 ? (
                        <div className="px-3.5 py-3 flex items-center gap-2.5 text-xs pv-text-secondary">
                          <Loader2 className="w-3.5 h-3.5 pv-accent-text animate-spin shrink-0" />
                          <span>Memuat saran nama...</span>
                        </div>
                      ) : suggestions.length > 0 ? (
                        <div className="max-h-60 overflow-y-auto py-1">
                          {suggestions.map((item, idx) => {
                            const isActive = idx === activeSuggestionIndex;
                            const RoleIcon =
                              item.role === 'siswa' ? GraduationCap : UserCheck;
                            return (
                              <button
                                key={`${item.role}-${item.id}-${idx}`}
                                id={`onboarding-suggestion-${idx}`}
                                ref={(el) => {
                                  activeOptionRefs.current[idx] = el;
                                }}
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                onMouseEnter={() => setActiveSuggestionIndex(idx)}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  handleSelectSuggestion(item);
                                }}
                                className={`w-full min-h-[44px] px-3.5 py-2.5 text-left flex items-center gap-3 transition-colors cursor-pointer ${
                                  isActive
                                    ? 'bg-[var(--pv-accent-soft)]'
                                    : 'hover:bg-[var(--pv-surface-subtle)]'
                                }`}
                              >
                                <RoleIcon
                                  className={`w-4 h-4 shrink-0 ${
                                    isActive ? 'pv-accent-text' : 'pv-text-muted'
                                  }`}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="text-sm font-medium pv-heading truncate">
                                    {renderHighlightedMatch(item.fullName, fullName)}
                                  </div>
                                  {item.subtitle && (
                                    <div className="text-[11px] pv-text-muted truncate">
                                      {item.subtitle}
                                    </div>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      ) : suggestFetchedKey ===
                        `${selectedRole}:${normalizePersonName(fullName)}` ? (
                        <div className="px-3.5 py-3 text-xs pv-text-muted">
                          Tidak ada nama yang cocok di daftar{' '}
                          {selectedRole === 'siswa'
                            ? 'Siswa PKL'
                            : 'Guru Pembimbing'}
                          .
                        </div>
                      ) : null}
                    </div>
                  )}
              </div>
              {isMasterRole && (
                <p className="mt-1.5 text-[11px] pv-text-muted">
                  Ketik minimal 2 huruf untuk menampilkan saran nama{' '}
                  {selectedRole === 'siswa' ? 'Siswa PKL' : 'Guru Pembimbing'} (tidak peka huruf besar/kecil), lalu klik atau tekan Enter untuk mengisi otomatis.
                </p>
              )}
            </div>

            {isMasterRole && matchStatus === 'loading' && (
              <div
                role="status"
                aria-live="polite"
                className="p-4 rounded-xl border pv-surface-subtle flex items-center gap-3 text-xs pv-text-secondary"
              >
                <Loader2 className="w-4 h-4 pv-accent-text animate-spin shrink-0" />
                <span>
                  Mencari data master {selectedRole === 'siswa' ? 'Siswa PKL' : 'Guru Pembimbing'} di database PantauVokasi...
                </span>
              </div>
            )}

            {isMasterRole && matchStatus === 'found' && matchedRecord && (
              <section
                aria-label="Pratinjau Data Master Terverifikasi"
                className="rounded-xl border border-[var(--pv-accent-text)] pv-surface-subtle p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b pv-divider">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 pv-accent-text shrink-0" />
                    <span className="font-display text-xs sm:text-sm font-bold pv-heading">
                      Data Master Ditemukan
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg pv-accent-soft">
                    Pratinjau Read-Only
                  </span>
                </div>

                {matchedRecord.role === 'siswa' ? (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="sm:col-span-2">
                      <dt className="pv-text-muted">Nama Lengkap (Format Baku)</dt>
                      <dd className="mt-0.5 font-semibold text-sm pv-heading">
                        {matchedRecord.fullName}
                      </dd>
                    </div>
                    <div>
                      <dt className="pv-text-muted">NISN</dt>
                      <dd className="mt-0.5 font-mono font-semibold pv-text">
                        {matchedRecord.identifierNumber}
                      </dd>
                    </div>
                    <div>
                      <dt className="pv-text-muted">Kelas</dt>
                      <dd className="mt-0.5 font-semibold pv-text">
                        {matchedRecord.kelas}
                      </dd>
                    </div>
                    <div>
                      <dt className="pv-text-muted">Konsentrasi Keahlian / Jurusan</dt>
                      <dd className="mt-0.5 font-semibold pv-text">
                        {matchedRecord.jurusan}
                      </dd>
                    </div>
                    <div>
                      <dt className="pv-text-muted">Tahun Angkatan</dt>
                      <dd className="mt-0.5 font-mono font-semibold pv-text">
                        {matchedRecord.angkatan}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="sm:col-span-2">
                      <dt className="pv-text-muted">Nama Lengkap (Format Baku)</dt>
                      <dd className="mt-0.5 font-semibold text-sm pv-heading">
                        {matchedRecord.fullName}
                      </dd>
                    </div>
                    <div>
                      <dt className="pv-text-muted">NIP / NUPTK</dt>
                      <dd className="mt-0.5 font-mono font-semibold pv-text">
                        {matchedRecord.identifierNumber}
                      </dd>
                    </div>
                    <div>
                      <dt className="pv-text-muted">Bidang Keahlian</dt>
                      <dd className="mt-0.5 font-semibold pv-text">
                        {matchedRecord.bidangKeahlian}
                      </dd>
                    </div>
                    <div className="sm:col-span-2">
                      <dt className="pv-text-muted">Jabatan Pembimbingan</dt>
                      <dd className="mt-0.5 font-semibold pv-text">
                        {matchedRecord.jabatan}
                      </dd>
                    </div>
                  </dl>
                )}

                <p className="pt-2 border-t pv-divider text-[11px] pv-text-muted">
                  Data di atas dikunci otomatis dari database master sekolah (tidak dapat diubah manual) untuk menjamin keakuratan dan mencegah duplikasi akun.
                </p>
              </section>
            )}

            {isMasterRole && matchStatus === 'not_found' && (
              <div
                role="alert"
                className="p-4 rounded-xl border pv-warn-box flex items-start gap-3 text-xs leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{matchMessage || NOT_FOUND_MESSAGE}</span>
              </div>
            )}

            {isMasterRole &&
              (matchStatus === 'already_claimed' || matchStatus === 'error') && (
                <div
                  role="alert"
                  className="p-4 rounded-xl border pv-danger-box flex items-start gap-3 text-xs leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{matchMessage}</span>
                </div>
              )}

            {selectedRole === 'dudi' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium pv-text-secondary mb-1.5">
                    Nama Perusahaan / Instansi DUDI
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={namaPerusahaan}
                    onChange={(e) => setNamaPerusahaan(e.target.value)}
                    placeholder="PT Mitra Industri Nusantara"
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border pv-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium pv-text-secondary mb-1.5">
                    Bidang Usaha
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={bidangUsaha}
                    onChange={(e) => setBidangUsaha(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border pv-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium pv-text-secondary mb-1.5">
                    Jabatan Pembimbing Industri
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={jabatanDudi}
                    onChange={(e) => setJabatanDudi(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border pv-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium pv-text-secondary mb-1.5">
                    Kota Lokasi
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={kota}
                    onChange={(e) => setKota(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border pv-input"
                  />
                </div>
              </div>
            )}

            {selectedRole === 'admin' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium pv-text-secondary mb-1.5">
                      NIP / Kode Admin
                    </label>
                    <input
                      type="text"
                      required
                      minLength={4}
                      value={nipAdmin}
                      onChange={(e) => setNipAdmin(e.target.value)}
                      placeholder="198504122010011008"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono rounded-xl border pv-input"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium pv-text-secondary mb-1.5">
                      Unit Kerja / Nama Sekolah
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={unitKerja}
                      onChange={(e) => setUnitKerja(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border pv-input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium pv-text-secondary mb-1.5">
                      Jabatan Administrasi
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      value={jabatanAdmin}
                      onChange={(e) => setJabatanAdmin(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border pv-input"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl border pv-surface-subtle space-y-4">
                  <div className="text-xs leading-relaxed pv-text-secondary">
                    <span className="font-semibold pv-heading">Verifikasi Keamanan Admin Sekolah:</span>{' '}
                    {isAdminClaimMode
                      ? 'Tetapkan Username dan Password gerbang Admin Sekolah serta selesaikan Kaptcha untuk langsung masuk ke dasbor.'
                      : 'Masukkan Username, Password, dan kode Kaptcha Admin Sekolah untuk langsung masuk ke dasbor.'}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="onboarding-admin-username"
                        className="block text-xs font-medium pv-text-secondary mb-1.5"
                      >
                        Username
                      </label>
                      <input
                        id="onboarding-admin-username"
                        type="text"
                        required
                        autoComplete="username"
                        value={adminUsername}
                        onChange={(e) => setAdminUsername(e.target.value)}
                        placeholder="Masukkan username admin"
                        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border pv-input"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="onboarding-admin-password"
                        className="block text-xs font-medium pv-text-secondary mb-1.5"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="onboarding-admin-password"
                          type={showAdminPassword ? 'text' : 'password'}
                          required
                          autoComplete={isAdminClaimMode ? 'new-password' : 'current-password'}
                          value={adminPassword}
                          onChange={(e) => setAdminPassword(e.target.value)}
                          placeholder="Masukkan password admin"
                          className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm rounded-xl border pv-input"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPassword((prev) => !prev)}
                          aria-label={
                            showAdminPassword ? 'Sembunyikan password' : 'Tampilkan password'
                          }
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] rounded-lg pv-text-muted hover:bg-[var(--pv-surface-subtle)] flex items-center justify-center cursor-pointer"
                        >
                          {showAdminPassword ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>

                  <AdminCaptchaField
                    idPrefix="onboarding-admin"
                    answer={captchaAnswer}
                    onAnswerChange={setCaptchaAnswer}
                    onTokenChange={setCaptchaToken}
                    refreshTrigger={captchaRefresh}
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl border pv-danger-box text-xs">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={
                submitting ||
                (selectedRole === 'admin' && !captchaToken) ||
                isMasterSubmitLocked
              }
              className="w-full min-h-[46px] py-3 px-4 rounded-xl pv-btn-primary text-sm font-semibold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting
                ? 'Memverifikasi & Menyimpan...'
                : 'Simpan Profil & Masuk ke PantauVokasi'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] pv-canvas flex flex-col safe-bottom">
      <header className="sticky top-0 z-20 w-full border-b pv-header safe-top safe-x">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-6">
          <BrandLogo />
          <div className="hidden lg:flex items-center gap-6 text-sm font-medium pv-text-secondary">
            <span className="whitespace-nowrap">Siswa Mobile-First</span>
            <span className="whitespace-nowrap">Portal DUDI Ringkas</span>
            <span className="whitespace-nowrap">Supervisi Guru</span>
            <span className="whitespace-nowrap">Administrasi Sekolah</span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <ThemeSwitcher />
            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={signingIn}
              className="min-h-[40px] px-4 py-2 rounded-xl pv-btn-primary text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              {signingIn ? 'Memproses...' : 'Masuk Akun'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 lg:py-16 safe-x grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
        <div className="lg:col-span-7 space-y-5 sm:space-y-6 min-w-0">
          <div className="text-xs font-semibold tracking-wide pv-accent-text">
            Sistem Informasi Monitoring PKL &amp; Prakerin Terpadu
          </div>
          <h1
            className="font-display text-2xl sm:text-4xl lg:text-5xl font-extrabold pv-heading leading-[1.14] tracking-tight"
            style={{ textWrap: 'balance' }}
          >
            Sinergi Sekolah dan Industri dalam Satu Kendali Akurat
          </h1>
          <p className="text-sm sm:text-base pv-text-secondary max-w-2xl leading-relaxed">
            PantauVokasi menghubungkan Siswa, Guru Pembimbing, Pembimbing Industri/DUDI, dan Admin Sekolah melalui satu struktur otentikasi terpusat dengan profil terpisah dan pengikatan Penempatan PKL yang aman.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3 sm:gap-4 pt-1">
            {[
              {
                title: 'Siswa (Mobile-First)',
                desc: 'Absensi pagi/sore ringan, jurnal cepat, dan peringatan revisi otomatis.',
              },
              {
                title: 'Pembimbing DUDI (Ringkas)',
                desc: 'Persetujuan jurnal dan verifikasi kehadiran dalam satu ketukan.',
              },
              {
                title: 'Guru Pembimbing (Interaktif)',
                desc: 'Catatan kunjungan lapangan, penilaian PKL, dan chat internal langsung.',
              },
              {
                title: 'Admin Sekolah (Keamanan Berlapis)',
                desc: 'Pengelolaan penempatan PKL, profil multi role, log audit akses, dan penerbitan sertifikat PKL.',
              },
            ].map((feature) => (
              <div
                key={feature.title}
                className="p-4 rounded-2xl pv-surface border"
              >
                <div className="flex items-center gap-2 text-sm font-display font-semibold pv-heading">
                  <CheckCircle2 className="w-4 h-4 pv-accent-text shrink-0" />
                  <span>{feature.title}</span>
                </div>
                <p className="mt-1.5 text-xs pv-text-secondary leading-relaxed">
                  {feature.desc}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5" ref={loginCardRef}>
          <div className="pv-surface border rounded-2xl p-6 sm:p-8">
            <div className="flex items-center gap-3.5 pb-5 border-b pv-divider">
              <div className="w-12 h-12 rounded-xl pv-surface-subtle border flex items-center justify-center shrink-0 overflow-hidden p-1">
                {!loginLogoError ? (
                  <img
                    src={resolvedSchoolLogo}
                    alt={`Logo ${resolvedSchoolName}`}
                    referrerPolicy="no-referrer"
                    onError={() => setLoginLogoError(true)}
                    className="w-full h-full object-contain object-center"
                  />
                ) : (
                  <LockKeyhole className="w-5 h-5 pv-accent-text" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold pv-accent-text truncate">
                  {resolvedSchoolName}
                </div>
                <h2 className="font-display text-lg font-bold pv-heading">
                  Akses Portal PantauVokasi
                </h2>
                <p className="text-xs pv-text-muted">
                  Otentikasi terverifikasi &amp; kontrol akses berbasis peran
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div className="p-3.5 rounded-xl pv-info-box border space-y-1.5 text-xs leading-relaxed">
                <div className="flex items-center gap-2 font-semibold pv-heading">
                  <AlertCircle className="w-4 h-4 pv-accent-text shrink-0" />
                  <span>Ketentuan Akun Google (1 Email = 1 Peran)</span>
                </div>
                <p className="pv-text-secondary">
                  Demi keamanan data PKL, <strong>satu alamat email Google hanya dapat didaftarkan dan digunakan secara permanen untuk satu peran saja</strong> (Siswa, Guru Pembimbing, Pembimbing Industri, atau Admin Sekolah), dan tidak dapat dipakai untuk mengakses peran lainnya.
                </p>
              </div>

              <div>
                <div className="text-xs font-semibold pv-heading mb-2">
                  Pilih Peran Akses Anda
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'siswa' as const, label: 'Siswa PKL', icon: GraduationCap },
                    { id: 'guru' as const, label: 'Guru Pembimbing', icon: UserCheck },
                    { id: 'dudi' as const, label: 'Pembimbing Industri', icon: Building2 },
                    { id: 'admin' as const, label: 'Admin Sekolah', icon: ShieldCheck },
                  ].map((item) => {
                    const Icon = item.icon;
                    const active = loginRole === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setLoginRole(item.id);
                          setErrorMsg('');
                          setUnauthorizedHost('');
                          onClearExternalError?.();
                        }}
                        className={`text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer flex items-center gap-2 ${
                          active
                            ? 'border-[var(--pv-accent-text)] pv-accent-soft'
                            : 'pv-surface-subtle hover:opacity-95'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'pv-accent-text' : 'pv-text-muted'
                          }`}
                        />
                        <span className="text-xs font-semibold pv-heading leading-tight">
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {(errorMsg || externalErrorMsg) && (
                <div className="p-3.5 rounded-xl border pv-danger-box text-xs space-y-2 leading-relaxed">
                  <div>{errorMsg || externalErrorMsg}</div>
                  {unauthorizedHost && (
                    <div className="pt-2 border-t border-current/20 space-y-2">
                      <p className="text-[11px] opacity-90">
                        Buka{' '}
                        <strong>
                          Firebase Console (Project: {FIREBASE_PROJECT_ID}) → Authentication → Settings → Authorized domains
                        </strong>
                        , lalu klik <strong>Add domain</strong> dan masukkan persis domain berikut (tanpa <code className="font-mono">https://</code> atau tanda kutip):
                      </p>
                      <div className="flex items-center justify-between gap-2 bg-black/10 rounded-lg px-2.5 py-1.5">
                        <code className="font-mono text-[11px] break-all select-all">
                          {unauthorizedHost}
                        </code>
                        <button
                          type="button"
                          onClick={() => void handleCopyUnauthorizedHost()}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/15 hover:bg-white/25 text-[11px] font-semibold cursor-pointer"
                        >
                          {copiedHost ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Tersalin</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span>Salin</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={signingIn}
                className="w-full min-h-[48px] px-5 py-3 rounded-xl pv-btn-primary text-sm font-semibold flex items-center justify-center gap-2.5 disabled:opacity-60 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>
                  {signingIn ? 'Menghubungkan Akun Google...' : 'Masuk dengan Akun Google'}
                </span>
              </button>

              <p className="text-[11px] text-center pv-text-muted leading-relaxed">
                Pada login pertama kali, email Google Anda akan terikat secara permanen pada peran yang dipilih.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
