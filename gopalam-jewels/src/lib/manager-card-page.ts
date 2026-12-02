const PAGE_SIZE = 12;

export function cardPageQuery(query: Request | URLSearchParams) {
  const searchParams = query instanceof URLSearchParams ? query : new URL(query.url).searchParams;
  const before = searchParams.get("before");
  const sequence = before === null ? null : Number(before);
  return {
    invalid: sequence !== null && (!Number.isSafeInteger(sequence) || sequence < 1),
    filter: sequence === null ? {} : { sequenceNumber: { $lt: sequence } },
    limit: PAGE_SIZE + 1,
  };
}

export function cardPage<T extends { sequenceNumber?: number }>(records: T[]) {
  const entries = records.slice(0, PAGE_SIZE);
  const nextCursor = records.length > PAGE_SIZE ? entries.at(-1)?.sequenceNumber ?? null : null;
  return { entries, nextCursor };
}
