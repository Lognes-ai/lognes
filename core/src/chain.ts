import { eventPayload, genesisPrevHash, hashEvent, type StoredEvent } from "./event";

export type ChainCheck = {
  intact: boolean;
  broken_at: number | null;
  checked: number;
};

export async function verifyEvents(
  publicLogId: string,
  events: StoredEvent[],
  startPrevHash?: string,
): Promise<ChainCheck> {
  let previous = startPrevHash ?? (await genesisPrevHash(publicLogId));

  for (const event of events) {
    if (event.log !== publicLogId) {
      return { intact: false, broken_at: event.seq, checked: events.length };
    }
    if (event.prev_hash !== previous) {
      return { intact: false, broken_at: event.seq, checked: events.length };
    }
    const expected = await hashEvent(eventPayload(event));
    if (expected !== event.hash) {
      return { intact: false, broken_at: event.seq, checked: events.length };
    }
    previous = event.hash;
  }

  return { intact: true, broken_at: null, checked: events.length };
}
