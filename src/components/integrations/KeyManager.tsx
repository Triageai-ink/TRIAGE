"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useWalletSession } from "@/components/wallet/WalletSession";
import { listKeys } from "@/lib/api-client";
import type { ApiKeyRecord } from "@/lib/integrations";
import { forgetKey, rememberKey, syncKey } from "@/lib/session-key";
import KeyBuilder from "./KeyBuilder";
import KeyReveal from "./KeyReveal";
import KeysTable from "./KeysTable";

/** The keys of one wallet and this browser, or of this browser alone. A new wallet starts from nothing. */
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
    // A free key made just before connecting a wallet can't be shown again, so it stays on screen.
    setSaved((s) => ({ ...nothingYet(address), revealed: s.owner === null ? s.revealed : null }));
    if (loading) return;
    let live = true;
    const apply = (change: (s: WalletKeys) => Partial<WalletKeys>) =>
      live && setSaved((s) => (s.owner === address ? { ...s, ...change(s), loaded: true } : s));
    listKeys()
      .then((r) =>
        apply((s) => ({
          // A key made while the list was loading may not be in it yet
          keys: [...s.keys.filter((k) => !r.keys.some((x) => x.id === k.id)), ...r.keys],
          persistent: r.persistent,
        })),
      )
      .catch((e: unknown) => apply(() => ({ error: e instanceof Error ? e.message : String(e) })));
    return () => {
      live = false;
    };
  }, [address, loading]);

  const replace = (key: ApiKeyRecord) => {
    syncKey(key);
    update((s) => ({ keys: s.keys.map((k) => (k.id === key.id ? key : k)) }));
  };
  // Dismissing says the key can't be seen again, so /integrations stops offering it too
  const dismiss = () => {
    forgetKey();
    update(() => ({ revealed: null }));
  };

  return (
    <div className="ig-stack">
      {/* First, so a new key is in view wherever it was made from: it takes the focus */}
      {state.revealed && <KeyReveal {...state.revealed} onDismiss={dismiss} />}

      <div ref={builderRef} className="ig-builder-anchor">
        <KeyBuilder
          // Starts over with that key's choices when one is opened for editing
          key={state.editing?.id ?? "new"}
          owner={address}
          sessionLoading={loading}
          keys={state.keys}
          editing={state.editing}
          onCreated={(key, secret) => {
            rememberKey({ key, secret, owner: address });
            update((s) => ({ keys: [key, ...s.keys], revealed: { secret, name: key.name } }));
          }}
          onUpdated={(key) => {
            replace(key);
            update(() => ({ editing: null }));
          }}
          onCancel={() => update(() => ({ editing: null }))}
        />
      </div>

      <KeysTable
        signedIn={!!address}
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

      <p className="ig-next">
        Got your key?{" "}
        <Link className="link-quiet" href="/integrations">
          Plug it into your app →
        </Link>
      </p>
    </div>
  );
}
