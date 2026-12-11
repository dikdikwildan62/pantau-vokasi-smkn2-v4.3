import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Layers, Moon, Palette, Sparkles, Sun } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { THEME_OPTIONS, type ThemeMode } from '../lib/theme';

const THEME_ICONS: Record<ThemeMode, typeof Palette> = {
  default: Layers,
  bright: Sun,
  dark: Moon,
  glossy: Sparkles,
};

interface ThemeSwitcherProps {
  variant?: 'dropdown' | 'grid';
  onSelectTheme?: () => void;
}

export function ThemeSwitcher({ variant = 'dropdown', onSelectTheme }: ThemeSwitcherProps) {
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const activeMeta = THEME_OPTIONS.find((opt) => opt.id === theme) || THEME_OPTIONS[0];
  const ActiveIcon = THEME_ICONS[theme];

  useEffect(() => {
    if (!open || variant !== 'dropdown') return;

    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, variant]);

  const handleChoose = (next: ThemeMode) => {
    setTheme(next);
    setOpen(false);
    onSelectTheme?.();
  };

  if (variant === 'grid') {
    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] font-semibold pv-text-muted px-0.5">
          <span>Tema Tampilan</span>
          <span className="pv-accent-text">{activeMeta.label}</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          {THEME_OPTIONS.map((opt) => {
            const Icon = THEME_ICONS[opt.id];
            const isActive = theme === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleChoose(opt.id)}
                className={`min-h-[46px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  isActive
                    ? 'pv-btn-primary border-transparent'
                    : 'pv-surface-subtle pv-text hover:opacity-90'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="text-xs font-semibold truncate">{opt.label}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0" aria-hidden="true">
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-black/15"
                    style={{ backgroundColor: opt.swatches[1] }}
                  />
                  <span
                    className="w-2.5 h-2.5 rounded-full border border-black/15"
                    style={{ backgroundColor: opt.swatches[2] }}
                  />
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Ubah Tema Tampilan (Saat ini: ${activeMeta.label})`}
        title={`Tema: ${activeMeta.label}`}
        className="min-h-[40px] min-w-[40px] px-2.5 sm:px-3 rounded-xl pv-btn-ghost text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
      >
        <ActiveIcon className="w-4 h-4 pv-accent-text shrink-0" />
        <span className="hidden sm:inline">{activeMeta.label}</span>
        <ChevronDown
          className={`hidden sm:block w-3.5 h-3.5 pv-text-muted transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Pilihan Tema Tampilan"
          className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-1.5rem)] rounded-2xl border pv-surface-elevated p-2 z-50"
        >
          <div className="px-2.5 py-1.5 flex items-center justify-between border-b pv-divider mb-1.5">
            <span className="font-display text-xs font-bold pv-heading">
              Gaya Tampilan
            </span>
            <span className="text-[11px] pv-text-muted">Tersimpan otomatis</span>
          </div>

          <div className="space-y-1">
            {THEME_OPTIONS.map((opt) => {
              const Icon = THEME_ICONS[opt.id];
              const isActive = theme === opt.id;
              return (
                <button
                  key={opt.id}
                  role="menuitemradio"
                  aria-checked={isActive}
                  type="button"
                  onClick={() => handleChoose(opt.id)}
                  className={`w-full min-h-[48px] px-3 py-2 rounded-xl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isActive
                      ? 'pv-accent-soft'
                      : 'pv-text hover:bg-[var(--pv-surface-subtle)]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-8 h-8 rounded-lg border pv-divider flex items-center justify-center shrink-0"
                      style={{
                        background:
                          opt.id === 'glossy'
                            ? 'linear-gradient(135deg, #cffafe 0%, #e0e7ff 60%, #fce7f3 100%)'
                            : opt.swatches[0],
                        color: opt.id === 'dark' ? '#22d3ee' : opt.swatches[1],
                      }}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold pv-heading flex items-center gap-2">
                        <span>{opt.label}</span>
                        <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                          {opt.swatches.map((color, idx) => (
                            <span
                              key={idx}
                              className="w-2 h-2 rounded-full border border-black/15"
                              style={{ backgroundColor: color }}
                            />
                          ))}
                        </span>
                      </div>
                      <div className="text-[11px] pv-text-muted truncate">
                        {opt.description}
                      </div>
                    </div>
                  </div>
                  {isActive && (
                    <Check className="w-4 h-4 pv-accent-text shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
