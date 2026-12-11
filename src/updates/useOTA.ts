import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import * as Updates from 'expo-updates';

const RECHECK_MS = 15 * 60 * 1000;

/**
 * Over-the-air updates. Fully offline-safe: the app always starts from the bundle already on the phone.
 * When online it looks for a newer JS bundle, downloads it in the background, and applies it on the next
 * start (or when the user taps Restart), so a half-edited timetable is never interrupted.
 */
export function useOTA({ auto = true }: { auto?: boolean } = {}) {
  const u = Updates.useUpdates();
  const lastCheck = useRef(0);
  const fetched = useRef<string | null>(null);

  const check = async () => {
    if (!Updates.isEnabled) return;
    lastCheck.current = Date.now();
    try { await Updates.checkForUpdateAsync(); } catch { /* offline: try again later */ }
  };

  useEffect(() => {
    const id = u.availableUpdate?.updateId ?? null;
    if (u.isUpdateAvailable && id && fetched.current !== id) {
      fetched.current = id;
      Updates.fetchUpdateAsync().catch(() => { fetched.current = null; });
    }
  }, [u.isUpdateAvailable, u.availableUpdate?.updateId]);

  useEffect(() => {
    if (!auto) return;
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && Date.now() - lastCheck.current > RECHECK_MS) check();
    });
    return () => sub.remove();
  }, [auto]);

  return {
    enabled: Updates.isEnabled,
    ready: u.isUpdatePending,
    checking: u.isChecking,
    downloading: u.isDownloading,
    error: u.checkError ?? u.downloadError,
    check,
    restart: () => Updates.reloadAsync(),
    updateId: Updates.updateId,
    channel: Updates.channel,
    runtimeVersion: Updates.runtimeVersion,
  };
}
