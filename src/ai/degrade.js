// Pure decision function; absent cloud does not disable deterministic commercial rules.
export function selectDegradation({ consent = false, configured = false, failures = 0, quotaState = 'normal', p95Ms = 0, deterministicAvailable = true, localFallbackAvailable = false } = {}) {
  if (!consent || !configured || failures >= 5 || quotaState === 'cutoff') {
    if (localFallbackAvailable) return 'L5-local';
    return deterministicAvailable ? 'L3' : 'L4';
  }
  if (failures >= 3 || quotaState === 'last_resort') return 'L2';
  if (failures >= 1 || p95Ms > 8000) return 'L1';
  return 'L0';
}
