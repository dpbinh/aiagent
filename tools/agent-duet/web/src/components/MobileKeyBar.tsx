import { useEffect, useState } from 'react';

export interface MobileKeyBarProps {
  ctrlLatched: boolean;
  onToggleCtrl: () => void;
  onConsumeCtrl: () => void;
  onSendInput: (seq: string) => void;
  forceVisible?: boolean;
}

interface KeyDef {
  id: string;
  label: string;
  ariaLabel: string;
  seq: string;
}

const KEYS: KeyDef[] = [
  { id: 'esc', label: 'Esc', ariaLabel: 'Escape', seq: '\x1b' },
  { id: 'tab', label: 'Tab', ariaLabel: 'Tab', seq: '\t' },
  { id: 'up', label: '↑', ariaLabel: 'Arrow Up', seq: '\x1b[A' },
  { id: 'down', label: '↓', ariaLabel: 'Arrow Down', seq: '\x1b[B' },
  { id: 'left', label: '←', ariaLabel: 'Arrow Left', seq: '\x1b[D' },
  { id: 'right', label: '→', ariaLabel: 'Arrow Right', seq: '\x1b[C' },
  { id: 'ctrl-c', label: '^C', ariaLabel: 'Ctrl+C', seq: '\x03' },
  { id: 'slash', label: '/', ariaLabel: 'Slash', seq: '/' },
  { id: 'enter', label: 'Enter', ariaLabel: 'Enter', seq: '\r' },
];

function detectMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches ?? false;
  return coarse || window.innerWidth < 768;
}

export function MobileKeyBar({
  ctrlLatched,
  onToggleCtrl,
  onConsumeCtrl,
  onSendInput,
  forceVisible,
}: MobileKeyBarProps) {
  const [isMobile, setIsMobile] = useState(detectMobileViewport);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (forceVisible !== undefined) return;
    const mq = window.matchMedia?.('(pointer: coarse)');
    const update = () => setIsMobile(detectMobileViewport());
    window.addEventListener('resize', update);
    mq?.addEventListener?.('change', update);
    return () => {
      window.removeEventListener('resize', update);
      mq?.removeEventListener?.('change', update);
    };
  }, [forceVisible]);

  const visible = forceVisible ?? isMobile;
  if (!visible) return null;

  if (hidden) {
    return (
      <div className="flex justify-end border-t border-zinc-800 bg-zinc-900 px-2 py-1">
        <button
          type="button"
          aria-label="Show key bar"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setHidden(false)}
          className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-xs text-zinc-300"
        >
          Keys
        </button>
      </div>
    );
  }

  function handleKeyPress(seq: string) {
    if (ctrlLatched) {
      onConsumeCtrl();
    }
    onSendInput(seq);
  }

  return (
    <div
      role="toolbar"
      aria-label="Terminal virtual keys"
      className="flex items-center gap-1 overflow-x-auto border-t border-zinc-800 bg-zinc-900 px-2 py-1.5 dark-scroll"
    >
      {KEYS.slice(0, 2).map((k) => (
        <button
          key={k.id}
          type="button"
          aria-label={k.ariaLabel}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleKeyPress(k.seq)}
          className="shrink-0 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 active:bg-zinc-700"
        >
          {k.label}
        </button>
      ))}

      <button
        type="button"
        aria-label="Ctrl"
        aria-pressed={ctrlLatched}
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onToggleCtrl}
        className={`shrink-0 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
          ctrlLatched
            ? 'border-emerald-400 bg-emerald-600 text-white'
            : 'border-zinc-700 bg-zinc-800 text-zinc-200 active:bg-zinc-700'
        }`}
      >
        Ctrl
      </button>

      {KEYS.slice(2).map((k) => (
        <button
          key={k.id}
          type="button"
          aria-label={k.ariaLabel}
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => handleKeyPress(k.seq)}
          className="shrink-0 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-200 active:bg-zinc-700"
        >
          {k.label}
        </button>
      ))}

      <button
        type="button"
        aria-label="Hide key bar"
        onPointerDown={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setHidden(true)}
        className="ml-auto shrink-0 rounded-md border border-zinc-800 px-2 py-1.5 text-xs text-zinc-400 hover:text-zinc-200"
      >
        Hide
      </button>
    </div>
  );
}
