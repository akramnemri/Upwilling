const MINUTE_MS = 60 * 1000;

/**
 * At most `limit` times a minute for each key, whoever asks. Held in memory: one container serves each site, a restart
 * only opens a new minute, and a flood costs no database write. Not per visitor on purpose: that would need the IP
 * address, which the counters do not use (docs/analytics/cnil-self-assessment.md, S3).
 */
export function createMinuteCap(limit: number) {
  const windows = new Map<string, { minute: number; used: number }>();
  return function underCap(key: string, now: Date): boolean {
    const minute = Math.floor(now.getTime() / MINUTE_MS);
    const current = windows.get(key);
    const used = (current?.minute === minute ? current.used : 0) + 1;
    windows.set(key, { minute, used });
    return used <= limit;
  };
}
