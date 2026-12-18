'use client';

/**
 * Keyboard shortcut definitions + persistence (localStorage).
 * Combo syntax: 'mod+k' (⌘ on macOS, Ctrl elsewhere), 'alt+d', '?', 'shift+ab'.
 */

export interface ShortcutDef {
  id: string;
  label: string;
  group: 'General' | 'Navigation' | 'Billing';
  defaultKeys: string;
  path?: string; // navigational actions
}

export const SHORTCUTS: ShortcutDef[] = [
  { id: 'search', label: 'Open unified search', group: 'General', defaultKeys: 'mod+k' },
  { id: 'help', label: 'Show keyboard shortcuts', group: 'General', defaultKeys: '?' },
  { id: 'dashboard', label: 'Go to Dashboard', group: 'Navigation', defaultKeys: 'alt+d', path: '/dashboard' },
  { id: 'pos', label: 'Go to POS Billing', group: 'Navigation', defaultKeys: 'alt+p', path: '/pos' },
  { id: 'invoices', label: 'Go to Invoices', group: 'Navigation', defaultKeys: 'alt+i', path: '/invoices' },
  { id: 'new-invoice', label: 'Create new invoice', group: 'Billing', defaultKeys: 'alt+n', path: '/invoices/new' },
  { id: 'new-purchase', label: 'Record a purchase', group: 'Billing', defaultKeys: 'alt+b', path: '/purchases/new' },
  { id: 'products', label: 'Go to Products', group: 'Navigation', defaultKeys: 'alt+t', path: '/products' },
  { id: 'customers', label: 'Go to Customers', group: 'Navigation', defaultKeys: 'alt+c', path: '/customers' },
  { id: 'expenses', label: 'Go to Expenses', group: 'Navigation', defaultKeys: 'alt+e', path: '/expenses' },
  { id: 'gst', label: 'Go to GST & Compliance', group: 'Navigation', defaultKeys: 'alt+g', path: '/gst' },
  { id: 'settings', label: 'Go to Workspace settings', group: 'Navigation', defaultKeys: 'alt+s', path: '/settings' },
  { id: 'invoice-design', label: 'Open Invoice designer', group: 'Billing', defaultKeys: 'alt+m', path: '/invoice-design' },
];

const STORAGE_KEY = 'bfo.shortcuts.v1';

export function getBindings(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const s of SHORTCUTS) out[s.id] = s.defaultKeys;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Record<string, string>;
      for (const s of SHORTCUTS) if (saved[s.id]) out[s.id] = saved[s.id];
    }
  } catch {
    /* corrupted storage → defaults */
  }
  return out;
}

export function setBinding(id: string, keys: string): void {
  const current = (() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') as Record<string, string>;
    } catch {
      return {};
    }
  })();
  current[id] = keys;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
  window.dispatchEvent(new CustomEvent('bfo:shortcuts-changed'));
}

export function resetBindings(): void {
  localStorage.removeItem(STORAGE_KEY);
  window.dispatchEvent(new CustomEvent('bfo:shortcuts-changed'));
}

/** Normalise a keyboard event to our combo string. Modifier-only → null. */
export function comboFromEvent(e: KeyboardEvent): string | null {
  const key = e.key;
  if (['Control', 'Meta', 'Alt', 'Shift'].includes(key)) return null;
  const parts: string[] = [];
  if (e.metaKey || e.ctrlKey) parts.push('mod');
  if (e.altKey) parts.push('alt');
  if (e.shiftKey && key.length > 1) parts.push('shift'); // keep shift only for named keys
  let k = key.toLowerCase();
  if (k === ' ') k = 'space';
  if (e.shiftKey && k === '?') k = '?'; // '?' already implies shift
  if (e.shiftKey && k.length === 1 && k !== '?') {
    // printable shifted char: combo without explicit shift (e.g. '?')
    const idx = parts.indexOf('shift');
    if (idx >= 0) parts.splice(idx, 1);
  }
  parts.push(k);
  return parts.join('+');
}

/** Does this event match the combo? 'mod' = ⌘ or Ctrl. */
export function matchesCombo(e: KeyboardEvent, combo: string): boolean {
  const want = combo.split('+');
  const key = want[want.length - 1];
  const mods = want.slice(0, -1);
  const wantMod = mods.includes('mod');
  const wantAlt = mods.includes('alt');
  const wantShift = mods.includes('shift');

  const evKey = e.key.toLowerCase();
  const keyOk = key === '?' ? e.key === '?' : evKey === key || (key === 'space' && e.key === ' ');
  if (!keyOk) return false;
  if (wantMod && !(e.metaKey || e.ctrlKey)) return false;
  if (!wantMod && (e.metaKey || e.ctrlKey)) return false;
  if (wantAlt !== e.altKey) return false;
  if (wantShift && !e.shiftKey) return false;
  if (!wantShift && e.shiftKey && key !== '?' && key.length === 1) {
    // plain letter with shift held → not a match (Shift+D ≠ d)
    if (/^[a-z0-9]$/.test(key)) return false;
  }
  return true;
}

export function prettyCombo(combo: string): string {
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
  return combo
    .split('+')
    .map((p) => {
      if (p === 'mod') return isMac ? '⌘' : 'Ctrl';
      if (p === 'alt') return isMac ? '⌥' : 'Alt';
      if (p === 'shift') return isMac ? '⇧' : 'Shift';
      if (p === 'space') return 'Space';
      return p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1);
    })
    .join(isMac ? '' : '+');
}
