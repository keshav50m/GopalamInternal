import test from 'node:test';
import assert from 'node:assert/strict';
import { settingPostingItems, updateReceiptPosting, pendingSettingCount, settingCardCompleted, settingItemsInDisplayOrder, blankSettingSide, blankSettingItem, parseSettingCard, settingItems, hasReceivedDetails, postedTotals, sumWeights } from '../src/lib/manager-setting.ts';
const card = () => ({ items: [{ sentToAfterSettingPolish: false, given: { ...blankSettingSide(), item:'Ring', sku:{name:'RG-1',count:'2'}, count:'2', grossWeight:'12.500', colorStones:[{weight:'.25',pieces:'3',barcode:'00123'},{weight:'0.125',pieces:'2',barcode:'CS-02'}], diamonds:[{weight:'.1',pieces:'4',barcode:'DI-01'}] }, received:blankSettingSide() }], karats:[18] });
test('Received SKU count survives normalization and edits without changing weight totals', () => {
  const value = card();
  value.items[0].received.sku.count = ' 5 ';
  value.items[0].received.grossWeight = '12.750';
  const parsed = parseSettingCard(value);
  assert.ok('data' in parsed);
  if (!('data' in parsed)) return;
  const totals = postedTotals(parsed.data.items);
  assert.equal(parsed.data.items[0].received.sku.count, '5');
  const items = settingItems(parsed.data);
  items[0].received.sku.count = '0';
  const edited = parseSettingCard({ ...parsed.data, items });
  assert.ok('data' in edited);
  if ('data' in edited) {
    assert.equal(edited.data.items[0].received.sku.count, '0');
    assert.deepEqual(postedTotals(edited.data.items), { ...totals, skuCount: 0 });
  }
  for (const count of ['-1', '1.5', 'count', '1000000000']) {
    items[0].received.sku.count = count;
    assert.ok('error' in parseSettingCard({ ...parsed.data, items }));
  }
});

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
  for (const karats of [[],[14,18],[10]]) assert.ok('error' in parseSettingCard({...card(),karats}));
  for (const given of [{...card().items[0].given,count:'1.5'},{...card().items[0].given,grossWeight:'-1'},{...card().items[0].given,scrap:'1'},{...card().items[0].given,diamonds:[{weight:'text',pieces:'2',barcode:''}]}]) assert.ok('error' in parseSettingCard({...card(),items:[{given,received:blankSettingSide()}]}));
  assert.ok('error' in parseSettingCard({items:[blankSettingItem()],karats:[14]}));
  assert.ok('error' in parseSettingCard({...card(),items:[]}));
  assert.ok('error' in parseSettingCard({...card(),items:Array.from({length:101},blankSettingItem)}));
});

test('each item saves an independent explicit polish transfer checkbox and purity', () => {
  const value = card();
  value.items[0].sentToAfterSettingPolish = true;
  value.items.push({...blankSettingItem(),given:{...blankSettingSide(),item:'Pendant'}});
  const saved = parseSettingCard(value);
  assert.ok('data' in saved);
  if ('data' in saved) {
    assert.deepEqual(saved.data.items.map(item=>item.sentToAfterSettingPolish),[true,false]);
    assert.deepEqual(saved.data.karats,[18]);
    const unchecked = parseSettingCard({...saved.data,karats:[14],items:saved.data.items.map(item=>({...item,sentToAfterSettingPolish:false}))});
    assert.ok('data' in unchecked);
    if ('data' in unchecked) { assert.equal(unchecked.data.items[0].sentToAfterSettingPolish,false); assert.deepEqual(unchecked.data.karats,[14]); }
  }
  for (const sentToAfterSettingPolish of ['true',1,null]) assert.ok('error' in parseSettingCard({...value,items:[{...value.items[0],sentToAfterSettingPolish}]}));
  assert.ok('error' in parseSettingCard({karats:[14],items:[{...blankSettingItem(),sentToAfterSettingPolish:true}]}));
});

test('legacy checkbox defaults to false and removed UI fields remain stored through edits', () => {
  const value = card();
  value.items[0].received.item='Legacy return';
  value.items[0].received.sku={name:'OLD-01',count:'2'};
  value.items[0].received.count='2';
  const legacy = {given:value.items[0].given,received:value.items[0].received,karats:[14]};
  const normalized = settingItems(legacy);
  assert.equal(normalized[0].sentToAfterSettingPolish,false);
  const result = parseSettingCard({...legacy,items:normalized});
  assert.ok('data' in result);
  if ('data' in result) {
    assert.equal(result.data.items[0].given.count,'2');
    assert.equal(result.data.items[0].received.item,'Legacy return');
    assert.deepEqual(result.data.items[0].received.sku,{name:'OLD-01',count:'2'});
    assert.equal(result.data.items[0].received.count,'2');
  }
});


test('polish eligibility needs received details and item identity survives edits', () => {
  const item = blankSettingItem();
  item.given.item = 'Ring';
  assert.equal(hasReceivedDetails(item), false);
  item.received.grossWeight = '0';
  assert.equal(hasReceivedDetails(item), true);
  item.received.grossWeight = '';
  item.received.diamonds[0].weight = '.005';
  assert.equal(hasReceivedDetails(item), true);
  const parsed = parseSettingCard({items:[item],karats:[14]});
  assert.ok('data' in parsed);
  if ('data' in parsed) assert.equal(parsed.data.items[0].itemId,item.itemId);
  assert.ok('error' in parseSettingCard({items:[item,item],karats:[14]}));
});


test('polish totals subtract returned stones per item while gross remains Received gross weight', () => {
  const first = blankSettingItem(), second = blankSettingItem();
  first.given.grossWeight = '99';
  first.given.colorStones = [{weight:'.5',pieces:'1',barcode:'G1'},{weight:'.000002',pieces:'1',barcode:'G2'}];
  first.given.diamonds[0].weight = '1.25';
  first.received.grossWeight = '.970';
  first.received.colorStones = [{weight:'.17',pieces:'1',barcode:'0001'},{weight:'.000001',pieces:'10',barcode:'C2'}];
  first.received.diamonds = [{weight:'.014',pieces:'4',barcode:'D87'}];
  first.received.scrap = '5';
  second.given.colorStones[0].weight = '.4';
  second.given.diamonds[0].weight = '1.1';
  second.received.grossWeight = '2.1';
  second.received.colorStones = [{weight:'.2',pieces:'99',barcode:'C3'}];
  second.received.diamonds = [{weight:'.95',pieces:'65',barcode:'D48'},{weight:'.000009',pieces:'1',barcode:'D2'}];
  assert.deepEqual(postedTotals([first,second]), {itemCount:2,skuCount:0,grossWeight:'3.07',colorStoneWeight:'0.530001',diamondWeight:'1.385991'});
});

test('blank or zero returned weights retain Given stones and precision survives many rows', () => {
  const item = blankSettingItem();
  item.given.colorStones[0].weight = '.17';
  item.given.diamonds[0].weight = '.014';
  assert.deepEqual(postedTotals([item]), {itemCount:1,skuCount:0,grossWeight:'0',colorStoneWeight:'0.17',diamondWeight:'0.014'});
  item.received.diamonds[0] = {weight:'0',pieces:'4',barcode:'D87'};
  assert.equal(postedTotals([item]).diamondWeight, '0.014');
  assert.equal(sumWeights(Array.from({length:1000},()=>'.000001')), '0.001');
});


test('material name and size survive save, normalization and edits on both sides', () => {
  const item = blankSettingItem();
  for (const side of ['given','received'] as const) {
    for (const group of ['colorStones','diamonds'] as const) {
      item[side][group] = [{weight:'.125',pieces:'4',barcode:'000123',name:'  Ruby  ',size:'  3 x 4 mm  '}];
    }
  }
  const parsed = parseSettingCard({items:[item],karats:[14]});
  assert.ok('data' in parsed);
  if ('data' in parsed) {
    const normalized = settingItems(parsed.data);
    const edited = parseSettingCard({...parsed.data,items:normalized});
    assert.ok('data' in edited);
    if ('data' in edited) for (const side of ['given','received'] as const) {
      for (const group of ['colorStones','diamonds'] as const) {
        assert.deepEqual(edited.data.items[0][side][group][0], {weight:'.125',pieces:'4',barcode:'000123',name:'Ruby',size:'3 x 4 mm'});
      }
    }
    assert.equal(postedTotals(parsed.data.items).diamondWeight,'0');
  }
});

test('old materials load with blank name and size; name-only and size-only rows are retained', () => {
  const legacy = card();
  const normalized = settingItems(legacy);
  assert.equal(normalized[0].given.colorStones[0].name,'');
  assert.equal(normalized[0].given.diamonds[0].size,'');
  const item = blankSettingItem();
  item.received.colorStones[0].name='Emerald';
  item.received.diamonds[0].size='1.2 mm';
  const parsed = parseSettingCard({items:[item],karats:[18]});
  assert.ok('data' in parsed);
  if ('data' in parsed) {
    assert.equal(parsed.data.items[0].received.colorStones[0].name,'Emerald');
    assert.equal(parsed.data.items[0].received.diamonds[0].size,'1.2 mm');
    assert.equal(hasReceivedDetails(parsed.data.items[0]),true);
    assert.equal(postedTotals(parsed.data.items).diamondWeight,'0');
  }
});

test('material name and size reject invalid types and excessive lengths', () => {
  for (const attributes of [{name:1},{size:12},{name:'x'.repeat(121)},{size:'x'.repeat(41)}]) {
    const item = blankSettingItem();
    item.given.item='Ring';
    Object.assign(item.given.diamonds[0],attributes);
    assert.ok('error' in parseSettingCard({items:[item],karats:[14]}));
  }
});


test('stone types and missing returns are independent for each item; negative differences remain exact', () => {
  const first = blankSettingItem(), second = blankSettingItem();
  first.given.colorStones[0].weight='.17';
  first.given.diamonds[0].weight='.95';
  first.received.colorStones[0].weight='.02';
  second.given.colorStones[0].weight='.3';
  second.given.diamonds[0].weight='.01';
  second.received.diamonds[0].weight='.001';
  assert.deepEqual(postedTotals([first,second]), {itemCount:2,skuCount:0,grossWeight:'0',colorStoneWeight:'0.45',diamondWeight:'0.959'});
  first.received.diamonds[0].weight='.950001';
  assert.equal(postedTotals([first]).diamondWeight,'-0.000001');
  assert.equal(sumWeights(['-0.000001','.000002']), '0.000001');
});

test('all four manufacturing purities save independently', () => {
  for (const karat of [9,14,18,22]) {
    const result = parseSettingCard({...card(),karats:[karat]});
    assert.ok('data' in result);
    if ('data' in result) assert.deepEqual(result.data.karats,[karat]);
  }
});

test('Items sent sums selected Received SKU counts without falling back to Given', () => {
 const a=blankSettingItem(), b=blankSettingItem();
 a.given.sku.count='5'; a.received.sku.count='4';
 b.given.sku.count='9'; b.received.sku.count='3';
 assert.equal(postedTotals([a,b]).skuCount,7);
 assert.equal(postedTotals([a]).skuCount,4);
 assert.equal(postedTotals([a,b]).itemCount,2);
 b.received.sku.count=''; assert.equal(postedTotals([b]).skuCount,0);
 b.received.sku.count='0'; assert.equal(postedTotals([b]).skuCount,0);
});

test('completion persists through edits, is reversible and never changes polish totals', () => {
 const a=blankSettingItem(), b=blankSettingItem();
 a.given.item='Ring'; b.given.item='Chain';
 const baseline=postedTotals([a,b]);
 a.completed=true;
 const parsed=parseSettingCard({items:[a,b],karats:[14]});
 assert.ok('data' in parsed);
 if ('data' in parsed) {
   assert.equal(settingItems(parsed.data)[0].completed,true);
   assert.deepEqual(postedTotals(parsed.data.items),baseline);
   assert.equal(settingCardCompleted(parsed.data),false);
   assert.deepEqual(settingItemsInDisplayOrder(parsed.data.items).map(row=>row.index),[1,0]);
   parsed.data.items[1].completed=true;
   assert.equal(settingCardCompleted(parsed.data),true);
   parsed.data.items[0].completed=false;
   assert.equal(settingCardCompleted(parsed.data),false);
 }
 assert.equal(settingCardCompleted({items:[]}),false);
 assert.ok('error' in parseSettingCard({items:[{...a,completed:'true'}],karats:[14]}));
});

test('partial receipts retain identities, explicit allocations and independent posting', () => {
 const item=blankSettingItem(); item.given.item='Ring'; item.given.sku.count='5';
 item.given.diamonds[0].weight='1'; item.received.sku.count='4'; item.received.grossWeight='4.110';
 item.allocatedColorStoneWeight='0'; item.allocatedDiamondWeight='.8';
 item.receipts=[{receiptId:'second-receipt',received:{...blankSettingSide(),sku:{name:'',count:'1'},grossWeight:'.964'},allocatedColorStoneWeight:'0',allocatedDiamondWeight:'.2',sentToAfterSettingPolish:false}];
 const parsed=parseSettingCard({items:[item],karats:[14]}); assert.ok('data' in parsed);
 if (!('data' in parsed)) return;
 const saved=settingItems(parsed.data)[0]; assert.equal(pendingSettingCount(saved),0);
 const receipts=settingPostingItems(parsed.data); assert.equal(receipts.length,2);
 assert.equal(postedTotals([receipts[0]]).skuCount,4); assert.equal(postedTotals([receipts[1]]).skuCount,1);
 assert.equal(postedTotals(receipts).diamondWeight,'1'); assert.equal(postedTotals(receipts).grossWeight,'5.074');
 const link={id:'123456789012345678901234',workerId:'123456789012345678901235',code:'POL-AS-000001'};
 const posted=updateReceiptPosting(parsed.data.items,['second-receipt'],link,{at:'2026-12-03T00:00:00Z',by:'actor'});
 assert.equal(posted[0].sentToAfterSettingPolish,false); assert.equal(posted[0].receipts![0].postPolishCardId,link.id);
 assert.equal(posted[0].receipts![0].postedBy,'actor');
 assert.equal(pendingSettingCount({...saved,receipts:[]}),1);
 for (const invalid of [ {...item,receipts:[{...item.receipts[0],receiptId:item.itemId!}]}, {...item,receipts:[{...item.receipts[0],received:{...item.receipts[0].received,sku:{name:'',count:'2'}}}]}, {...item,allocatedDiamondWeight:'1'}, {...item,allocatedDiamondWeight:''} ]) assert.ok('error' in parseSettingCard({items:[invalid],karats:[14]}));
});

test('SKU blocks use their own Received material weights directly without allocation inputs', () => {
 const item=blankSettingItem(); item.given.item='Ring'; item.given.sku.count='5'; item.given.diamonds[0].weight='9';
 item.receivedWeightMode=true; item.received.sku.count='4'; item.received.grossWeight='4.110'; item.received.diamonds[0].weight='.8';
 item.receipts=[{receiptId:'sku-two',received:{...blankSettingSide(),sku:{name:'',count:'1'},grossWeight:'.964',diamonds:[{weight:'.12',pieces:'1',barcode:'D',name:'',size:''}]},allocatedColorStoneWeight:'',allocatedDiamondWeight:'',sentToAfterSettingPolish:false}];
 const result=parseSettingCard({items:[item],karats:[14]}); assert.ok('data' in result);
 if ('data' in result) {
  const blocks=settingPostingItems(result.data);
  assert.equal(postedTotals([blocks[0]]).diamondWeight,'0.8');
  assert.equal(postedTotals([blocks[1]]).diamondWeight,'0.12');
  assert.equal(postedTotals(blocks).diamondWeight,'0.92');
  assert.equal(pendingSettingCount(result.data.items[0]),0);
 }
});

test('item image survives normalization, editing and posting without changing totals', () => {
  const value = card();
  const imageId = '12345678-1234-1234-1234-123456789abc';
  const parsed = parseSettingCard({ ...value, items: value.items.map(item => ({ ...item, imageId })) });
  assert.ok('data' in parsed);
  if (!('data' in parsed)) return;
  assert.equal(settingItems(parsed.data)[0].imageId, imageId);
  assert.equal(settingPostingItems(parsed.data)[0].imageId, imageId);
  assert.deepEqual(postedTotals(parsed.data.items), postedTotals(value.items));
  assert.ok('error' in parseSettingCard({ ...value, items: value.items.map(item => ({ ...item, imageId: '../other' })) }));
  const removed = parseSettingCard({ ...parsed.data, items: parsed.data.items.map(item => ({ ...item, imageId: undefined })) });
  assert.ok('data' in removed && removed.data.items[0].imageId === undefined);
});
