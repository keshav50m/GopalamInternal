import test from 'node:test';
import assert from 'node:assert/strict';
import { addGoldBalance } from '../src/lib/manager-gold.ts';
import { compareJobCardCompletion, type FilingEntry, validateJobCardKarat, FILING_ROWS_PER_SIDE, parseFilingRows, validDate, validateFilingEntry } from '../src/lib/manager-filing.ts';
const row = { fieldId: '012345678901234567890123', label: 'Weight (g)', given: '10.250', received: '' };
test('balance additions accumulate exactly and never replace the existing amount', () => {
  assert.equal(addGoldBalance('100.250', '20.125'), '120.375');
  assert.equal(addGoldBalance('0.1', '0.2'), '0.300');
  assert.equal(addGoldBalance('', '0.001'), '0.001');
  for (const value of ['0', '-1', '', 'NaN', '0.0001']) assert.equal(addGoldBalance('10', value), null);
  assert.equal(addGoldBalance('999999999.999', '0.001'), null);
});
test('record dates reject nonexistent days and malformed dates', () => {
  assert.equal(validDate('2026-11-29'), true);
  for (const value of ['2026-02-30', '2026-13-01', '29/11/2026', '', null]) assert.equal(validDate(value), false);
});
test('record given values now and received values later, including textual details', () => {
  assert.equal(validateFilingEntry({ date: '2026-11-29', values: [row] }), null);
  assert.equal(validateFilingEntry({ date: '2026-11-29', values: [{ ...row, received: '9.900' }] }), null);
  assert.equal(validateFilingEntry({ date: '2026-11-29', values: [{ ...row, given: '', received: '2 bangles' }] }), null);
});
test('reject duplicate fields, invalid values and empty records', () => {
  for (const values of [[], [row,row], [{...row,given:'',received:''}], [{...row,given:3}], [{...row,received:'x'.repeat(501)}], [{...row,fieldId:'bad'}]]) assert.ok(validateFilingEntry({ date:'2026-11-29', values }));
});
test('given and received dates are independent and required for populated sides', () => {
  const values = [{...row,givenSelected:true,receivedSelected:false}];
  assert.equal(validateFilingEntry({givenDate:'2026-11-28',receivedDate:'',values}),null);
  assert.ok(validateFilingEntry({givenDate:'',receivedDate:'',values}));
  assert.ok(validateFilingEntry({givenDate:'2026-11-28',receivedDate:'',values:[{...row,received:'9'}]}));
  assert.equal(validateFilingEntry({givenDate:'2026-11-28',receivedDate:'2026-11-29',values:[{...row,received:'9'}]}),null);
  assert.equal(validateFilingEntry({givenDate:'',receivedDate:'2026-11-29',values:[{...row,given:'',received:'2 pieces'}]}),null);
  assert.ok(validateFilingEntry({givenDate:'2026-11-28',receivedDate:'',values:[{...row,givenSelected:false}]}));
});

test('parse multiple field names and values on a single job card without dates', () => {
  assert.deepEqual(parseFilingRows([
    { side: 'given', fieldName: ' Issue    wt ', value: ' 12.025 ' },
    { side: 'given', fieldName: 'Accessories', value: ' 2 hooks ' },
    { side: 'received', fieldName: 'ISSUE WT', value: ' 12.000 ' },
    { side: 'received', fieldName: 'Scrape', value: '0.025' },
    { side: 'received', fieldName: '', value: ' ' },
  ]), { rows: [
    { side: 'given', fieldName: 'Issue wt', value: '12.025' },
    { side: 'given', fieldName: 'Accessories', value: '2 hooks' },
    { side: 'received', fieldName: 'ISSUE WT', value: '12.000' },
    { side: 'received', fieldName: 'Scrape', value: '0.025' },
  ] });
});

test('reject equivalent field names on one side and incomplete rows', () => {
  const valid = { side: 'given', fieldName: 'Issue wt', value: '12.025' };
  for (const invalid of [
    { ...valid, fieldName: '  ISSUE   WT ' },
    { ...valid, fieldName: '', value: '2' },
    { ...valid, fieldName: 'Scrape', value: '' },
    { ...valid, fieldName: 'Scrape', side: 'polish' },
    { ...valid, fieldName: 'x'.repeat(81) },
    { ...valid, fieldName: 'Scrape', value: 'x'.repeat(501) },
  ]) {
    assert.ok('error' in parseFilingRows([valid, invalid]));
  }
});

test('limit filing fields per side while allowing rows on both sides', () => {
  const rows = Array.from({ length: FILING_ROWS_PER_SIDE }, (_, index) => ({
    fieldName: `Field ${index}`, value: String(index), side: 'given',
  }));
  assert.ok('rows' in parseFilingRows([...rows, ...rows.map(row => ({ ...row, side: 'received' }))]));
  assert.ok('error' in parseFilingRows([...rows, { fieldName: 'Extra', value: '1', side: 'given' }]));
});

test('saving a job card requires exactly one supported karat', () => {
  assert.equal(validateJobCardKarat([9]), null);
  assert.equal(validateJobCardKarat([22]), null);
  assert.equal(validateJobCardKarat([14]), null);
  assert.equal(validateJobCardKarat([18]), null);
  for (const value of [undefined, null, [], [14,18], [14,14], [18,18], [10], ["14"], "18"]) {
    assert.ok(validateJobCardKarat(value));
  }
});

test('completed job cards sort after unchecked cards and can return to active order', () => {
 const a={id:'a',completed:true} as FilingEntry, b={id:'b',completed:false} as FilingEntry;
 assert.deepEqual([a,b].sort(compareJobCardCompletion).map(card=>card.id),['b','a']);
 a.completed=false;
 assert.equal(compareJobCardCompletion(a,b),0);
 assert.equal(compareJobCardCompletion({id:'old'} as FilingEntry,b),0);
});
