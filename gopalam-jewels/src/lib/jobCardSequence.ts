import { type ClientSession, type Db } from "mongodb";

type Counter = { _id: string; value: number; initialized?: boolean };
type NumberedCard = { sequenceNumber?: number; jobCardCode?: string; createdAt: Date };
export type JobCardScope = "filing" | "pre-polish" | "post-polish" | "setting";

export function jobCardCode(scope: JobCardScope, sequenceNumber: number) {
  const prefix = { filing: "FIL", "pre-polish": "POL-BS", "post-polish": "POL-AS", setting: "SET" }[scope];
  return `${prefix}-${String(sequenceNumber).padStart(6, "0")}`;
}

export async function nextJobCardNumber(db: Db, scope: JobCardScope, session: ClientSession) {
  return (await nextJobCardNumbers(db, scope, 1, session))[0];
}

/** Reserve a consecutive block in one atomic counter write. */
export async function nextJobCardNumbers(db: Db, scope: JobCardScope, count: number, session: ClientSession) {
  if (!Number.isSafeInteger(count) || count < 1) throw new Error("Invalid job card count");
  const counter = await db.collection<Counter>("managerGoldJobCardCounters").findOneAndUpdate(
    { _id: scope },
    { $inc: { value: count } },
    { session, returnDocument: "after" },
  );
  if (!counter || !Number.isSafeInteger(counter.value)) throw new Error("Job card sequence is unavailable");
  return Array.from({ length: count }, (_, index) => {
    const sequenceNumber = counter.value - count + index + 1;
    return { sequenceNumber, jobCardCode: jobCardCode(scope, sequenceNumber) };
  });
}

/** Give older cards their permanent numbers, including deleted cards, in creation order. */
export async function initializeJobCardSequence(db: Db, collectionName: string, scope: JobCardScope) {
  const counters = db.collection<Counter>("managerGoldJobCardCounters");
  // Numbering migration is durable; a new server should not scan all historical cards again.
  if (await counters.findOne({ _id: scope, initialized: true }, { projection: { _id: 1 } })) return;
  try {
    await counters.insertOne({ _id: scope, value: 0 });
  } catch (error) {
    if ((error as { code?: number }).code !== 11000) throw error;
  }

  const cards = db.collection<NumberedCard>(collectionName);
  await cards.createIndex({ sequenceNumber: 1 }, {
    unique: true,
    partialFilterExpression: { sequenceNumber: { $type: "number" } },
  });
  await db.client.withSession(session => session.withTransaction(async () => {
    // The counter write serializes initialization with card creation across servers.
    const counter = await counters.findOneAndUpdate({ _id: scope }, { $inc: { value: 0 } }, { session, returnDocument: "after" });
    const highest = await cards.find({ sequenceNumber: { $exists: true } }, { session }).sort({ sequenceNumber: -1 }).limit(1).next();
    let value = Math.max(counter?.value ?? 0, highest?.sequenceNumber ?? 0);
    const olderCards = await cards.find({ sequenceNumber: { $exists: false } }, { session }).sort({ createdAt: 1, _id: 1 }).toArray();
    if (olderCards.length) {
      await cards.bulkWrite(olderCards.map(card => {
        value += 1;
        return { updateOne: { filter: { _id: card._id }, update: { $set: { sequenceNumber: value, jobCardCode: jobCardCode(scope, value) } } } };
      }), { session });
    }
    await counters.updateOne({ _id: scope }, { $set: { value, initialized: true } }, { session });
  }));
}
