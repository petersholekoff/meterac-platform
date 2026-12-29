#!/usr/bin/env node
/**
 * Проверка на правила за известия (офлайн станция, прагове, рекорди, заседнал сензор).
 *
 * По подразбиране всяко правило важи за ВСИЧКИ станции. Правило може да се ограничи
 * до конкретна станция с "station": "N25" или до списък с "stations": ["N25", ...].
 * Състоянието се пази по ключ `<rule.id>:<station>`.
 *
 * Конфигурация: data/alerts.json (виж docs/alerts.example.json), състояние: data/alerts.state.json.
 * При всяко ново задействане/възстановяване праща POST {"text": "..."} към
 * METERAC_ALERTS_WEBHOOK (ако е зададен; зарежда се и от data/alerts.env от wrapper-а).
 *
 * Env:
 *   METERAC_DB              път до базата (по подразбиране data/meterac.db)
 *   METERAC_ALERTS_CONFIG   път до конфигурацията (по подразбиране data/alerts.json)
 *   METERAC_ALERTS_STATE    път до състоянието (по подразбиране data/alerts.state.json)
 *   METERAC_ALERTS_WEBHOOK  URL за POST с { text }
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  defaultDbPath,
  defaultDataDir,
  thresholdFires,
  offlineFires,
  stuckFires,
  nextAlertState,
  isPlausibleReading
} from '@meterac/core';

const dbPath = process.env.METERAC_DB || defaultDbPath;
const configPath = process.env.METERAC_ALERTS_CONFIG || path.join(defaultDataDir, 'alerts.json');
const statePath = process.env.METERAC_ALERTS_STATE || path.join(defaultDataDir, 'alerts.state.json');
const webhook = process.env.METERAC_ALERTS_WEBHOOK || '';
const now = Date.now();

const stamp = () => new Date().toISOString();
const log = (msg) => console.log(`[${stamp()}] ${msg}`);

const METRIC_COLS = {
  t: 't',
  dew: 'dew',
  p: 'p_sea',
  p_raw: 'p_raw',
  rh: 'rh',
  pm25: 'pm25',
  pm10: 'pm10',
  cpm: 'cpm'
};
const DAILY_COLS = {
  t: 't',
  rh: 'rh',
  p: 'p_sea',
  pm25: 'pm25',
  pm10: 'pm10',
  cpm: 'cpm'
};
const METRIC_LABEL = {
  t: 'T',
  dew: 'Tdew',
  p: 'Psea',
  p_raw: 'Praw',
  rh: 'RH',
  pm25: 'PM2.5',
  pm10: 'PM10',
  cpm: 'CPM'
};

function fmtTs(ts) {
  return new Date(ts).toLocaleString('bg-BG', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function fmtDay(date) {
  const [, m, d] = date.split('-');
  return `${d}.${m}`;
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    if (e?.code === 'ENOENT') return fallback;
    throw new Error(`${file}: ${e?.message ?? e}`);
  }
}

function saveState(state) {
  const tmp = `${statePath}.tmp`;
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(tmp, statePath);
}

async function sendWebhook(text) {
  if (!webhook) return true;
  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(10_000)
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return true;
  } catch (e) {
    log(`webhook грешка: ${e?.message ?? e}`);
    return false;
  }
}

function plausibleLatest(latest) {
  if (!latest) return false;
  return isPlausibleReading({
    t: latest.t,
    dew: latest.dew,
    rh: latest.rh,
    pRaw: latest.p_raw,
    pSea: latest.p_sea,
    pm25: latest.pm25,
    pm10: latest.pm10,
    cpm: latest.cpm
  });
}

async function main() {
  if (!fs.existsSync(configPath)) {
    log(`няма конфигурация (${configPath}) — нищо за правене`);
    return;
  }
  if (!fs.existsSync(dbPath)) throw new Error(`няма база на ${dbPath}`);
  const config = readJson(configPath, {});
  const rules = Array.isArray(config.rules) ? config.rules : [];
  const state = readJson(statePath, {});
  const defaultCooldown = Math.max(0, Number(config.cooldownMin) || 60) * 60_000;
  const defaultRepeat = Math.max(0, Number(config.repeatMin) || 0) * 60_000;
  const defaultRecovery = config.notifyRecovery !== false;
  const defaultMaxOfflineDays = Math.max(1, Number(config.maxOfflineDays) || 7);

  const db = new Database(dbPath, { readonly: true, fileMustExist: true });
  db.pragma('busy_timeout = 15000');
  const nodeStmt = db.prepare('SELECT name FROM nodes WHERE id = ?');
  const allNodeIdsStmt = db.prepare('SELECT id FROM nodes ORDER BY id');
  const latestStmt = db.prepare(`
    SELECT ts, t, dew, p_raw, p_sea, rh, pm25, pm10, cpm
    FROM readings WHERE node_id = ? ORDER BY ts DESC LIMIT 1
  `);
  const latestDailyStmt = db.prepare(
    'SELECT date FROM daily WHERE node_id = ? ORDER BY date DESC LIMIT 1'
  );

  let changed = false;
  let failedDelivery = 0;

  try {
    for (const rule of rules) {
      if (!rule?.id || !rule?.type) continue;

      // Обхват на правилото: конкретна станция, списък или всички станции.
      let targetIds;
      const stationFilter = rule.station != null ? String(rule.station) : null;
      if (stationFilter && stationFilter !== '*') {
        if (!nodeStmt.get(stationFilter)) {
          log(`правило ${rule.id}: станция ${stationFilter} не съществува в базата`);
          continue;
        }
        targetIds = [stationFilter];
      } else if (Array.isArray(rule.stations) && rule.stations.length) {
        targetIds = rule.stations.map(String).filter((id) => nodeStmt.get(id));
      } else {
        targetIds = allNodeIdsStmt.all().map((r) => r.id);
      }

      const cooldownMs =
        rule.cooldownMin != null
          ? Math.max(0, Number(rule.cooldownMin) || 0) * 60_000
          : defaultCooldown;
      const repeatMs =
        rule.repeatMin != null
          ? Math.max(0, Number(rule.repeatMin) || 0) * 60_000
          : defaultRepeat;
      const baseNotifyRecovery = rule.notifyRecovery ?? defaultRecovery;
      const maxOfflineDays = Math.max(
        1,
        Number(rule.maxOfflineDays ?? defaultMaxOfflineDays) || defaultMaxOfflineDays
      );

      let col = null;
      let dailyCol = null;
      let threshold = null;
      let curDailyStmt = null;
      let prevDailyStmt = null;
      let stuckRowsStmt = null;
      let windowMin = 60;
      let minSamples = 8;
      let minSpanMin = 45;

      if (rule.type === 'threshold') {
        col = METRIC_COLS[rule.metric];
        threshold = Number(rule.value);
        if (!col) {
          log(`правило ${rule.id}: неизвестна метрика ${rule.metric}`);
          continue;
        }
        if (!Number.isFinite(threshold) || !['>', '>=', '<', '<='].includes(rule.op)) {
          log(`правило ${rule.id}: невалиден праг/оператор (${rule.op} ${rule.value})`);
          continue;
        }
      } else if (rule.type === 'record') {
        dailyCol = DAILY_COLS[rule.metric];
        if (!dailyCol || !['high', 'low'].includes(rule.dir)) {
          log(`правило ${rule.id}: неподдържани metric/dir за record`);
          continue;
        }
        curDailyStmt = db.prepare(
          `SELECT ${dailyCol} AS v FROM daily WHERE node_id = ? AND date = ?`
        );
        prevDailyStmt = db.prepare(
          `SELECT ${dailyCol} AS v, date FROM daily
           WHERE node_id = ? AND substr(date, 6, 5) = ? AND date <> ? AND ${dailyCol} IS NOT NULL
           ORDER BY ${dailyCol} ${rule.dir === 'high' ? 'DESC' : 'ASC'} LIMIT 1`
        );
      } else if (rule.type === 'stuck') {
        col = METRIC_COLS[rule.metric];
        if (!col) {
          log(`правило ${rule.id}: неизвестна метрика ${rule.metric}`);
          continue;
        }
        windowMin = Math.max(5, Number(rule.windowMin) || 60);
        minSamples = Math.max(2, Number(rule.minSamples) || 8);
        minSpanMin = Math.max(5, Number(rule.minSpanMin) || Math.min(45, windowMin * 0.75));
        stuckRowsStmt = db.prepare(
          `SELECT ts, ${col} AS v FROM readings
           WHERE node_id = ? AND ts >= ? AND ts <= ? AND ${col} IS NOT NULL
           ORDER BY ts`
        );
      } else if (rule.type !== 'offline') {
        log(`правило ${rule.id}: неизвестен тип ${rule.type}`);
        continue;
      }

      for (const station of targetIds) {
        const nodeRow = nodeStmt.get(station);
        if (!nodeRow) continue;
        const name = nodeRow.name;
        const who = `${station} ${name}`;
        const stateKey = `${rule.id}:${station}`;

        let firing = false;
        let triggerText = '';
        let recoveryText = '';
        let today = null;
        let oncePerDay = false;
        let notifyRecovery = baseNotifyRecovery;
        let targetDate = null;

        if (rule.type === 'offline') {
          const latest = latestStmt.get(station);
          const lastTs = latest?.ts ?? null;
          const afterMin = Math.max(1, Number(rule.afterMin) || 15);
          const tooOld = lastTs != null && now - lastTs > maxOfflineDays * 86_400_000;
          if (lastTs == null || tooOld) {
            // Никога не е отчитала или е офлайн от много време → не спамим.
            firing = false;
            notifyRecovery = false;
          } else {
            firing = offlineFires(lastTs, now, afterMin);
          }
          const since = lastTs ? fmtTs(lastTs) : 'няма данни';
          triggerText = `🔴 ${who}: няма данни от ${afterMin} мин (последно: ${since})`;
          recoveryText = `✅ ${who}: отново онлайн`;
        } else if (rule.type === 'threshold') {
          const latest = latestStmt.get(station);
          const value = latest?.[col] ?? null;
          const stale =
            !latest || now - latest.ts > 60 * 60_000 || !plausibleLatest(latest);
          firing = !stale && thresholdFires(value, rule.op, threshold);
          if (stale) notifyRecovery = false;
          const unit = rule.metric === 't' || rule.metric === 'dew' ? '°C' : '';
          const label = METRIC_LABEL[rule.metric] ?? rule.metric;
          const valStr = value == null ? '—' : `${Number(value.toFixed(1))}${unit}`;
          triggerText = `⚠️ ${who}: ${label} = ${valStr} (праг ${rule.op} ${threshold}${unit})`;
          recoveryText = `✅ ${who}: ${label} = ${valStr} — в рамките на прага (${rule.op} ${threshold}${unit})`;
        } else if (rule.type === 'record') {
          const last = latestDailyStmt.get(station);
          if (!last?.date) continue;
          targetDate = last.date;
          today = targetDate;
          oncePerDay = true;
          notifyRecovery = false;
          const mmdd = targetDate.slice(5);
          const cur = curDailyStmt.get(station, targetDate)?.v;
          const prev = prevDailyStmt.get(station, mmdd, targetDate);
          if (cur != null && prev?.v != null) {
            firing = rule.dir === 'high' ? cur > prev.v : cur < prev.v;
            const label = METRIC_LABEL[rule.metric] ?? rule.metric;
            triggerText = `🏆 ${who}: нов ${rule.dir === 'high' ? 'максимум' : 'минимум'} за ${fmtDay(targetDate)} — ${label} ${cur} (предишен ${prev.v} от ${prev.date})`;
          }
        } else if (rule.type === 'stuck') {
          const latest = latestStmt.get(station);
          const rows = stuckRowsStmt.all(station, now - windowMin * 60_000, now);
          const fresh =
            rows.length > 0 &&
            now - rows[rows.length - 1].ts <= 15 * 60_000 &&
            plausibleLatest(latest);
          firing = fresh && stuckFires(rows, { minSamples, minSpanMs: minSpanMin * 60_000 });
          if (!fresh) notifyRecovery = false;
          const label = METRIC_LABEL[rule.metric] ?? rule.metric;
          const unit = rule.metric === 't' || rule.metric === 'dew' ? ' °C' : '';
          const lastVal = rows.length ? rows[rows.length - 1].v : null;
          const valStr = lastVal == null ? '—' : `${Number(lastVal.toFixed(1))}${unit}`;
          triggerText = `🧊 ${who}: заседнал сензор — ${label} = ${valStr} без промяна през последните ${windowMin} мин (${rows.length} записа)`;
          recoveryText = `✅ ${who}: ${label} отново се променя (${valStr})`;
        }

        const prevState = state[stateKey];
        // При record правило старият задействан запис за друга дата не бива да блокира новия ден.
        const effectivePrev =
          rule.type === 'record' && prevState && prevState.targetDate !== targetDate
            ? { ...prevState, firing: false }
            : prevState;
        const { mode, state: nextState } = nextAlertState(effectivePrev, {
          firing,
          now,
          cooldownMs,
          repeatMs,
          notifyRecovery,
          today,
          oncePerDay
        });
        if (rule.type === 'record') nextState.targetDate = targetDate;

        if (mode) {
          const text =
            mode === 'recovery'
              ? recoveryText
              : mode === 'repeat'
                ? `${triggerText} (все още)`
                : triggerText;
          const ok = await sendWebhook(text);
          if (ok) {
            state[stateKey] = nextState;
            changed = true;
            log(`${mode}: ${text}`);
          } else {
            failedDelivery++;
            state[stateKey] = {
              ...prevState,
              firing: prevState?.firing ?? false,
              _lastAttemptAt: now
            };
            log(`неуспешна доставка: ${text}`);
          }
        } else {
          const prevJson = JSON.stringify(prevState ?? null);
          const nextJson = JSON.stringify(nextState);
          if (prevJson !== nextJson) {
            state[stateKey] = nextState;
            changed = true;
          }
        }
      }
    }
  } finally {
    db.close();
  }

  if (changed) saveState(state);
  if (failedDelivery) process.exitCode = 1;
}

try {
  await main();
} catch (e) {
  console.error(`[${stamp()}] ГРЕШКА: ${e?.message ?? e}`);
  process.exitCode = 1;
}
