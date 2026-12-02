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
        ...ids.map((id, index) => ({ ...base, _id: id, ...(index === 13 ? { deletedAt: createdAt } : {}) })),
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
    }
  } finally {
    try { await db.dropDatabase(); }
    finally { await client.close(); }
  }
});
