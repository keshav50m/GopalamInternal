import type { Db, MongoClient } from "mongodb";

// Share setup across route bundles and development reloads, scoped to the actual client and database.
const shared = globalThis as typeof globalThis & {
  managerStorageInitialization?: WeakMap<MongoClient, Map<string, Promise<unknown>>>;
};
const clients = shared.managerStorageInitialization ??= new WeakMap();

export function initializeManagerStorage<T>(db: Db, scope: string, initialize: () => Promise<T>): Promise<T> {
  let tasks = clients.get(db.client);
  if (!tasks) { tasks = new Map(); clients.set(db.client, tasks); }
  const key = `${db.databaseName}:${scope}`;
  const previous = tasks.get(key);
  if (previous) return previous as Promise<T>;
  const pending = initialize().catch(error => { tasks.delete(key); throw error; });
  tasks.set(key, pending);
  return pending;
}

/** Use a versioned key so cold instances can reuse indexes prepared by a previous instance. */
export function prepareManagerStorage(db: Db, scope: string, prepare: () => Promise<unknown>) {
  return initializeManagerStorage(db, scope, async () => {
    const setup = db.collection<{ _id: string; completedAt: Date }>("managerStorageSetup");
    if (await setup.findOne({ _id: scope }, { projection: { _id: 1 } })) return;
    await prepare();
    await setup.updateOne({ _id: scope }, { $setOnInsert: { completedAt: new Date() } }, { upsert: true });
  });
}
