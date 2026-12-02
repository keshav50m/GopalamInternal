import test from 'node:test';
import assert from 'node:assert/strict';
import { formatWeight } from '../src/lib/manager-weight-format.ts';
test('weights show three decimals without rounding or losing trailing zeros', () => {
  for (const [value, expected] of [['.95','0.950'],['2.6259','2.625'],['4.110','4.110'],['-1.2349','-1.234'],['0','0.000'],['Ring','Ring']]) assert.equal(formatWeight(value), expected);
});
