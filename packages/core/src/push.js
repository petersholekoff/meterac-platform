// Web Push (VAPID) помощни функции — споделени между API-то и scripts/check-push.mjs.
import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';

const DEFAULT_SUBJECT = process.env.METERAC_VAPID_SUBJECT || 'mailto:admin@meterac.local';

export function vapidPath(dataDir) {
  return path.join(dataDir, 'push.json');
}

export function readVapid(dataDir) {
  try {
    const j = JSON.parse(fs.readFileSync(vapidPath(dataDir), 'utf8'));
    if (j?.publicKey && j?.privateKey) {
      return {
        publicKey: j.publicKey,
        privateKey: j.privateKey,
        subject: j.subject || DEFAULT_SUBJECT
      };
    }
  } catch {
    /* няма файл или е невалиден */
  }
  return null;
}

/** Зарежда VAPID ключовете от data/push.json; при липса ги генерира и записва. */
export function loadOrCreateVapid(dataDir) {
  const existing = readVapid(dataDir);
  if (existing) return existing;
  const keys = webpush.generateVAPIDKeys();
  const rec = {
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    subject: DEFAULT_SUBJECT
  };
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(vapidPath(dataDir), JSON.stringify(rec, null, 2) + '\n', { mode: 0o600 });
  return rec;
}

export function configureWebPush(vapid) {
  webpush.setVapidDetails(
    vapid.subject || DEFAULT_SUBJECT,
    vapid.publicKey,
    vapid.privateKey
  );
  return webpush;
}
