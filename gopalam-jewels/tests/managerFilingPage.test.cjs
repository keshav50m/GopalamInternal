// Opt in with RUN_MANAGER_DB_TESTS=1 and MONGO_URI. All writes use a disposable database.
const assert = require("node:assert/strict");
const test = require("node:test");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

test("Filing and Before setting preserve ordering and legacy cards across bounded GET pages", {
  skip: process.env.RUN_MANAGER_DB_TESTS !== "1" || !process.env.MONGO_URI,
  timeout: 60000,
}, async () => {
  const ts = require("typescript");
  const { MongoClient, ObjectId } = require("mongodb");
  const { NextRequest } = require("next/server");
  const client = new MongoClient(process.env.MONGO_URI, { monitorCommands: true });
  const db = client.db(`filing_pages_${new ObjectId().toHexString()}`);
  const actor = new ObjectId();
  const modules = new Map([
    ["@/lib/manager-auth", { requireAuthenticatedUser: async () => ({ user: { _id: actor }, response: null }) }],
    ["@/lib/mongodb", { __esModule: true, default: Promise.resolve({ db: () => db }) }],
  ]);

  function load(name) {
    if (modules.has(name)) return modules.get(name);
    const source = readFileSync(join(process.cwd(), "src", `${name.slice(2)}.ts`), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    });
    const compiled = { exports: {} };
    new Function("require", "module", "exports", outputText)(dependency => dependency.startsWith("@/") ? load(dependency) : require(dependency), compiled, compiled.exports);
    modules.set(name, compiled.exports);
    return compiled.exports;
  }

  try {
    await client.connect();
    const scopes = [
      { route: "filing", stage: "filing", kind: "Filing", prefix: "FIL" },
      { route: "pre-polish", stage: "polish", kind: "PrePolish", prefix: "POL-BS" },
    ];
    for (const scope of scopes) {
      const workerId = new ObjectId();
      const otherWorkerId = new ObjectId();
      await db.collection("managerGoldWorkers").insertMany([
        { _id: workerId, stage: scope.stage, name: "Fixture worker" },
        { _id: otherWorkerId, stage: scope.stage, name: "Other worker" },
      ]);
      const entries = db.collection(`managerGold${scope.kind}Entries`);
      const fields = db.collection(`managerGold${scope.kind}Fields`);
      const createdAt = new Date("2026-12-02T00:00:00.000Z");
      await fields.insertMany([
        { label: "Normal", normalizedLabel: "normal", createdAt, createdBy: String(actor) },
        { label: "Hidden", normalizedLabel: "hidden", createdAt, createdBy: String(actor), dropdownHiddenAt: createdAt },
      ]);
      const base = {
        workerId, createdAt, updatedAt: createdAt, createdBy: String(actor), updatedBy: String(actor),
        karats: [14], revision: 1, date: "2026-12-02", values: [],
      };
      // Equal timestamp across the boundary requires the ID tie-break. Keep a deleted row in the middle.
      const ids = Array.from({ length: 25 }, () => new ObjectId());
      const firstAfterBoundary = { ...base, _id: new ObjectId(), createdAt: new Date(createdAt.getTime() - 1) };
      await entries.insertMany([
        ...ids.map((id, index) => ({ ...base, _id: id, sequenceNumber: index + 1,
          jobCardCode: `${scope.prefix}-${String(index + 1).padStart(6, "0")}`,
          ...(index === 13 ? { deletedAt: createdAt } : {}) })),
        firstAfterBoundary,
        { ...base, _id: new ObjectId(), workerId: otherWorkerId },
      ]);
      const { GET } = load(`@/app/api/manager/gold/workers/[id]/${scope.route}/route`);
      async function get(before = null, status = 200) {
        const url = new URL("http://localhost/manager/worker");
        if (before !== null) url.searchParams.set("before", before);
        const response = await GET(new NextRequest(url), { params: Promise.resolve({ id: String(workerId) }) });
        const data = await response.json();
        assert.equal(response.status, status, JSON.stringify(data));
        return data;
      }

      const first = await get();
      assert.equal(first.entries.length, 12);
      assert.deepEqual(first.fields.map(field => field.label), ["Normal"]);
      assert.deepEqual(first.hiddenFields, ["hidden"]);
      assert.ok(first.entries.every(entry => entry.jobCardCode?.startsWith(`${scope.prefix}-`)));
      assert.ok((await entries.indexes()).some(index =>
        JSON.stringify(index.key) === JSON.stringify({ workerId: 1, deletedAt: 1, createdAt: -1, _id: -1 })),
      "reading already-numbered cards must prepare the active-history index before any new write");

      const commands = [];
      const recordCommand = event => commands.push(event.commandName);
      client.on("commandStarted", recordCommand);
      let second;
      let final;
      try {
        second = await get(first.nextCursor);
        final = await get(second.nextCursor);
      } finally {
        client.off("commandStarted", recordCommand);
      }
      assert.equal(second.entries.length, 12);
      assert.equal(final.entries.length, 1);
      assert.equal(final.nextCursor, null);
      assert.deepEqual([...first.entries, ...second.entries, ...final.entries].map(card => card.id), [
        ...ids.filter((_, index) => index !== 13).reverse().map(String),
        String(firstAfterBoundary._id),
      ]);
      assert.deepEqual(commands, ["find", "find", "find", "find"], "older pages only read the worker and card page");
      await get("invalid-cursor", 400);

      // Verify every card remains reachable at scale, with bounded indexed reads.
      const scaleWorker = new ObjectId();
      await db.collection("managerGoldWorkers").insertOne({ _id: scaleWorker, stage: scope.stage, name: "Scale fixture" });
      const scaleCards = Array.from({ length: 1000 }, (_, index) => ({
        ...base, _id: new ObjectId(), workerId: scaleWorker, sequenceNumber: index + 100,
        jobCardCode: `${scope.prefix}-${String(index + 100).padStart(6, "0")}`,
      }));
      await entries.insertMany(scaleCards);
      const seen = new Set();
      let cursor = null;
      do {
        const url = new URL("http://localhost/manager/worker");
        if (cursor) url.searchParams.set("before", cursor);
        const response = await GET(new NextRequest(url), { params: Promise.resolve({ id: String(scaleWorker) }) });
        assert.equal(response.status, 200);
        const page = await response.json();
        assert.ok(page.entries.length <= 12);
        for (const card of page.entries) {
          assert.equal(seen.has(card.id), false, "pages must not repeat cards");
          seen.add(card.id);
        }
        cursor = page.nextCursor;
      } while (cursor);
      assert.equal(seen.size, 1000);
      const boundary = scaleCards[499];
      const plan = await entries.find({ workerId: scaleWorker, deletedAt: { $exists: false }, $or: [
        { createdAt: { $lt: boundary.createdAt } },
        { createdAt: boundary.createdAt, _id: { $lt: boundary._id } },
      ] }).sort({ createdAt: -1, _id: -1 }).limit(13).explain("executionStats");
      assert.ok(plan.executionStats.totalDocsExamined <= 14, "deep pages must examine only a bounded slice of history");
      assert.equal(/"stage":"(?:COLLSCAN|SORT)"/.test(JSON.stringify(plan.queryPlanner.winningPlan)), false);
    }
  } finally {
    try { await db.dropDatabase(); }
    finally { await client.close(); }
  }
});
