import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { logSecurityAudit } from '../lib/pklService';
import type { UserAuth } from '../types/pkl';
import { AdminCaptchaField } from './AdminCaptchaField';
import { BrandLogo } from './BrandLogo';
import { ThemeSwitcher } from './ThemeSwitcher';

interface GateStatus {
  envConfigured: boolean;
  claimed: boolean;
  ready: boolean;
}

interface AdminSecurityGateProps {
  userAuth: UserAuth;
  onUnlocked: (token: string) => void;
  onSignOut: () => void;
}

export function AdminSecurityGate({
  userAuth,
  onUnlocked,
  onSignOut,
}: AdminSecurityGateProps) {
  const [status, setStatus] = useState<GateStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [captchaRefresh, setCaptchaRefresh] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const fetchStatus = useCallback(async () => {
    setLoadingStatus(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/admin-gate/status', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        throw new Error('Gagal memeriksa status gerbang keamanan Admin.');
      }
      const data = (await res.json()) as GateStatus;
      setStatus(data);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Tidak dapat terhubung ke layanan verifikasi server.'
      );
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!status) return;
    setErrorMsg('');
    setSubmitting(true);

    const isClaimMode = !status.ready;
    const endpoint = isClaimMode
      ? '/api/admin-gate/claim'
      : '/api/admin-gate/verify';

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          uid: userAuth.uid,
          username: username.trim(),
          password,
          captchaToken,
          captchaAnswer: captchaAnswer.trim(),
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        error?: string;
      };

      if (!res.ok || !data.token) {
        if (res.status === 409 || res.status === 412) {
          await fetchStatus();
        }
        setCaptchaRefresh((n) => n + 1);
        throw new Error(data.error || 'Verifikasi Admin Sekolah gagal.');
      }

      setPassword('');
      setCaptchaAnswer('');
      void logSecurityAudit({
        actorUid: userAuth.uid,
        actorName: userAuth.displayName,
        actorRole: 'admin',
        action: isClaimMode ? 'ADMIN_GATE_CLAIMED' : 'ADMIN_GATE_UNLOCKED',
        targetCollection: 'users',
        targetId: userAuth.uid,
        summary: isClaimMode
          ? `Kredensial gerbang Admin Sekolah ditetapkan dan dasbor dibuka (${userAuth.email}).`
          : `Verifikasi kredensial dan kaptcha Admin Sekolah berhasil (${userAuth.email}).`,
      }).catch(() => {});

      onUnlocked(data.token);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Verifikasi Admin Sekolah gagal.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const isClaimMode = status ? !status.ready : false;

  return (
    <div className="min-h-[100dvh] pv-canvas safe-top safe-bottom safe-x flex flex-col justify-center py-8 sm:py-10 px-4 sm:px-6 overflow-y-auto">
      <div className="max-w-lg w-full mx-auto pv-surface border rounded-2xl p-5 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b pv-divider">
          <BrandLogo />
          <div className="flex items-center gap-2">
            <ThemeSwitcher />
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[40px] px-3 rounded-xl pv-btn-ghost text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>

        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl pv-btn-primary flex items-center justify-center shrink-0">
            <Lock className="w-5 h-5 text-[var(--pv-accent-icon-on-primary)]" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold pv-heading">
              {isClaimMode
                ? 'Aktivasi Keamanan Admin Sekolah'
                : 'Verifikasi Keamanan Admin Sekolah'}
            </h1>
            <p className="mt-1 text-xs sm:text-sm pv-text-secondary break-words leading-relaxed">
              Akun <span className="font-semibold pv-text break-all">{userAuth.email}</span> masuk sebagai <span className="font-semibold pv-accent-text">Admin Sekolah</span>.
            </p>
          </div>
        </div>

        {loadingStatus ? (
          <div className="p-5 rounded-xl pv-surface-subtle border text-center text-xs pv-text-muted">
            Memeriksa status keamanan server...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className={`p-3.5 rounded-xl border text-xs leading-relaxed ${isClaimMode ? 'pv-info-box' : 'pv-accent-soft'}`}>
              {isClaimMode
                ? 'Untuk menjaga keamanan dan kerahasiaan data PKL sebelum masuk ke dasbor, tetapkan Username, Password, dan kode kaptcha gerbang Admin Sekolah terlebih dahulu.'
                : 'Untuk menjaga keamanan dan kerahasiaan data PKL, masukkan Username, Password, dan kode kaptcha Admin Sekolah sebelum masuk ke dasbor.'}
            </div>

            <div>
              <label
                htmlFor="admin-gate-username"
                className="block text-xs font-medium pv-text-secondary mb-1.5"
              >
                Username Admin Sekolah
              </label>
              <input
                id="admin-gate-username"
                type="text"
                required
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Masukkan username admin"
                className="w-full min-h-[44px] px-3.5 py-2.5 text-sm rounded-xl border pv-input"
              />
            </div>

            <div>
              <label
                htmlFor="admin-gate-password"
                className="block text-xs font-medium pv-text-secondary mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-gate-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete={isClaimMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan password admin"
                  className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm rounded-xl border pv-input"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] rounded-lg pv-text-muted hover:bg-[var(--pv-surface-subtle)] flex items-center justify-center cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <AdminCaptchaField
              idPrefix="admin-gate"
              answer={captchaAnswer}
              onAnswerChange={setCaptchaAnswer}
              onTokenChange={setCaptchaToken}
              refreshTrigger={captchaRefresh}
            />

            {errorMsg && (
              <div className="p-3 rounded-xl border pv-danger-box text-xs">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !captchaToken}
              className="w-full min-h-[46px] py-3 px-4 rounded-xl pv-btn-primary text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {isClaimMode ? (
                <KeyRound className="w-4 h-4 text-[var(--pv-accent-icon-on-primary)]" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-[var(--pv-accent-icon-on-primary)]" />
              )}
              <span>
                {submitting
                  ? 'Memverifikasi...'
                  : isClaimMode
                    ? 'Simpan Kredensial & Masuk ke Dasbor'
                    : 'Masuk ke Dasbor Admin Sekolah'}
              </span>
            </button>

            <p className="text-[11px] text-center pv-text-muted">
              Verifikasi kredensial dan kaptcha diproses di server; sesi hanya disimpan sementara di memori aplikasi.
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
