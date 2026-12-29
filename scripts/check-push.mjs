#!/usr/bin/env node
/**
 * Web Push известия за наблюдаваните станции (таблица push_subscriptions).
 *
 * Чете абонаментите от базата, взима актуалното състояние на станциите от локалното
 * API (/api/nodes — същите флагове като в приложението) и праща push при нов проблем:
 * офлайн станция, съмнителни данни или PM2.5 в „лоша“ категория или по-зле.
 *
 * Env:
 *   METERAC_DB         път до базата (по подразбиране data/meterac.db)
 *   METERAC_API_URL    адрес на API-то (по подразбиране http://127.0.0.1:$PORT)
 *   PORT               порт на API-то (по подразбиране 8787)
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  defaultDbPath,
  AQI_LEVELS,
  pm25LevelKey,
  readVapid,
  configureWebPush
} from '@meterac/core';

const dbPath = process.env.METERAC_DB || defaultDbPath;
const port = process.env.PORT ? Number(process.env.PORT) : 8787;
const apiUrl = process.env.METERAC_API_URL || `http://127.0.0.1:${port}`;
const OFFLINE_MS = 15 * 60_000;
const POOR_INDEX = 3; // 'poor' и по-зле

const BG_LEVEL = {
  good: 'Добро',
  fair: 'Задоволително',
  moderate: 'Умерено',
  poor: 'Лошо',
  veryPoor: 'Много лошо',
  extreme: 'Изключително лошо'
};
const EN_LEVEL = {
  good: 'Good',
  fair: 'Fair',
  moderate: 'Moderate',
  poor: 'Poor',
  veryPoor: 'Very poor',
  extreme: 'Extremely poor'
};

const stamp = () => new Date().toISOString();
const log = (msg) => console.log(`[${stamp()}] ${msg}`);

function issueText(lang, issue) {
  const bg = lang !== 'en';
  const { name, type, data } = issue;
  if (type === 'offline') {
    if (data.lastTs == null) return bg ? `${name}: няма записи в архива` : `${name}: no records in archive`;
    const mins = Math.max(1, Math.round((Date.now() - data.lastTs) / 60_000));
    return bg ? `${name}: няма данни от ${mins} мин` : `${name}: no data for ${mins} min`;
  }
  if (type === 'suspect') {
    return bg ? `${name}: съмнителни данни` : `${name}: suspicious data`;
  }
  if (type === 'pm25') {
    const names = bg ? BG_LEVEL : EN_LEVEL;
    const v = Math.round(data.pm25);
    return bg
      ? `${name}: PM2.5 ${v} µg/m³ — ${names[data.level] ?? data.level}`
      : `${name}: PM2.5 ${v} µg/m³ — ${names[data.level] ?? data.level}`;
  }
  return name;
}

async function main() {
  if (!fs.existsSync(dbPath)) throw new Error(`няма база на ${dbPath}`);
  const vapid = readVapid(path.dirname(dbPath));
  if (!vapid) {
    log('няма data/push.json (VAPID) — API-то още не е стартирано; пропускам');
    return;
  }
  const webpush = configureWebPush(vapid);

  const res = await fetch(`${apiUrl}/api/nodes`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`API /api/nodes → HTTP ${res.status}`);
  const nodes = await res.json();
  const byId = new Map(nodes.map((n) => [n.id, n]));

  const db = new Database(dbPath);
  db.pragma('busy_timeout = 15000');
  const subs = db.prepare('SELECT * FROM push_subscriptions').all();
  const updateStmt = db.prepare('UPDATE push_subscriptions SET state = ?, updated_at = ? WHERE endpoint = ?');
  const deleteStmt = db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?');

  let sent = 0;
  let removed = 0;
  const now = Date.now();

  try {
    for (const sub of subs) {
      let stations = [];
      let prevKeys = [];
      try {
        stations = JSON.parse(sub.stations) || [];
      } catch {
        stations = [];
      }
      try {
        const st = JSON.parse(sub.state) || {};
        prevKeys = Array.isArray(st.keys) ? st.keys : [];
      } catch {
        prevKeys = [];
      }
      if (!Array.isArray(stations)) stations = [];
      const lang = sub.lang === 'en' ? 'en' : 'bg';

      const issues = [];
      for (const id of stations) {
        const n = byId.get(id);
        if (!n) continue;
        const name = `${n.id} ${n.name}`;
        if (n.active !== 1) {
          issues.push({
            key: `${id}:offline`,
            nodeId: id,
            type: 'offline',
            name,
            data: { lastTs: n.last_ts ?? null }
          });
          // Офлайн станцията не праща допълнителни аларми от стари стойности.
          continue;
        }
        if (n.suspect === 1) {
          issues.push({ key: `${id}:suspect`, nodeId: id, type: 'suspect', name, data: {} });
        }
        const lvl = pm25LevelKey(n.pm25);
        if (lvl && AQI_LEVELS.indexOf(lvl) >= POOR_INDEX) {
          issues.push({
            key: `${id}:pm25:${lvl}`,
            nodeId: id,
            type: 'pm25',
            name,
            data: { pm25: n.pm25, level: lvl }
          });
        }
      }

      const prevSet = new Set(prevKeys);
      const fresh = issues.filter((i) => !prevSet.has(i.key));
      const failedKeys = new Set();
      let dead = false;
      for (const issue of fresh) {
        const payload = {
          title: 'MeterAC Platform',
          body: issueText(lang, issue),
          tag: issue.key,
          url: `/node/${encodeURIComponent(issue.nodeId)}`
        };
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify(payload),
            { timeout: 10_000 }
          );
          sent++;
        } catch (e) {
          const code = e?.statusCode;
          if (code === 404 || code === 410) {
            deleteStmt.run(sub.endpoint);
            removed++;
            dead = true;
            break;
          }
          // Временна грешка: ключът остава „нов“, за да се опита отново след 5 мин.
          failedKeys.add(issue.key);
          let target = 'абонамент';
          try {
            target = new URL(sub.endpoint).host;
          } catch {
            /* невалиден URL */
          }
          log(`push грешка (${code ?? e?.message ?? e}) за ${target}`);
        }
      }
      if (dead) continue;

      const nextKeys = issues.map((i) => i.key).filter((k) => !failedKeys.has(k));
      if (JSON.stringify(nextKeys) !== JSON.stringify(prevKeys)) {
        updateStmt.run(JSON.stringify({ keys: nextKeys }), now, sub.endpoint);
      }
    }
  } finally {
    db.close();
  }

  if (sent || removed) {
    log(`изпратени ${sent} push известия · премахнати ${removed} невалидни абонамента`);
  }
}

try {
  await main();
} catch (e) {
  console.error(`[${stamp()}] ГРЕШКА: ${e?.message ?? e}`);
  process.exitCode = 1;
}
