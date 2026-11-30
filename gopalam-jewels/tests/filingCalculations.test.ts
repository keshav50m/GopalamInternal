import test from 'node:test';
import assert from 'node:assert/strict';
import { filingTotals, type CalculationRow } from '../src/lib/filing-calculations.ts';
test('totals include every weight and exclude Pieces on both sides', () => {
  const rows: CalculationRow[] = [
    {side:'given',fieldName:'Pieces',value:'999'},
    {side:'given',fieldName:'Casting',value:'10'},
    {side:'given',fieldName:'Taka',value:'.300'},
    {side:'given',fieldName:'Dandi',value:'.850'},
    {side:'given',fieldName:'Tar',value:'1gm'},
    {side:'received',fieldName:'pieces',value:'4'},
    {side:'received',fieldName:'Casting',value:'12'},
  ];
  const totals = filingTotals(rows);
  assert.equal(totals.given,12.15);
  assert.equal(totals.received,12);
  assert.equal(totals.wastage,.15);
  assert.equal(totals.percent,1.25);
  assert.equal(filingTotals(rows.slice(0,5)).percent,null);
});
test('invalid weights do not produce misleading totals', () => {
  assert.equal(filingTotals([{side:'given',fieldName:'Tar',value:'abc'}]).given,null);
  assert.equal(filingTotals([{side:'given',fieldName:'Tar',value:''}]).given,0);
});
