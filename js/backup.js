// Full backup and restore: every table, every employer, plus settings, as one JSON file.
// Supabase free has no automatic backups, so this is the safety net. Do one every Friday after the review.
// Not included: business-card photos (postponed feature; no photos are taken yet).

import { h, toast, attempt, confirmBox } from './ui.js';
import { store } from './store.js';
import { today } from './dates.js';

const LAST_KEY = 'st-last-backup';
export const lastBackup = () => localStorage.getItem(LAST_KEY);

export async function downloadBackup() {
  const backup = await attempt(() => store.fullBackup());
  if (!backup) return;
  const rows = Object.values(backup.data).reduce((n, list) => n + list.length, 0);
  const name = `sales-tracker-backup-${today()}.json`;
  const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
  try {
    // iPhone: the share sheet lets him save to Files or Google Drive. Laptop: normal download.
    const file = typeof File === 'function' ? new File([blob], name, { type: 'application/json' }) : null;
    if (file && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
    } else {
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: name });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    }
  } catch (e) {
    if (e?.name === 'AbortError') return toast('Backup not saved');
    return toast(`Backup failed: ${e.message}`, 'red');
  }
  localStorage.setItem(LAST_KEY, today());
  toast(`Backup ready: ${rows} rows`);
}

export async function restoreFromFile(file) {
  let backup;
  try { backup = JSON.parse(await file.text()); } catch { return toast('This file is not a backup (not JSON).', 'red'); }
  if (backup?.kind !== 'full-backup') return toast('This file is not a Sales Tracker full backup.', 'red');
  const rows = Object.values(backup.data || {}).reduce((n, list) => n + (list?.length || 0), 0);
  if (!(await confirmBox(`Restore ${rows} rows from ${String(backup.at).slice(0, 10)}? Records with the same id are overwritten; nothing is deleted.`))) return;
  const counts = await attempt(() => store.restoreBackup(backup));
  if (counts) toast(`Restored ${Object.values(counts).reduce((a, b) => a + b, 0)} rows`);
}
