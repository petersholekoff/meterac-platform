import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thresholdFires, offlineFires, stuckFires, nextAlertState } from '@meterac/core';

test('thresholdFires поддържа оператори и невалидни стойности', () => {
  assert.equal(thresholdFires(51, '>', 50), true);
  assert.equal(thresholdFires(50, '>', 50), false);
  assert.equal(thresholdFires(50, '>=', 50), true);
  assert.equal(thresholdFires(-10.5, '<', -10), true);
  assert.equal(thresholdFires(null, '>', 10), false);
  assert.equal(thresholdFires(5, '??', 1), false);
});

test('offlineFires отчита закъснение спрямо afterMin', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  assert.equal(offlineFires(null, now, 15), true);
  assert.equal(offlineFires(now - 10 * 60_000, now, 15), false);
  assert.equal(offlineFires(now - 16 * 60_000, now, 15), true);
});

test('stuckFires: засича еднакви стойности през достатъчен период', () => {
  const t0 = 1_000_000_000;
  const mk = (n, stepMin, value) =>
    Array.from({ length: n }, (_, i) => ({ ts: t0 + i * stepMin * 60_000, v: value }));
  // 10 записа по 5 мин = 45 мин, еднакви → stuck
  assert.equal(stuckFires(mk(10, 5, 4.2)), true);
  // 7 записа са под minSamples по подразбиране (8)
  assert.equal(stuckFires(mk(7, 5, 4.2)), false);
  // твърде кратък период → не е заседнал
  assert.equal(stuckFires(mk(10, 1, 4.2)), false);
  // една различна стойност → не е заседнал
  const varying = mk(10, 5, 4.2);
  varying[5].v = 4.3;
  assert.equal(stuckFires(varying), false);
  // null стойности се игнорират
  const withNulls = mk(10, 5, 4.2);
  withNulls.push({ ts: t0 + 60 * 60_000, v: null });
  assert.equal(stuckFires(withNulls), true);
  // персонализирани прагове
  assert.equal(stuckFires(mk(5, 5, 1), { minSamples: 4, minSpanMs: 10 * 60_000 }), true);
});

test('nextAlertState: trigger, повторение, recovery и cooldown', () => {
  const t0 = 1_000_000_000;
  // ново условие → trigger
  let r = nextAlertState(undefined, { firing: true, now: t0 });
  assert.equal(r.mode, 'trigger');
  assert.equal(r.state.firing, true);
  // още е вярно → без ново известие
  r = nextAlertState(r.state, { firing: true, now: t0 + 60_000 });
  assert.equal(r.mode, null);
  // отпада → без recovery, ако не е включено
  r = nextAlertState(r.state, { firing: false, now: t0 + 120_000 });
  assert.equal(r.mode, null);
  assert.equal(r.state.firing, false);
  // пак вярно в рамките на cooldown → pending, изчаква
  r = nextAlertState(r.state, { firing: true, now: t0 + 130_000, cooldownMs: 600_000 });
  assert.equal(r.mode, null);
  assert.equal(r.state.pending, true);
  // след изтичане на cooldown → trigger
  r = nextAlertState(r.state, { firing: true, now: t0 + 730_000, cooldownMs: 600_000 });
  assert.equal(r.mode, 'trigger');
  assert.equal(r.state.pending, false);
  // повторение след repeatMs
  r = nextAlertState(r.state, { firing: true, now: t0 + 730_000 + 3_600_000, repeatMs: 3_600_000 });
  assert.equal(r.mode, 'repeat');
  // recovery
  r = nextAlertState(r.state, { firing: false, now: t0 + 9_000_000, notifyRecovery: true });
  assert.equal(r.mode, 'recovery');
});

test('nextAlertState: recovery само след реално изпратено известие (не при pending)', () => {
  const t0 = 1_000_000_000;
  // trigger е изпратен → след това пада под прага → recovery
  const sent = { firing: true, pending: false, lastNotifiedAt: t0, lastDay: null };
  let r = nextAlertState(sent, { firing: false, now: t0 + 300_000, notifyRecovery: true });
  assert.equal(r.mode, 'recovery');
  // trigger е чакащ (pending, още не е изпратен) → пада под прага → тихо, без recovery
  const waiting = { firing: true, pending: true, lastNotifiedAt: t0 - 600_000, lastDay: null };
  r = nextAlertState(waiting, { firing: false, now: t0, notifyRecovery: true });
  assert.equal(r.mode, null);
  assert.equal(r.state.firing, false);
  assert.equal(r.state.pending, false);
  assert.equal(r.state.lastNotifiedAt, t0 - 600_000);
});

test('nextAlertState: oncePerDay не повтаря известие в същия ден', () => {
  let r = nextAlertState(undefined, { firing: true, now: 1000, today: '2026-12-27', oncePerDay: true });
  assert.equal(r.mode, 'trigger');
  r = nextAlertState(r.state, { firing: false, now: 2000, today: '2026-12-27' });
  r = nextAlertState(r.state, { firing: true, now: 3000, today: '2026-12-27', oncePerDay: true });
  assert.equal(r.mode, null);
  assert.equal(r.state.pending, true);
  r = nextAlertState(r.state, { firing: true, now: 4000, today: '2026-12-28', oncePerDay: true });
  assert.equal(r.mode, 'trigger');
});
