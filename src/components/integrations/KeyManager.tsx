"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useWalletSession } from "@/components/wallet/WalletSession";
import { listKeys } from "@/lib/api-client";
import type { ApiKeyRecord } from "@/lib/integrations";
import ApiKeysLocked from "./ApiKeysLocked";
import KeyBuilder from "./KeyBuilder";
import KeyReveal from "./KeyReveal";
import KeysTable from "./KeysTable";

/** Everything here belongs to one wallet, so a new wallet starts from nothing. */
interface WalletKeys {
  owner: string | null;
  keys: ApiKeyRecord[];
  loaded: boolean;
  persistent: boolean;
  error: string | null;
  editing: ApiKeyRecord | null;
  revealed: { secret: string; name: string } | null;
}
const nothingYet = (owner: string | null): WalletKeys => ({
  owner,
  keys: [],
  loaded: false,
  persistent: true,
  error: null,
  editing: null,
  revealed: null,
});

/** The Router page: build a key, then manage the ones you have. */
export default function KeyManager() {
  const { loading, address } = useWalletSession();
  const [saved, setSaved] = useState(() => nothingYet(null));
  // Checked while rendering, so one wallet's keys are never on screen for the next
  const state = saved.owner === address ? saved : nothingYet(address);
  const builderRef = useRef<HTMLDivElement>(null);

  const update = (change: (s: WalletKeys) => Partial<WalletKeys>) =>
    setSaved((s) => (s.owner === address ? { ...s, ...change(s) } : s));

  useEffect(() => {
    setSaved(nothingYet(address));
    if (!address) return;
    let live = true;
    const apply = (change: Partial<WalletKeys>) => live && setSaved((s) => (s.owner === address ? { ...s, ...change, loaded: true } : s));
    listKeys()
      .then((r) => apply({ keys: r.keys, persistent: r.persistent }))
      .catch((e: unknown) => apply({ error: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [address]);

  const replace = (key: ApiKeyRecord) => update((s) => ({ keys: s.keys.map((k) => (k.id === key.id ? key : k)) }));

  return (
    <div className="ig-stack">
      <div ref={builderRef} className="ig-builder-anchor">
        <KeyBuilder
          // Starts over with that key's choices when one is opened for editing
          key={state.editing?.id ?? "new"}
          owner={address}
          keys={state.keys}
          editing={state.editing}
          onCreated={(key, secret) => update((s) => ({ keys: [key, ...s.keys], revealed: { secret, name: key.name } }))}
          onUpdated={(key) => {
            replace(key);
            update(() => ({ editing: null }));
          }}
          onCancel={() => update(() => ({ editing: null }))}
        />
      </div>

      {state.revealed && <KeyReveal {...state.revealed} onDismiss={() => update(() => ({ revealed: null }))} />}

      {address ? (
        <KeysTable
          keys={state.keys}
          loaded={state.loaded}
          persistent={state.persistent}
          loadError={state.error}
          editingId={state.editing?.id ?? null}
          onEdit={(key) => {
            update(() => ({ editing: key }));
            builderRef.current?.scrollIntoView({ block: "start" });
          }}
          onRevoked={(key) => {
            replace(key);
            update((s) => (s.editing?.id === key.id ? { editing: null } : {}));
          }}
        />
      ) : (
        <ApiKeysLocked loading={loading} />
      )}

      <p className="ig-next">
        Got your key?{" "}
        <Link className="link-quiet" href="/integrations">
          Plug it into your app →
        </Link>
      </p>
    </div>
  );
}
