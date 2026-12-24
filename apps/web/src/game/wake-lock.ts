import { useEffect, useState } from 'react';
import { canKeepAwake } from '../lib/platform.ts';

/** `off`: Der Browser könnte, lässt es aber gerade nicht zu, zum Beispiel im Stromsparmodus. */
export type WakeLockState = 'on' | 'off' | 'unsupported';

/** Hält das Display wach, solange die Ansicht offen ist. */
export function useWakeLock(): WakeLockState {
  const [state, setState] = useState<WakeLockState>('off');
  useEffect(() => {
    if (!canKeepAwake()) {
      setState('unsupported');
      return;
    }
    let current = true;
    let lock: WakeLockSentinel | null = null;
    let asking = false;
    const acquire = async () => {
      if (lock || asking || document.visibilityState !== 'visible') return;
      asking = true;
      try {
        const granted = await navigator.wakeLock.request('screen');
        if (!current) return void granted.release();
        lock = granted;
        setState('on');
        granted.addEventListener('release', () => {
          lock = null;
          if (current) setState('off');
        });
      } catch {
        if (current) setState('off');
      } finally {
        asking = false;
      }
    };
    const events = ['visibilitychange', 'click'] as const;
    const retry = () => void acquire();
    retry();
    // Im Hintergrund verfällt die Sperre, und manche Browser verlangen erst ein Antippen.
    for (const name of events) document.addEventListener(name, retry);
    return () => {
      current = false;
      for (const name of events) document.removeEventListener(name, retry);
      void lock?.release();
    };
  }, []);
  return state;
}
