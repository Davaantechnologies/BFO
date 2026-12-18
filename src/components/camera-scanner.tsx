'use client';

/**
 * Camera scanning (spec Mode C / Phase 3).
 * Camera permission is requested only after the user opens this dialog;
 * every track is stopped on close/unmount. Decoding runs locally via
 * @zxing/library (BarcodeDetector is NOT the sole decoder).
 * Duplicate prevention: the same continuously-visible code emits at most
 * once per LOCKOUT_MS until it leaves the frame or the cashier scans again.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader, BarcodeFormat, DecodeHintType } from '@zxing/library';
import { X, Camera, CameraOff, Loader2, ScanLine, Keyboard } from 'lucide-react';

const LOCKOUT_MS = 2500;

interface Props {
  onResult: (value: string) => void;
  onClose: () => void;
}

type CamState = 'starting' | 'scanning' | 'error';

export function CameraScannerDialog({ onResult, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const lastEmit = useRef<{ value: string; at: number }>({ value: '', at: 0 });
  const [state, setState] = useState<CamState>('starting');
  const [error, setError] = useState('');
  const [lastSeen, setLastSeen] = useState<string | null>(null);

  const stop = useCallback(() => {
    try {
      readerRef.current?.reset();
    } catch { /* already stopped */ }
    readerRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const handleValue = useCallback(
    (value: string) => {
      const now = Date.now();
      const prev = lastEmit.current;
      // Same code still in frame within lockout → ignore (prevents double-add).
      if (prev.value === value && now - prev.at < LOCKOUT_MS) return;
      lastEmit.current = { value, at: now };
      setLastSeen(value);
      onResult(value);
    },
    [onResult],
  );

  useEffect(() => {
    let cancelled = false;

    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser cannot access the camera.');
        setState('error');
        return;
      }
      if (!window.isSecureContext) {
        setError('Camera scanning needs HTTPS.');
        setState('error');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play().catch(() => undefined);

        const hints = new Map<DecodeHintType, unknown>();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.ITF,
          BarcodeFormat.QR_CODE,
          BarcodeFormat.DATA_MATRIX,
          BarcodeFormat.PDF_417,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, false);
        const reader = new BrowserMultiFormatReader(hints as Map<DecodeHintType, any>, 300);
        readerRef.current = reader;
        await reader.decodeFromVideoElementContinuously(video, (result) => {
          if (result && !cancelled) handleValue(result.getText());
        });
        if (!cancelled) setState('scanning');
      } catch (e) {
        if (cancelled) return;
        const msg = (e as Error)?.name === 'NotAllowedError'
          ? 'Camera permission denied. Allow camera access in your browser, or use the scan box.'
          : `Camera unavailable: ${(e as Error)?.message || 'unknown error'}. Use the scan box instead.`;
        setError(msg);
        setState('error');
      }
    }

    start();
    return () => {
      cancelled = true;
      stop();
    };
  }, [handleValue, stop]);

  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-ink-950/50 p-4 pt-[8vh] backdrop-blur-sm">
      <div className="absolute inset-0" onClick={onClose} />
      <div className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-ink-200 bg-white shadow-pop">
        <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <Camera size={16} className="text-brand-600" /> Scan with camera
          </h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100" aria-label="Close camera">
            <X size={16} />
          </button>
        </div>

        <div className="px-4 py-3">
          {state === 'error' ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
              <p className="flex items-center gap-2 font-bold"><CameraOff size={15} /> {error}</p>
              <p className="mt-2 text-xs text-amber-700">
                USB scanner and manual entry keep working — open the scan box and type or scan the code.
              </p>
              <button className="btn-secondary btn-sm mt-3" onClick={onClose}>
                <Keyboard size={14} /> Back to scan box
              </button>
            </div>
          ) : (
            <>
              <div className="relative overflow-hidden rounded-xl bg-ink-950">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="aspect-video w-full object-cover"
                />
                {state === 'starting' ? (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/90">
                    <Loader2 size={22} className="animate-spin" />
                    <p className="text-xs">Starting camera…</p>
                  </div>
                ) : (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-2/3 w-2/3 border-2 border-white/70 shadow-[0_0_0_9999px_rgba(17,24,39,0.25)]" />
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between gap-2">
                <p className="text-[11px] text-ink-500">
                  {lastSeen ? (
                    <>Last code: <span className="font-mono font-bold text-ink-800">{lastSeen}</span></>
                  ) : (
                    <>Point at the product barcode. Processing stays on this device.</>
                  )}
                </p>
                <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                  <ScanLine size={11} /> {state === 'scanning' ? 'Scanning' : 'Starting'}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="border-t border-ink-100 bg-ink-50/60 px-4 py-2.5 text-[10px] text-ink-400">
          Camera tracks stop when you close this dialog. Same code in frame won’t add twice.
        </div>
      </div>
    </div>
  );
}
