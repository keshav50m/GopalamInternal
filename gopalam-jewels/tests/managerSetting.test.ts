import test from 'node:test';
import assert from 'node:assert/strict';
import { blankSettingSide, blankSettingItem, parseSettingCard, settingItems } from '../src/lib/manager-setting.ts';
const card = () => ({ items: [{ given: { ...blankSettingSide(), item:'Ring', sku:{name:'RG-1',count:'2'}, count:'2', grossWeight:'12.500', colorStones:[{weight:'.25',pieces:'3',barcode:'00123'},{weight:'0.125',pieces:'2',barcode:'CS-02'}], diamonds:[{weight:'.1',pieces:'4',barcode:'DI-01'}] }, received:blankSettingSide() }], karats:[18] });
test('multiple items preserve their own materials, barcodes and given/received details', () => {
  const value = card(); value.items[0].received.scrap = '.025';
  value.items.push({...blankSettingItem(),given:{...blankSettingSide(),item:'Pendant',grossWeight:'3.5'}});
  const result = parseSettingCard(value);
  assert.ok('data' in result);
  if ('data' in result) {
    assert.equal(result.data.items.length,2);
    assert.equal(result.data.items[0].given.colorStones[0].barcode,'00123');
    assert.deepEqual(result.data.items[0].given.sku,{name:'RG-1',count:'2'});
    assert.equal(result.data.items[0].received.scrap,'.025');
    assert.equal(result.data.items[0].given.diamonds[0].barcode,'DI-01');
    assert.equal(result.data.items[1].given.item,'Pendant');
    assert.equal(result.data.items[1].given.grossWeight,'3.5');
  }
});
test('legacy single-item cards and material rows without barcodes normalize safely', () => {
  const legacy = {...card().items[0],karats:[14]};
  const material = {weight: legacy.given.diamonds[0].weight, pieces: legacy.given.diamonds[0].pieces};
  const result = parseSettingCard({...legacy,given:{...legacy.given,diamonds:[material]}});
  assert.ok('data' in result);
  if ('data' in result) assert.equal(result.data.items[0].given.diamonds[0].barcode,'');
  assert.equal(settingItems(legacy)[0].given.item,'Ring');
});
test('blank extra items are omitted, but barcode-only rows are retained', () => {
  const value = card(); value.items.push(blankSettingItem());
  value.items[0].received.diamonds=[{weight:'',pieces:'',barcode:'0001'}];
  const result = parseSettingCard(value);
  assert.ok('data' in result);
  if ('data' in result) { assert.equal(result.data.items.length,1); assert.equal(result.data.items[0].received.diamonds[0].barcode,'0001'); }
});
test('setting rejects invalid purity, negative weights, fractional counts and given scrap', () => {
  for (const karats of [[],[14,18],[22]]) assert.ok('error' in parseSettingCard({...card(),karats}));
  for (const given of [{...card().items[0].given,count:'1.5'},{...card().items[0].given,grossWeight:'-1'},{...card().items[0].given,scrap:'1'},{...card().items[0].given,diamonds:[{weight:'text',pieces:'2',barcode:''}]}]) assert.ok('error' in parseSettingCard({...card(),items:[{given,received:blankSettingSide()}]}));
  assert.ok('error' in parseSettingCard({items:[blankSettingItem()],karats:[14]}));
  assert.ok('error' in parseSettingCard({...card(),items:[]}));
  assert.ok('error' in parseSettingCard({...card(),items:Array.from({length:101},blankSettingItem)}));
});
