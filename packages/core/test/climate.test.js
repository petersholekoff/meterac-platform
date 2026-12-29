import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAqiYear, buildClimateHistory, pm25LevelKey } from '@meterac/core';

test('pm25LevelKey връща нивата на европейския AQI индекс', () => {
  assert.equal(pm25LevelKey(null), null);
  assert.equal(pm25LevelKey(5), 'good');
  assert.equal(pm25LevelKey(10), 'good');
  assert.equal(pm25LevelKey(10.1), 'fair');
  assert.equal(pm25LevelKey(25), 'moderate');
  assert.equal(pm25LevelKey(50), 'poor');
  assert.equal(pm25LevelKey(75), 'veryPoor');
  assert.equal(pm25LevelKey(75.1), 'extreme');
});

test('buildAqiYear изгражда пълен календар и статистика', () => {
  const res = buildAqiYear(2024, [
    { date: '2024-01-01', pm25: 5 },
    { date: '2024-01-02', pm25: 20 },
    { date: '2024-02-29', pm25: 80 },
    { date: '2024-12-31', pm25: null }
  ]);
  assert.equal(res.year, 2024);
  assert.equal(res.days.length, 366); // високосна
  const jan1 = res.days.find((d) => d.date === '2024-01-01');
  assert.deepEqual(jan1, { date: '2024-01-01', pm25: 5, level: 'good' });
  assert.equal(res.days.find((d) => d.date === '2024-01-03').pm25, null);
  assert.equal(res.days.find((d) => d.date === '2024-02-29').level, 'extreme');
  assert.equal(res.stats.days, 3);
  assert.equal(res.stats.mean, 35);
  assert.equal(res.stats.aboveWhoDaily, 2);
  assert.deepEqual(res.stats.max, { v: 80, date: '2024-02-29' });
  assert.equal(res.stats.byLevel.good, 1);
  assert.equal(res.stats.byLevel.fair, 1);
  assert.equal(res.stats.byLevel.extreme, 1);
});

test('buildClimateHistory смята месечни норми, норма за датата и рекорди', () => {
  const rows = [
    { date: '2020-12-23', t: 2, rh: 80, pm25: 20 },
    { date: '2020-12-27', t: 10, rh: 70, pm25: 30 },
    { date: '2021-12-27', t: -5, rh: 90, pm25: 10 },
    { date: '2021-06-15', t: 20, rh: 50, pm25: 5 },
    { date: '2022-07-01', t: 24, rh: 40, pm25: 8 },
    // текущата година/дата не бива да влиза в нормата/рекордите
    { date: '2022-12-27', t: 40, rh: 10, pm25: 100 }
  ];
  const res = buildClimateHistory(rows, '2022-12-27');
  assert.equal(res.today.date, '2022-12-27');
  // норма: 2020-12-23 (2), 2020-12-27 (10), 2021-12-27 (-5) → средно 2.333 → 2.3
  // (+ 2021-06-15 и 2022-07-01 са извън ±5 дни)
  assert.equal(res.today.normalT, 2.3);
  assert.equal(res.today.normalSamples, 3);
  assert.deepEqual(res.today.recordHigh, { t: 10, date: '2020-12-27' });
  assert.deepEqual(res.today.recordLow, { t: -5, date: '2021-12-27' });
  assert.equal(res.monthly[11].days, 4);
  assert.equal(res.monthly[11].t, 11.8);
  assert.equal(res.monthly[5].t, 20);
  assert.equal(res.monthly[6].t, 24);
  assert.equal(res.monthly[0].t, null);
  assert.deepEqual(res.years, { first: '2020-12-23', last: '2022-12-27', days: 6 });
});
