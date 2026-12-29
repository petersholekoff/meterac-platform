// Чисти функции за оценка на правилата за известия (scripts/check-alerts.mjs).

export const ALERT_METRICS = ['t', 'dew', 'p', 'p_raw', 'rh', 'pm25', 'pm10', 'cpm'];

export function thresholdFires(value, op, threshold) {
  if (value == null || !Number.isFinite(value) || !Number.isFinite(threshold)) return false;
  switch (op) {
    case '>':
      return value > threshold;
    case '>=':
      return value >= threshold;
    case '<':
      return value < threshold;
    case '<=':
      return value <= threshold;
    default:
      return false;
  }
}

/** Правило „станцията не отчита“: няма запис или последният е по-стар от afterMin минути. */
export function offlineFires(lastTs, now, afterMin) {
  const afterMs = Math.max(1, Number(afterMin) || 15) * 60_000;
  return lastTs == null || !Number.isFinite(lastTs) || now - lastTs > afterMs;
}

/**
 * Правило „заседнал сензор“: всички валидни стойности в прозореца са еднакви
 * и има поне minSamples записа за период от поне minSpanMs.
 * rows: [{ ts: number, v: number|null }, ...] (в произволен ред)
 */
export function stuckFires(rows, { minSamples = 8, minSpanMs = 45 * 60_000 } = {}) {
  const valid = (rows ?? []).filter((r) => r && r.v != null && Number.isFinite(r.v));
  if (valid.length < Math.max(2, minSamples)) return false;
  const v0 = valid[0].v;
  for (const r of valid) if (r.v !== v0) return false;
  let minTs = Infinity;
  let maxTs = -Infinity;
  for (const r of valid) {
    if (Number.isFinite(r.ts)) {
      if (r.ts < minTs) minTs = r.ts;
      if (r.ts > maxTs) maxTs = r.ts;
    }
  }
  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs)) return false;
  return maxTs - minTs >= minSpanMs;
}

/**
 * Следващо състояние на правилото и вид на известието.
 * - trigger: условието току-що е станало вярно (или изчаква изтичане на cooldown);
 * - repeat: условието продължава и е изтекъл repeatMs (ако е зададен);
 * - recovery: условието е отпаднало и notifyRecovery е включено.
 *
 * prev: { firing, pending, lastNotifiedAt, lastDay } | undefined
 * Връща { mode: 'trigger'|'repeat'|'recovery'|null, state }.
 */
export function nextAlertState(
  prev,
  { firing, now, cooldownMs = 0, repeatMs = 0, notifyRecovery = false, today = null, oncePerDay = false }
) {
  const p = prev ?? {};
  const wasFiring = !!p.firing;
  const wasPending = !!p.pending;
  const lastNotifiedAt = p.lastNotifiedAt ?? 0;
  let lastDay = p.lastDay ?? null;
  const since = now - lastNotifiedAt;
  const dayOk = !oncePerDay || today == null || lastDay !== today;

  let pending = wasPending;
  let mode = null;

  if (firing) {
    if (!wasFiring) pending = true;
    if (pending && since >= cooldownMs && dayOk) {
      mode = 'trigger';
      pending = false;
    } else if (!pending && wasFiring && repeatMs > 0 && since >= repeatMs && dayOk) {
      mode = 'repeat';
    }
  } else {
    pending = false;
    // Recovery само ако е имало реално изпратено известие (не чакащо trigger).
    // Иначе при колебание около прага без изпратен trigger щеше да праща recovery.
    if (wasFiring && !wasPending && notifyRecovery) mode = 'recovery';
  }

  const state = { firing: !!firing, pending, lastNotifiedAt, lastDay };
  if (mode) {
    state.lastNotifiedAt = now;
    if (today != null) state.lastDay = today;
  }
  return { mode, state };
}
