// Opt in with RUN_MANAGER_DB_TESTS=1 and MONGO_URI. Uses a disposable database only.
const test = require('node:test');
test('partial receipts post separately and preserve links, edits, deletion and Undo', {
    skip: process.env.RUN_MANAGER_DB_TESTS !== '1' || !process.env.MONGO_URI,
    timeout: 60000,
}, async () => {
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    const { createRequire } = require('node:module');
    const requireProject = createRequire(process.cwd() + '/package.json');
    const ts = requireProject('typescript');
    const { MongoClient, ObjectId } = requireProject('mongodb');
    const { NextRequest } = requireProject('next/server');
    const client = new MongoClient(process.env.MONGO_URI, { monitorCommands: true });
    const dbName = 'receipt_flow_' + Date.now();
    const db = client.db(dbName);
    const cache = new Map();
    const actor = new ObjectId();
    function load(name) { if (cache.has(name))
        return cache.get(name); if (name === '@/lib/manager-auth')
        return { requireAuthenticatedUser: async () => ({ user: { _id: actor }, response: null }) }; if (name === '@/lib/mongodb')
        return { __esModule: true, default: Promise.resolve({ db: () => db, withSession: callback => client.withSession(callback) }) }; const filename = path.join(process.cwd(), 'src', name.replace(/^@\//, '') + '.ts'); const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText; const compiledModule = { exports: {} }; cache.set(name, compiledModule.exports); new Function('require', 'module', 'exports', source)(dependency => dependency.startsWith('@/') ? load(dependency) : requireProject(dependency), compiledModule, compiledModule.exports); cache.set(name, compiledModule.exports); return compiledModule.exports; }
    try {
      await client.connect();
      const setting=load('@/app/api/manager/gold/workers/[id]/setting/route');
      const post=load('@/app/api/manager/gold/workers/[id]/setting/post/route');
      const polish=load('@/app/api/manager/gold/workers/[id]/post-polish/route');
      const {blankSettingItem,blankSettingSide,pendingSettingCount}=load('@/lib/manager-setting');
      const setter=new ObjectId(),target=new ObjectId();
      await db.collection('managerGoldWorkers').insertMany([{_id:setter,stage:'setting',name:'Setter'},{_id:target,stage:'polish',name:'Polisher'}]);
      async function call(route,worker,method,body,status=200){
        const response=await route[method](new NextRequest('http://localhost/test',{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),{params:Promise.resolve({id:String(worker)})});
        const result=await response.json();assert.equal(response.status,status,JSON.stringify(result));return result;
      }
      const item=blankSettingItem();item.given.item='Ring';item.given.sku.count='5';item.given.diamonds[0].weight='1';
      item.received.sku.count='4';item.received.grossWeight='4.110';
      let card=await call(setting,setter,'POST',{items:[item],karats:[14]},201);
      assert.ok(card.items[0].receiptCreatedAt);
      async function send(receiptId){const result=await call(post,setter,'POST',{workerId:String(target),selections:[{id:card.id,revision:card.revision,itemIds:[receiptId]}]},201);card=result.entries[0];return result.links[0];}
      const first=await send(item.itemId);
      assert.equal(pendingSettingCount(card.items[0]),1);
      card.items[0].allocatedColorStoneWeight='0';card.items[0].allocatedDiamondWeight='.8';card.items[0].receipts=[];
      card.items[0].receipts.push({receiptId:'receipt-two',received:{...blankSettingSide(),sku:{name:'',count:'1'},grossWeight:'.964'},allocatedColorStoneWeight:'0',allocatedDiamondWeight:'.2',sentToAfterSettingPolish:false});
      card=await call(setting,setter,'PUT',card);
      assert.ok(card.items[0].receipts[0].createdAt);assert.equal(card.items[0].postPolishCardId,first.id);
      const second=await send('receipt-two');assert.notEqual(second.id,first.id);assert.equal(card.items.length,1);assert.equal(pendingSettingCount(card.items[0]),0);
      let records=(await call(polish,target,'GET')).entries;
      assert.equal(records.find(row=>row.id===first.id).settingHandoff.skuCount,4);
      assert.equal(records.find(row=>row.id===second.id).settingHandoff.skuCount,1);
      assert.equal(records.find(row=>row.id===first.id).settingHandoff.diamondWeight,'0.8');
      assert.equal(records.find(row=>row.id===second.id).settingHandoff.diamondWeight,'0.2');
      assert.deepEqual(records.find(row=>row.id===second.id).settingHandoff.sources[0].receiptLabels,['Item 1 · SKU 2']);
      await call(post,setter,'POST',{workerId:String(target),selections:[{id:card.id,revision:card.revision,itemIds:['receipt-two']}]},409);
      card.items[0].receipts[0].received.grossWeight='1';card=await call(setting,setter,'PUT',card);
      records=(await call(polish,target,'GET')).entries;
      assert.equal(records.find(row=>row.id===first.id).settingHandoff.grossWeight,'4.11');assert.equal(records.find(row=>row.id===second.id).settingHandoff.grossWeight,'1');
      const removed=await call(setting,setter,'DELETE',{id:card.id,revision:card.revision});
      assert.equal((await call(polish,target,'GET')).entries.length,0);
      card=await call(setting,setter,'PATCH',{id:card.id,revision:removed.revision});
      records=(await call(polish,target,'GET')).entries;assert.equal(records.length,2);assert.deepEqual(card.repostableItemIds,[]);
      const secondRecord=records.find(row=>row.id===second.id);
      const removedPolish=await call(polish,target,'DELETE',{id:second.id,revision:secondRecord.revision});
      card=(await call(setting,setter,'GET')).entries.find(row=>row.id===card.id);
      assert.deepEqual(card.repostableItemIds,['receipt-two']);assert.equal(card.items[0].receipts[0].sentToAfterSettingPolish,true);
      const restored=await call(polish,target,'PATCH',{id:second.id,revision:removedPolish.revision});assert.equal(restored.id,second.id);
      const deleteAgain=await call(polish,target,'DELETE',{id:restored.id,revision:restored.revision});
      card=(await call(setting,setter,'GET')).entries.find(row=>row.id===card.id);
      const replacement=await send('receipt-two');assert.notEqual(replacement.id,second.id);
      await call(polish,target,'PATCH',{id:second.id,revision:deleteAgain.revision},409);
      records=(await call(polish,target,'GET')).entries;assert.equal(records.length,2);assert.ok(records.some(row=>row.id===first.id));
      assert.ok(card.items[0].receipts[0].postedAt);assert.equal(card.items[0].receipts[0].createdBy,String(actor));
    } finally { try { await db.dropDatabase(); } finally { await client.close(); } }
});
