import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  parseCurrent,
  parseMetadataCsv,
  parseDaily,
  parseGauge,
  parseRawFile,
  dewPoint,
  seaPressure,
  isPlausibleReading
} from '@meterac/core';

const CURRENT_HTML = `<html><body><table><tbody>
<tr style="background: #fff;">
<td><a href="/gs/nodes/N25/gauge.html">Troyan</a></td>
<td>✔ 120 s</td>
<td></td>
<td></td>
<td>399.3</td>
<td>12.2</td>
<td>0.1</td>
<td>11.0</td>
<td>13.4</td>
<td>5.8</td>
<td>0.2</td>
<td>966.4</td>
<td>-0.3</td>
<td>1013.5</td>
<td>-0.1</td>
<td>65</td>
<td>1</td>
<td>33</td>
<td>2</td>
<td>28</td>
<td>0</td>
<td>98.3</td>
</tr>
</tbody></table></body></html>`;

test('parseCurrent чете всички редове, дори с атрибути на <tr>', () => {
  const html = CURRENT_HTML.replace(
    '</tbody>',
    `<tr class="odd" style="background: #eee;">
<td><a href="/gs/nodes/N06/gauge.html">Sofia</a></td>
<td>✔ 60 s</td><td></td><td></td><td>550</td><td>18.4</td><td>0</td><td>15</td><td>20</td>
<td>7.1</td><td>0</td><td>940</td><td>0</td><td>1001</td><td>0</td><td>55</td><td>0</td>
<td>20</td><td>0</td><td>30</td><td>0</td><td>99.1</td>
</tr></tbody>`
  );
  const nodes = parseCurrent(html);
  assert.equal(nodes.length, 2);
  assert.equal(nodes[1].id, 'N06');
  assert.equal(nodes[1].name, 'Sofia');
  assert.equal(nodes[1].t, 18.4);
});

test('parseCurrent чете стойностите от таблицата', () => {
  const nodes = parseCurrent(CURRENT_HTML);
  assert.equal(nodes.length, 1);
  const n = nodes[0];
  assert.equal(n.id, 'N25');
  assert.equal(n.name, 'Troyan');
  assert.equal(n.online, true);
  assert.equal(n.statusText, '✔ 120 s');
  assert.equal(n.altitude, 399.3);
  assert.equal(n.t, 12.2);
  assert.equal(n.dew, 5.8);
  assert.equal(n.pRaw, 966.4);
  assert.equal(n.pSea, 1013.5);
  assert.equal(n.rh, 65);
  assert.equal(n.pm25, 33);
  assert.equal(n.cpm, 28);
  assert.equal(n.uptime30, 98.3);
});

test('parseMetadataCsv чете координати, височина и сензори', () => {
  const csv = `NodeID,Location,Altitude,Latitude,Longitude,Map_URL(kade.si),Height,Gauge_Info,Temperature,Pressure,Humidity,PM,Gamma,ReportingFrequency
N25,Troyan,399.3,42.8876,24.7121,https://kade.si/#map=19/1/2/0,5,node,MS8607,MS8607,MS8607,HPMA115S0-XXX,SMB-20,5`;
  const map = parseMetadataCsv(csv);
  assert.equal(map.size, 1);
  const m = map.get('N25');
  assert.equal(m.altitude, 399.3);
  assert.equal(m.lat, 42.8876);
  assert.equal(m.lon, 24.7121);
  assert.equal(m.sensors.pm, 'HPMA115S0-XXX');
  assert.equal(m.sensors.reportingFrequency, 5);
});

test('parseMetadataCsv пропуска тестовите станции (test_*)', () => {
  const csv = `NodeID,Location,Altitude,Latitude,Longitude,Map_URL(kade.si),Height,Gauge_Info,Temperature,Pressure,Humidity,PM,Gamma,ReportingFrequency
N25,Troyan,399.3,42.8876,24.7121,https://kade.si/#map=19/1/2/0,5,node,MS8607,MS8607,MS8607,HPMA115S0-XXX,SMB-20,5
N16,test_indoors,167.9,42.1375,24.7512,https://kade.si/#map=19/1/2/0,9,node,MS8607,MS8607,MS8607,HPMA115S0-XXX,SMB-20,5`;
  const map = parseMetadataCsv(csv);
  assert.equal(map.size, 1);
  assert.ok(map.has('N25'));
  assert.ok(!map.has('N16'));
});

test('parseDaily чете дневните агрегати и празните стойности', () => {
  const rows = parseDaily(
    '21.12.2026\t9.6\t969\t59\t42\t56\t26.1\n22.12.2026  1.0  970  80  -  5  -\n'
  );
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    date: '2026-12-21',
    t: 9.6,
    p: 969,
    rh: 59,
    pm25: 42,
    pm10: 56,
    cpm: 26.1
  });
  assert.equal(rows[1].pm25, null);
  assert.equal(rows[1].cpm, null);
});

test('parseGauge чете последната стойност', () => {
  const g = parseGauge('1797950089,13.6,7.8,995.3,1015.8,68,19,,30');
  assert.equal(g.ts, 1797950089000);
  assert.equal(g.t, 13.6);
  assert.equal(g.pm10, null);
  assert.equal(g.cpm, 30);
});

test('parseRawFile чете raw CSV и нормира радиацията', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-raw-'));
  const file = path.join(dir, 'raw.csv');
  fs.writeFileSync(
    file,
    'Signal [a.u.|%],PM2.5 [ug/m3],PM10 [ug/m3],P [hPa],T [deg C],RH [%],Gamma radiation [CPM 5 min],Unix time,Synchronization [s]\n' +
      '16,0067,0091,0977.1,+09.5,046,0132,1549548068\n' +
      '09,0152,0204,0977.0,+05.6,057,0126,1549548368,5\n'
  );
  const rows = [];
  const count = await parseRawFile(file, (r) => rows.push(r));
  fs.rmSync(dir, { recursive: true, force: true });

  assert.equal(count, 2);
  assert.equal(rows[0].ts, 1549548068000);
  assert.equal(rows[0].pm25, 67);
  assert.equal(rows[0].t, 9.5);
  assert.equal(rows[0].cpm, 26.4);
  assert.equal(rows[1].pm10, 204);
});

test('parseRawFile пропуска невалидни Unix времена (напр. 1970 г.)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meterac-raw-'));
  const file = path.join(dir, 'raw.csv');
  fs.writeFileSync(
    file,
    'Signal [a.u.|%],PM2.5 [ug/m3],PM10 [ug/m3],P [hPa],T [deg C],RH [%],Gamma radiation [CPM 5 min],Unix time,Synchronization [s]\n' +
      '16,0067,0091,0977.1,+09.5,046,0132,12\n' +
      '16,0067,0091,0977.1,+09.5,046,0132,1549548068\n'
  );
  const rows = [];
  const count = await parseRawFile(file, (r) => rows.push(r));
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(count, 1);
  assert.equal(rows[0].ts, 1549548068000);
});

test('dewPoint смята по формулата на meter.ac', () => {
  assert.ok(Math.abs(dewPoint(20, 50) - 9.2) < 0.2);
  assert.equal(dewPoint(20, 0), null);
  assert.equal(dewPoint(null, 50), null);
});

test('seaPressure приравнява към морското ниво', () => {
  const v = seaPressure(966.4, 399.3, 12.2);
  assert.ok(v > 1010 && v < 1016, `неочаквано налягане: ${v}`);
  assert.equal(seaPressure(null, 399.3, 12.2), null);
  assert.equal(seaPressure(966.4, null, 12.2), null);
});

test('isPlausibleReading отхвърля физически невъзможни стойности', () => {
  assert.equal(
    isPlausibleReading({ t: 12, rh: 50, pRaw: 966, pSea: 1013, pm25: 10, pm10: 20, cpm: 25 }),
    true
  );
  assert.equal(
    isPlausibleReading({ t: 41, rh: 0, pRaw: 1284, pSea: 1324, pm25: 0, pm10: null, cpm: 24 }),
    false
  );
  assert.equal(
    isPlausibleReading({ t: null, rh: null, pRaw: null, pSea: null, pm25: null, pm10: null, cpm: null }),
    true
  );
  // RH = 0 е практически невъзможна в атмосферата (сензорът връща 0 при грешка).
  assert.equal(
    isPlausibleReading({ t: 5.8, rh: 0, pRaw: 950, pSea: 1022, pm25: 52, pm10: null, cpm: 34 }),
    false
  );
  // Точката на оросяване също има физични граници.
  assert.equal(
    isPlausibleReading({ t: 20, dew: 70, rh: 50, pRaw: 1013, pSea: 1013, pm25: 10, pm10: null, cpm: 25 }),
    false
  );
  assert.equal(
    isPlausibleReading({ t: 20, dew: 8, rh: 50, pRaw: 1013, pSea: 1013, pm25: 10, pm10: null, cpm: 25 }),
    true
  );
});
