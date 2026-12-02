import { ObjectId } from "mongodb";
import { cardPage, cardPageQuery } from "@/lib/manager-card-page";
import { linkLegacyCard, settingCardsWithPostingStatus } from "@/lib/manager-polish-handoff";
import { filingCollections as polishCollections } from "@/lib/manager-post-polish-store";
import type { SettingCard } from "@/lib/manager-setting";
import { settingCollections } from "@/lib/manager-setting-store";

export type SettingWorkerData = {
  worker: { id: string; name: string; deleted: boolean };
  entries: SettingCard[];
  polishWorkers: { id: string; name: string }[];
  nextCursor: number | null;
};

export class SettingPageError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

/** Load the same bounded list for initial rendering and pagination. */
export async function loadSettingPage(id: string, actor: string, query: URLSearchParams): Promise<SettingWorkerData> {
  if (!ObjectId.isValid(id)) throw new SettingPageError("Invalid worker.", 400);
  const page = cardPageQuery(query);
  if (page.invalid) throw new SettingPageError("Invalid card cursor.", 400);

  const { db, workers, entries } = await settingCollections();
  const workerId = new ObjectId(id);
  const requested = query.get("card");
  const [worker, cards, roster] = await Promise.all([
    workers.findOne({ _id: workerId, stage: "setting" }, { projection: { name: 1, deletedAt: 1 } }),
    entries.find({ workerId, deletedAt: { $exists: false }, ...page.filter })
      .sort({ sequenceNumber: -1 }).limit(page.limit).toArray(),
    page.filter.sequenceNumber ? [] : workers.find({ stage: "polish", deletedAt: { $exists: false } })
      .project({ name: 1 }).sort({ name: 1 }).toArray(),
  ]);
  if (!worker) throw new SettingPageError("Setting worker not found.", 404);

  const { entries: records, nextCursor } = cardPage(cards);
  if (requested && ObjectId.isValid(requested)) {
    const requestedId = new ObjectId(requested);
    if (!records.some(card => card._id.equals(requestedId))) {
      const linkedCard = cards.find(card => card._id.equals(requestedId))
        ?? await entries.findOne({ _id: requestedId, workerId, deletedAt: { $exists: false } });
      if (linkedCard) records.push(linkedCard);
    }
  }

  const legacyCards = records.filter(card => !card.polishLinks
    && card.items?.some(item => item.sentToAfterSettingPolish && item.afterPolishWorkerId));
  if (legacyCards.length) {
    const polish = await polishCollections();
    for (const card of legacyCards) {
      card.polishLinks = await linkLegacyCard(polish, entries, card._id, actor);
    }
  }

  return {
    worker: { id, name: worker.name, deleted: Boolean(worker.deletedAt) },
    entries: await settingCardsWithPostingStatus(records, db),
    polishWorkers: roster.map(person => ({ id: person._id.toHexString(), name: person.name })),
    nextCursor,
  };
}
