import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface CaptchaGlyph {
  ch: string;
  x: number;
  y: number;
  rotate: number;
}

interface CaptchaLine {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface CaptchaChallenge {
  captchaToken: string;
  width: number;
  height: number;
  glyphs: CaptchaGlyph[];
  lines: CaptchaLine[];
}

interface AdminCaptchaFieldProps {
  idPrefix: string;
  answer: string;
  onAnswerChange: (value: string) => void;
  onTokenChange: (token: string) => void;
  refreshTrigger: number;
}

export function AdminCaptchaField({
  idPrefix,
  answer,
  onAnswerChange,
  onTokenChange,
  refreshTrigger,
}: AdminCaptchaFieldProps) {
  const [challenge, setChallenge] = useState<CaptchaChallenge | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const loadChallenge = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await fetch('/api/admin-gate/captcha', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(
          errBody?.error || `Gagal memuat kode kaptcha (${res.status}).`
        );
      }
      const data = (await res.json()) as CaptchaChallenge;
      setChallenge(data);
      onTokenChange(data.captchaToken);
      onAnswerChange('');
    } catch (err: unknown) {
      setChallenge(null);
      onTokenChange('');
      setLoadError(
        err instanceof Error ? err.message : 'Kaptcha tidak dapat dimuat.'
      );
    } finally {
      setLoading(false);
    }
  }, [onAnswerChange, onTokenChange]);

  useEffect(() => {
    void loadChallenge();
  }, [loadChallenge, refreshTrigger]);

  const inputId = `${idPrefix}-captcha-answer`;

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        className="block text-xs font-medium pv-text-secondary"
      >
        Kode Verifikasi Kaptcha
      </label>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="pv-surface-subtle border rounded-xl px-2.5 py-1.5 flex items-center justify-center min-h-[54px] min-w-[178px]">
          {loading ? (
            <span className="text-xs pv-text-muted">Memuat kaptcha...</span>
          ) : loadError || !challenge ? (
            <span className="text-xs text-[var(--pv-danger-text)]">
              {loadError || 'Gagal memuat'}
            </span>
          ) : (
            <svg
              width={challenge.width}
              height={challenge.height}
              viewBox={`0 0 ${challenge.width} ${challenge.height}`}
              role="img"
              aria-label="Kode verifikasi kaptcha"
              className="select-none shrink-0"
            >
              {challenge.lines.map((ln, idx) => (
                <line
                  key={idx}
                  x1={ln.x1}
                  y1={ln.y1}
                  x2={ln.x2}
                  y2={ln.y2}
                  stroke="var(--pv-accent-text)"
                  strokeOpacity={0.35}
                  strokeWidth={1.4}
                />
              ))}
              {challenge.glyphs.map((g, idx) => (
                <text
                  key={idx}
                  x={g.x}
                  y={g.y}
                  transform={`rotate(${g.rotate} ${g.x} ${g.y})`}
                  fill="var(--pv-text-heading)"
                  fontSize="24"
                  fontWeight="700"
                  fontFamily="var(--font-mono)"
                  textAnchor="middle"
                >
                  {g.ch}
                </text>
              ))}
            </svg>
          )}
        </div>

        <button
          type="button"
          onClick={() => void loadChallenge()}
          disabled={loading}
          aria-label="Muat ulang kaptcha"
          className="min-h-[44px] px-3 py-2 rounded-xl pv-btn-ghost text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Ganti Kode</span>
        </button>
      </div>

      <input
        id={inputId}
        type="text"
        required
        maxLength={10}
        autoComplete="off"
        spellCheck={false}
        value={answer}
        onChange={(e) => onAnswerChange(e.target.value.toUpperCase())}
        placeholder="Ketik 5 karakter di atas (tanpa spasi)"
        className="w-full min-h-[44px] px-3.5 py-2.5 text-sm font-mono tracking-widest uppercase rounded-xl border pv-input"
      />
    </div>
  );
}
