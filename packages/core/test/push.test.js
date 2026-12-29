import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadOrCreateVapid, readVapid } from '@meterac/core';

test('loadOrCreateVapid генерира ключове веднъж и ги преизползва', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-vapid-'));
  assert.equal(readVapid(dir), null);
  const v1 = loadOrCreateVapid(dir);
  assert.ok(v1.publicKey.length > 40 && v1.privateKey.length > 20);
  const v2 = loadOrCreateVapid(dir);
  assert.deepEqual(v2, v1);
  assert.deepEqual(readVapid(dir), v1);
  fs.rmSync(dir, { recursive: true, force: true });
});
