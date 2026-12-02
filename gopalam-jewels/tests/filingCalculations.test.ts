import test from 'node:test';
import assert from 'node:assert/strict';
import { filingTotals, polishWeightBonus, type CalculationRow } from '../src/lib/filing-calculations.ts';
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

test('before-setting polish adds 1% only to received Item weight and recalculates wastage', () => {
  const rows: CalculationRow[] = [
    {side:'given',fieldName:'Item weight',value:'24.8'},
    {side:'received',fieldName:'Item weight',value:'4.866'},
    {side:'received',fieldName:'Pieces',value:'5'},
  ];
  const totals = filingTotals(rows, {prePolish:true});
  assert.equal(totals.given,24.8);
  assert.equal(totals.received,4.91466);
  assert.equal(totals.wastage,19.88534);
  assert.equal(totals.pending,19.88534);
  assert.equal(polishWeightBonus(rows[1].value),.04866);
  assert.equal(totals.percent,19.88534 / 4.91466 * 100);
  assert.equal(rows[1].value,'4.866');
  assert.equal(filingTotals(rows).received,4.866);
});

test('received adjustment excludes other fields and handles zero, empty and invalid weights', () => {
  const rows: CalculationRow[] = [
    {side:'received',fieldName:' Item  weight ',value:'10gm'},
    {side:'received',fieldName:'Scrap',value:'.2'},
  ];
  assert.equal(filingTotals(rows,{prePolish:true}).received,10.3);
  for (const value of ['', '0']) {
    const totals = filingTotals([{side:'received',fieldName:'Item weight',value}],{prePolish:true});
    assert.equal(totals.received,0);
    assert.equal(totals.percent,null);
  }
  const invalid = filingTotals([{side:'received',fieldName:'Item weight',value:'abc'}],{prePolish:true});
  assert.equal(invalid.received,null);
  assert.equal(invalid.wastage,null);
});

test('polish brackets show only the 1% amount with matching numeric handling', () => {
  assert.equal(polishWeightBonus('10gm'),.1);
  assert.equal(polishWeightBonus('.300'),.003);
  assert.equal(polishWeightBonus('0'),0);
  assert.equal(polishWeightBonus(''),0);
  assert.equal(polishWeightBonus('invalid'),null);
});
