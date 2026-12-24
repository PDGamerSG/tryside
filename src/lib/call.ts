/** A refusal from our own API. The message is written for shoppers. */
export class CallError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

export async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = (await r.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!r.ok) throw new CallError(body.error ?? "Something went wrong. Try again.", body.code);
  return body;
}

/**
 * Pictures live only in the memory of the server that took them, so a restart, or a second
 * server, can lose one the shopper has just added. The browser still has it: `repairs` names,
 * for each refusal, how to send it again. `ask` must read the ids afresh on every call.
 */
export async function repairing<T>(ask: () => Promise<T>, repairs: Record<string, () => Promise<unknown>>): Promise<T> {
  for (let left = 3; ; left--) {
    try {
      return await ask();
    } catch (e) {
      const repair = e instanceof CallError && e.code ? repairs[e.code] : undefined;
      if (!repair || left === 0) throw e;
      await repair();
    }
  }
}
