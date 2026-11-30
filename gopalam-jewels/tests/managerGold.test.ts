import test from 'node:test';
import assert from 'node:assert/strict';
import { GOLD_STAGES, milligrams, formatGrams, validateGoldRecord, type GoldRecordInput } from '../src/lib/manager-gold.ts';
const record = (): GoldRecordInput => ({ reference: 'JOB-1', received: '20.000', stages: GOLD_STAGES.map(() => ({ workers: [] })) });
test('manual gram values preserve milligram precision and reject invalid inputs', () => {
  assert.equal(milligrams('0.001'), 1);
  assert.equal(formatGrams('12.34'), '12.340');
  assert.equal(formatGrams(''), '—');
  for (const value of ['-1', 'NaN', 'Infinity', '1.0001', '1e3', '', null, 3]) assert.equal(milligrams(value), null);
});
test('a record connects exactly four stages while allowing unfinished worker entries', () => {
  const value = record();
  assert.equal(validateGoldRecord(value), null);
  value.stages[0].workers.push({ id: 'worker-1', worker: 'Worker A', issued: '10', returned: '' });
  value.stages[0].workers.push({ id: 'worker-2', worker: 'Worker B', issued: '10', returned: '9.95' });
  assert.equal(validateGoldRecord(value), null);
  assert.ok(validateGoldRecord({ ...value, stages: value.stages.slice(1) }));
});
test('no deduction or stage-transfer rules are inferred', () => {
  const value = record();
  value.stages[2].workers.push({ id: 'worker-1', worker: 'Setter', issued: '10', returned: '12' });
  // Setting may introduce other material. Formula constraints are deliberately deferred.
  assert.equal(validateGoldRecord(value), null);
});
test('reject missing workers, malformed payloads, and returns without an issue', () => {
  for (const value of [null, {}, { ...record(), stages: [null, null, null, null] }]) assert.ok(validateGoldRecord(value));
  const value = record();
  value.stages[0].workers.push({ id: 'worker-1', worker: '', issued: '10', returned: '' });
  assert.ok(validateGoldRecord(value));
  value.stages[0].workers[0] = { id: 'worker-1', worker: 'Worker A', issued: '', returned: '5' };
  assert.ok(validateGoldRecord(value));
  value.stages[0].workers[0].issued = '10';
  value.stages[1].workers.push({ ...value.stages[0].workers[0] });
  assert.ok(validateGoldRecord(value));
});
