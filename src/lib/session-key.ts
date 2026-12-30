/**
 * The key made last in this tab, so /integrations can offer to fill it in.
 *
 * It lives in this module's memory and nowhere else: never in web storage,
 * cookies, URLs, logs or requests. Reloading or closing the tab forgets it.
 * Only call the setters from browser events, since server memory is shared.
 */
import type { ApiKeyRecord } from "@/lib/integrations";

export interface SessionKey {
  key: ApiKeyRecord;
  secret: string;
  /** The wallet that was signed in when it was made, or null. */
  owner: string | null;
}

let current: SessionKey | null = null;
const listeners = new Set<() => void>();
const set = (next: SessionKey | null) => {
  current = next;
  listeners.forEach((l) => l());
};

export const rememberKey = (made: SessionKey) => set(made);
export const forgetKey = () => set(null);

/** Follows a change to the key's stack, and forgets the key once it is revoked. Other keys are ignored. */
export function syncKey(key: ApiKeyRecord) {
  if (current?.key.id === key.id) set(key.revoked ? null : { ...current, key });
}

export const readKey = (): SessionKey | null => current;
export function onKeyChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** One wallet's key is never offered to another. A key made without a wallet belongs to the browser. */
export const visibleTo = (made: SessionKey | null, address: string | null): SessionKey | null =>
  made && (made.owner === null || made.owner === address) ? made : null;
