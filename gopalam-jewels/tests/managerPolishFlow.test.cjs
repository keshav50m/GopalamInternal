// Opt in with RUN_MANAGER_DB_TESTS=1 and MONGO_URI. Uses a disposable database only.
const test = require('node:test');
test('Setting to polish calculations, migration, posting, Undo and bounded batch writes', {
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
    const dbName = 'polish_links_verify_' + Date.now();
    const db = client.db(dbName);
    const cache = new Map();
    const actor = new ObjectId();
    function load(name) { if (cache.has(name))
        return cache.get(name); if (name === '@/lib/manager-auth')
        return { requireAuthenticatedUser: async () => ({ user: { _id: actor }, response: null }) }; if (name === '@/lib/mongodb')
        return { __esModule: true, default: Promise.resolve({ db: () => db, withSession: callback => client.withSession(callback) }) }; const filename = path.join(process.cwd(), 'src', name.replace(/^@\//, '') + '.ts'); const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText; const compiledModule = { exports: {} }; cache.set(name, compiledModule.exports); new Function('require', 'module', 'exports', source)(dependency => dependency.startsWith('@/') ? load(dependency) : requireProject(dependency), compiledModule, compiledModule.exports); cache.set(name, compiledModule.exports); return compiledModule.exports; }
    try {
        await client.connect();
        const setting = load('@/app/api/manager/gold/workers/[id]/setting/route');
        const post = load('@/app/api/manager/gold/workers/[id]/setting/post/route');
        const polish = load('@/app/api/manager/gold/workers/[id]/post-polish/route');
        const { blankSettingItem } = load('@/lib/manager-setting');
        const setter = new ObjectId(), target = new ObjectId();
        await db.collection('managerGoldWorkers').insertMany([{ _id: setter, stage: 'setting', name: 'Setter' }, { _id: target, stage: 'polish', name: 'Polisher' }]);
        async function call(route, worker, method, body, status = 200) {
            const r = await route[method](new NextRequest('http://localhost/api/test', { method, body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json' } }), { params: Promise.resolve({ id: String(worker) }) });
            const data = await r.json();
            assert.equal(r.status, status, JSON.stringify(data));
            return data;
        }
        const make = weight => { const i = blankSettingItem(); i.given.item = 'Ring'; i.given.colorStones[0].weight = '.5'; i.given.diamonds[0].weight = '1.25'; i.received.sku.count = '2'; i.received.grossWeight = weight; if (weight) {
            i.received.colorStones = [{ weight: '.17', pieces: '1', barcode: 'C1' }, { weight: '.000001', pieces: '2', barcode: 'C2' }];
            i.received.diamonds = [{ weight: '.014', pieces: '4', barcode: 'D87' }];
        } return i; };
        const a = await call(setting, setter, 'POST', { items: [make('1.5'), make('')], karats: [14] }, 201);
        assert.equal(a.items[0].received.sku.count, '2');
        const b = await call(setting, setter, 'POST', { items: [make('2.25')], karats: [14] }, 201);
        const c = await call(setting, setter, 'POST', { items: [make('3')], karats: [18] }, 201);
        const choose = card => ({ id: card.id, revision: card.revision, itemIds: [card.items[0].itemId] });
        await call(post, setter, 'POST', { workerId: String(target), selections: [{ ...choose(a), itemIds: [a.items[1].itemId] }] }, 409);
        const batch = await call(post, setter, 'POST', { workerId: String(target), selections: [choose(a), choose(b), choose(c)] }, 201);
        assert.equal(batch.links.length, 2);
        let records = (await call(polish, target, 'GET')).entries;
        const fourteen = records.find(x => x.karats[0] === 14);
        assert.equal(fourteen.settingHandoff.grossWeight, '3.75');
        assert.equal(fourteen.settingHandoff.colorStoneWeight, '0.659998');
        assert.equal(fourteen.settingHandoff.diamondWeight, '2.472');
        assert.equal(fourteen.settingHandoff.sources.length, 2);
        // Cards saved under the old formula upgrade on read, preserving Received entries and their identities.
        await db.collection('managerGoldPostPolishEntries').updateOne({ _id: new ObjectId(fourteen.id) }, { $set: { 'settingHandoff.colorStoneWeight': '0', 'settingHandoff.diamondWeight': '0', values: [{ fieldId: 'legacy-item-weight', label: 'Item weight', given: '', received: '.5' }] }, $unset: { 'settingHandoff.calculationVersion': '' } });
        const migrated = (await call(polish, target, 'GET')).entries.find(x => x.id === fourteen.id);
        assert.equal(migrated.settingHandoff.calculationVersion, 3);
        assert.equal(migrated.settingHandoff.colorStoneWeight, '0.659998');
        assert.equal(migrated.settingHandoff.diamondWeight, '2.472');
        assert.equal(migrated.values[0].received, '.5');
        assert.equal(migrated.jobCardCode, fourteen.jobCardCode);
        const migratedAgain = (await call(polish, target, 'GET')).entries.find(x => x.id === fourteen.id);
        assert.equal(migratedAgain.revision, migrated.revision);
        await call(post, setter, 'POST', { workerId: String(target), selections: [choose(a)] }, 409);
        const current = batch.entries.find(x => x.id === a.id);
        const edit = await call(setting, setter, 'PUT', { ...current, items: current.items.map((x, i) => i === 0 ? { ...x, received: { ...x.received, grossWeight: '2', diamonds: [{ weight: '.95', pieces: '65', barcode: 'D48' }] } } : x) });
        assert.equal(edit.items[0].received.sku.count, '2');
        records = (await call(polish, target, 'GET')).entries;
        assert.equal(records.find(x => x.id === fourteen.id).settingHandoff.grossWeight, '4.25');
        assert.equal(records.find(x => x.id === fourteen.id).settingHandoff.diamondWeight, '1.536');
        const fresh = records.find(x => x.id === fourteen.id);
        const deleted = await call(polish, target, 'DELETE', { id: fresh.id, revision: fresh.revision });
        assert.equal((await call(polish, target, 'GET')).entries.some(x => x.id === fresh.id), false);
        await call(setting, setter, 'PUT', { ...edit, items: edit.items });
        assert.equal((await call(polish, target, 'GET')).entries.some(x => x.id === fresh.id), false);
        const restored = await call(polish, target, 'PATCH', { id: deleted.id, revision: deleted.revision });
        assert.equal(restored.id, fresh.id);
        let sources = (await call(setting, setter, 'GET')).entries;
        assert.deepEqual(sources.find(x => x.id === a.id).repostableItemIds, []);
        const deletedAgain = await call(polish, target, 'DELETE', { id: restored.id, revision: restored.revision });
        sources = (await call(setting, setter, 'GET')).entries;
        const eligible = sources.find(x => x.id === a.id);
        assert.equal(eligible.items[0].sentToAfterSettingPolish, true);
        assert.deepEqual(eligible.repostableItemIds, [eligible.items[0].itemId]);
        const selections = [choose(eligible), choose(sources.find(x => x.id === b.id))];
        const repost = await call(post, setter, 'POST', { workerId: String(target), selections }, 201);
        assert.notEqual(repost.links[0].id, deletedAgain.id);
        assert.equal((await call(polish, target, 'GET')).entries.filter(x => x.karats[0] === 14).length, 1);
        await call(post, setter, 'POST', { workerId: String(target), selections }, 409);
        await call(polish, target, 'PATCH', { id: deletedAgain.id, revision: deletedAgain.revision }, 409);
        const old = await db.collection('managerGoldPostPolishEntries').findOne({ _id: new ObjectId(deletedAgain.id) });
        assert.ok(old.deletedAt);
        assert.equal(old.settingHandoff.diamondWeight, '1.536');
        const newCard = (await call(polish, target, 'GET')).entries.find(x => x.id === repost.links[0].id);
        assert.equal(newCard.settingHandoff.colorStoneWeight, '0.659998');
        assert.equal(newCard.settingHandoff.diamondWeight, '1.536');
        // Two simultaneous reposts cannot both create an active card.
        const newDeleted = await call(polish, target, 'DELETE', { id: newCard.id, revision: newCard.revision });
        sources = (await call(setting, setter, 'GET')).entries;
        const concurrentBody = { workerId: String(target), selections: [choose(sources.find(x => x.id === a.id)), choose(sources.find(x => x.id === b.id))] };
        const responses = await Promise.all([1, 2].map(() => post.POST(new NextRequest('http://localhost/api/test', { method: 'POST', body: JSON.stringify(concurrentBody), headers: { 'Content-Type': 'application/json' } }), { params: Promise.resolve({ id: String(setter) }) })));
        assert.deepEqual(responses.map(x => x.status).sort(), [201, 409]);
        await call(polish, target, 'PATCH', { id: newDeleted.id, revision: newDeleted.revision }, 409);
        assert.equal((await call(polish, target, 'GET')).entries.filter(x => x.karats[0] === 14).length, 1);
        // Legacy cards can be reposted too; old Undo must not resurrect them alongside a replacement.
        const legacyItem = make('4');
        legacyItem.sentToAfterSettingPolish = true;
        legacyItem.afterPolishWorkerId = String(target);
        const legacy = await call(setting, setter, 'POST', { items: [legacyItem], karats: [18] }, 201);
        const legacyPolish = (await call(polish, target, 'GET')).entries.find(x => x.settingHandoff?.sourceId === legacy.id);
        const legacyDeleted = await call(polish, target, 'DELETE', { id: legacyPolish.id, revision: legacyPolish.revision });
        const legacyEligible = (await call(setting, setter, 'GET')).entries.find(x => x.id === legacy.id);
        assert.deepEqual(legacyEligible.repostableItemIds, [legacyEligible.items[0].itemId]);
        await call(post, setter, 'POST', { workerId: String(target), selections: [choose(legacyEligible)] }, 201);
        await call(polish, target, 'PATCH', { id: legacyDeleted.id, revision: legacyDeleted.revision }, 409);

        // Undoing the sole source's deletion restores the original auto-deleted card exactly once.
        const undoSource = await call(setting, setter, 'POST', { items: [make('2.5')], karats: [14] }, 201);
        const undoPost = await call(post, setter, 'POST', {
            workerId: String(target),
            selections: [choose(undoSource)],
        }, 201);
        const originalLink = undoPost.links[0];
        const originalPolish = (await call(polish, target, 'GET')).entries.find(card => card.id === originalLink.id);
        const removedSource = await call(setting, setter, 'DELETE', { id: undoSource.id, revision: undoPost.entries[0].revision });
        assert.equal((await call(polish, target, 'GET')).entries.some(card => card.id === originalLink.id), false);
        const recoveredSource = await call(setting, setter, 'PATCH', { id: undoSource.id, revision: removedSource.revision });
        const recoveredPolish = (await call(polish, target, 'GET')).entries.find(card => card.id === originalLink.id);
        assert.equal(recoveredPolish.jobCardCode, originalPolish.jobCardCode);
        assert.deepEqual(recoveredPolish.settingHandoff, originalPolish.settingHandoff);
        assert.deepEqual(recoveredSource.repostableItemIds, []);
        assert.ok(recoveredSource.polishLinks.some(link => link.id === originalLink.id));
        await call(setting, setter, 'PATCH', { id: undoSource.id, revision: removedSource.revision }, 409);

        // Undoing the Setting deletion still respects an explicit deletion on the polish side.
        await call(polish, target, 'DELETE', { id: recoveredPolish.id, revision: recoveredPolish.revision });
        const removedAgain = await call(setting, setter, 'DELETE', { id: undoSource.id, revision: recoveredSource.revision });
        const recoveredAgain = await call(setting, setter, 'PATCH', { id: undoSource.id, revision: removedAgain.revision });
        assert.equal((await call(polish, target, 'GET')).entries.some(card => card.id === originalLink.id), false);
        assert.deepEqual(recoveredAgain.repostableItemIds, [undoSource.items[0].itemId]);

        // Posting a large batch must use a bounded number of database commands, independent of card count.
        const numbered = await client.withSession(session => session.withTransaction(() => load('@/lib/jobCardSequence').nextJobCardNumbers(db, 'setting', 30, session)));
        const now = new Date();
        const largeBatch = numbered.map(number => ({ _id: new ObjectId(), ...number, workerId: setter, items: [make('1')], karats: [14], polishLinks: [], revision: 1, createdAt: now, updatedAt: now, createdBy: String(actor), updatedBy: String(actor) }));
        await db.collection('managerGoldSettingEntries').insertMany(largeBatch);
        const commands = [];
        const onCommand = e => commands.push(e.commandName);
        client.on('commandStarted', onCommand);
        const largeResult = await call(post, setter, 'POST', { workerId: String(target), selections: largeBatch.map(c => ({ id: String(c._id), revision: 1, itemIds: [c.items[0].itemId] })) }, 201);
        client.off('commandStarted', onCommand);
        assert.equal(largeResult.entries.length, 30);
        assert.equal(commands.filter(x => x === 'update').length, 2, 'workers and source cards should each use a single bulk write');
        assert.equal(commands.filter(x => x === 'findAndModify').length, 1, 'reserve serial numbers once per post');
        const compactSource = await call(setting, setter, 'POST', {items:[make('1')],karats:[14]},201);
        const compact = await call(post, setter, 'POST', {compact:true,workerId:String(target),selections:[choose(compactSource)]},201);
        assert.equal(compact.entries,undefined);
        assert.equal(compact.updates.length,1);
        const applied=load('@/lib/manager-setting').applySettingPostingUpdate(compactSource,compact.updates[0]);
        const reloaded=(await call(setting,setter,'GET')).entries.find(card=>card.id===compactSource.id);
        assert.deepEqual(applied,reloaded);
        assert.equal(applied.items[0].given,compactSource.items[0].given,'posting should retain material references for memoized rendering');
        // A normal initial polish load reads only the worker and its bounded page of cards.
        const loadCommands=[];const onLoad=e=>loadCommands.push({name:e.commandName,collection:e.command.find});
        client.on('commandStarted',onLoad);
        const pageLoader=load('@/lib/manager-post-polish-page').loadPostPolishPage;
        const firstPage=await pageLoader(String(target),String(actor),new Request('http://localhost/post-polish'));
        client.off('commandStarted',onLoad);
        assert.ok(firstPage.entries.length);
        assert.deepEqual(loadCommands.map(c=>c.name),['find','find']);
        assert.equal(loadCommands.some(c=>c.collection==='managerGoldSettingEntries'),false,'finished legacy migration must not run on every visit');
        const moreNumbers=await client.withSession(session=>session.withTransaction(()=>load('@/lib/jobCardSequence').nextJobCardNumbers(db,'post-polish',1000,session)));
        const extraCards = moreNumbers.map(number => ({
            _id: new ObjectId(), ...number, workerId: target, karats: [14], values: [], date: '2026-12-02',
            revision: 1, createdAt: now, updatedAt: now, createdBy: String(actor), updatedBy: String(actor),
        }));
        await db.collection('managerGoldPostPolishEntries').insertMany(extraCards);
        const thirteenth = extraCards.at(-13)._id.toHexString();
        const normalFirstPage = await pageLoader(String(target), String(actor), new Request('http://localhost/post-polish'));
        assert.equal(normalFirstPage.entries.length, 12);
        const boundaryPage = await pageLoader(String(target), String(actor), new Request('http://localhost/post-polish?card=' + thirteenth));
        assert.equal(boundaryPage.entries.filter(card => card.id === thirteenth).length, 1);
        assert.equal(boundaryPage.nextCursor, normalFirstPage.nextCursor);
        const thousandth = extraCards[0]._id.toHexString();
        const distantPage = await pageLoader(String(target), String(actor), new Request('http://localhost/post-polish?card=' + thousandth));
        assert.equal(distantPage.entries.filter(card => card.id === thousandth).length, 1);
        assert.equal(distantPage.entries.length, 13, 'a link to the 1,000th card must not load its intervening history');
        assert.equal(distantPage.nextCursor, normalFirstPage.nextCursor);
        const linkedPage=await pageLoader(String(target),String(actor),new Request('http://localhost/post-polish?card='+firstPage.entries[0].id));
        assert.equal(linkedPage.entries.length,13,'a deep-linked older card is included with the first page');
        assert.ok(linkedPage.nextCursor);
        assert.ok(linkedPage.entries.some(card=>card.id===firstPage.entries[0].id));
        const olderPage=await pageLoader(String(target),String(actor),new Request('http://localhost/post-polish?before='+linkedPage.nextCursor));
        assert.ok(olderPage.entries.every(card=>card.sequenceNumber<linkedPage.nextCursor));
        await db.collection('managerGoldBalances').insertOne({key:'opening',value:'12.345',revision:3});
        await db.collection('managerGoldManufacturingRecords').insertOne({reference:'legacy history should not load',payload:'x'.repeat(10000)});
        const overviewCommands=[];const onOverview=e=>overviewCommands.push(e.command.find);client.on('commandStarted',onOverview);
        const overview=await load('@/lib/manager-gold-overview').loadGoldWorkspaceOverview();
        client.off('commandStarted',onOverview);
        assert.equal(overview.openingBalance,'12.345');assert.equal(overview.balanceRevision,3);
        assert.ok(overview.workers.some(worker=>worker.id===String(target)));
        assert.deepEqual(overviewCommands.sort(),['managerGoldBalances','managerGoldWorkers']);
        const codes = await db.collection('managerGoldPostPolishEntries').distinct('jobCardCode');
        assert.equal(codes.length, await db.collection('managerGoldPostPolishEntries').countDocuments());
        const setupCommands = [];
        const onSetup = e => setupCommands.push(e.commandName);
        client.on('commandStarted', onSetup);
        await load('@/lib/jobCardSequence').initializeJobCardSequence(db, 'managerGoldSettingEntries', 'setting');
        client.off('commandStarted', onSetup);
        assert.deepEqual(setupCommands, ['find'], 'a completed numbering migration must not rescan or rewrite historical cards');
        // A separate server process can reuse the durable setup marker.
        const otherClient = new MongoClient(process.env.MONGO_URI);
        try {
            await load('@/lib/manager-storage-initialization').prepareManagerStorage(otherClient.db(dbName), 'setting:v1', async () => {
                assert.fail('prepared Setting storage should not recreate indexes on a cold instance');
            });
        } finally {
            await otherClient.close();
        }
    }
    finally {
        await db.dropDatabase();
        await client.close();
    }
});
