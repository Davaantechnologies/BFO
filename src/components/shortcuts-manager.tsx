'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  SHORTCUTS,
  getBindings,
  setBinding,
  resetBindings,
  matchesCombo,
  comboFromEvent,
  prettyCombo,
} from '@/lib/shortcuts';
import { useToast } from '@/components/toast';
import { Keyboard, X, RotateCcw, Check } from 'lucide-react';

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * Global shortcut engine + help/customise modal (`?`).
 * All bindings are user-editable; changes persist per browser (localStorage).
 */
export function ShortcutsManager() {
  const router = useRouter();
  const { toast } = useToast();
  const [helpOpen, setHelpOpen] = useState(false);
  const [listening, setListening] = useState<string | null>(null);
  const [bindings, setBindings] = useState<Record<string, string>>({});

  const refresh = useCallback(() => setBindings(getBindings()), []);
  useEffect(() => {
    refresh();
    const onChange = () => refresh();
    const onHelp = () => setHelpOpen((v) => !v);
    window.addEventListener('bfo:shortcuts-changed', onChange);
    window.addEventListener('bfo:open-help', onHelp);
    return () => {
      window.removeEventListener('bfo:shortcuts-changed', onChange);
      window.removeEventListener('bfo:open-help', onHelp);
    };
  }, [refresh]);

  const run = useCallback(
    (id: string) => {
      const def = SHORTCUTS.find((s) => s.id === id);
      if (!def) return;
      if (id === 'search') {
        window.dispatchEvent(new Event('bfo:open-search'));
        return;
      }
      if (id === 'help') {
        setHelpOpen(true);
        return;
      }
      if (def.path) router.push(def.path);
    },
    [router],
  );

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // Rebinding capture mode
      if (listening) {
        if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) return;
        e.preventDefault();
        e.stopPropagation();
        const combo = comboFromEvent(e);
        if (combo) {
          setBinding(listening, combo);
          toast('success', `Bound to ${prettyCombo(combo)}`);
        }
        setListening(null);
        return;
      }

      const combo = comboFromEvent(e);
      if (!combo) return;
      const allowWhileTyping = combo.includes('mod') || combo === '?';
      if (isTypingTarget(e.target) && !allowWhileTyping) return;

      for (const def of SHORTCUTS) {
        if (matchesCombo(e, bindings[def.id] || def.defaultKeys)) {
          e.preventDefault();
          run(def.id);
          return;
        }
      }
    }
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [bindings, listening, run, toast]);

  if (!helpOpen) return null;

  const groups = (['General', 'Navigation', 'Billing'] as const).map((g) => ({
    g,
    items: SHORTCUTS.filter((s) => s.group === g),
  }));

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink-950/40 p-4 backdrop-blur-sm">
      <div className="absolute inset-0" onClick={() => { setHelpOpen(false); setListening(null); }} />
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-pop">
        <div className="flex items-center justify-between border-b border-ink-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <Keyboard size={16} className="text-brand-600" /> Keyboard shortcuts
          </h2>
          <button onClick={() => { setHelpOpen(false); setListening(null); }} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100">
            <X size={16} />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
          <p className="mb-3 text-xs text-ink-500">
            Click a shortcut to rebind it — then press the new keys. Saved in this browser.
          </p>
          {groups.map(({ g, items }) => (
            <div key={g} className="mb-4">
              <p className="mb-1.5 text-[10px] font-bold uppercase tracking-widest text-ink-400">{g}</p>
              <ul className="space-y-1">
                {items.map((def) => {
                  const combo = bindings[def.id] || def.defaultKeys;
                  const isListening = listening === def.id;
                  return (
                    <li key={def.id}>
                      <button
                        onClick={() => setListening(isListening ? null : def.id)}
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                          isListening
                            ? 'border-brand-400 bg-brand-50'
                            : 'border-transparent hover:border-ink-200 hover:bg-ink-50'
                        }`}
                      >
                        <span className="text-ink-700">{def.label}</span>
                        <kbd
                          className={`ml-3 shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                            isListening
                              ? 'border-brand-400 bg-white text-brand-700 animate-pulse'
                              : 'border-ink-200 bg-ink-50 text-ink-500'
                          }`}
                        >
                          {isListening ? 'Press keys…' : prettyCombo(combo)}
                        </kbd>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between border-t border-ink-100 bg-ink-50/60 px-5 py-3">
          <button
            className="flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-rose-600"
            onClick={() => {
              resetBindings();
              setListening(null);
              toast('success', 'Shortcuts reset to defaults');
            }}
          >
            <RotateCcw size={13} /> Reset all
          </button>
          <button className="btn-primary btn-sm" onClick={() => { setHelpOpen(false); setListening(null); }}>
            <Check size={14} /> Done
          </button>
        </div>
      </div>
    </div>
  );
}
