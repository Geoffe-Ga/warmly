/**
 * Saving, replacing and deleting the person's provider key, and how it
 * syncs between their own devices (ADR-0023).
 */
import { describe, expect, it, vi } from "vitest";

import {
  KeyRefusedError,
  ProviderCredentials,
  SeveralKeysError,
} from "../../../src/ai/credentials";
import { newCredential } from "../../../src/domain/settings/credential";
import { OUTBOX, RECORDS, type StoredRecord } from "../../../src/storage/db";
import {
  MemoryRecordStore,
  StaleRecordError,
} from "../../../src/storage/record-store";
import {
  chooseVersion,
  keepAsNew,
  listCardConflicts,
} from "../../../src/sync/card-conflicts";
import { MemoryServer } from "../../../src/sync/testing/memory-server";
import { readRows } from "../storage/idb-snapshot";
import { OWNER, device } from "../sync/devices";

// A made-up key, built from parts so that nothing key-shaped is written
// down, even a false one (the secret scan would stop on it).
const KEY = ["sk", "CANARY", "abcdefghij", "1234"].join("-");
const OTHER_KEY = "sk-ant-CANARY-klmnopqrst-5678";
const AT = new Date("2026-12-13T09:00:00.000Z");
const LATER = new Date("2026-12-13T10:00:00.000Z");

function fresh(): { records: MemoryRecordStore; keys: ProviderCredentials } {
  const records = new MemoryRecordStore();
  return { records, keys: new ProviderCredentials(records) };
}

describe("the saved provider key (SEC-004, AC-22)", () => {
  it("is nothing to begin with", async () => {
    expect(await fresh().keys.saved()).toEqual([]);
  });

  it("is saved for the provider chosen, and only ever described", async () => {
    const { records, keys } = fresh();

    const label = await keys.save("openai", `  ${KEY}\n`, AT);

    expect(label).toMatchObject({
      provider: "openai",
      name: "OpenAI",
      ending: "1234",
    });
    expect(await keys.saved()).toEqual([label]);
    expect(JSON.stringify(await keys.saved())).not.toContain("CANARY");
    // The record holds the key as it was typed, less what surrounded it.
    expect(await records.list("provider-credential")).toEqual([
      {
        id: label.id,
        provider: "openai",
        key: KEY,
        updatedAt: AT.toISOString(),
      },
    ]);
  });

  it("is replaced in place, by a key for the same provider or the other", async () => {
    const { records, keys } = fresh();
    const first = await keys.save("openai", KEY, AT);

    const second = await keys.save("anthropic", OTHER_KEY, LATER);

    expect(second).toMatchObject({
      id: first.id,
      name: "Anthropic",
      ending: "5678",
    });
    expect(await records.list("provider-credential")).toEqual([
      {
        id: first.id,
        provider: "anthropic",
        key: OTHER_KEY,
        updatedAt: LATER.toISOString(),
      },
    ]);
  });

  it.each([
    ["", "empty"],
    ["   ", "empty"],
    ["two words", "not_a_key"],
  ])("refuses %j and stores nothing", async (typed, problem) => {
    const { records, keys } = fresh();

    const refused = await keys
      .save("openai", typed)
      .catch((error: unknown) => error);

    expect(refused).toBeInstanceOf(KeyRefusedError);
    expect(refused).toMatchObject({ problem });
    expect(await records.list("provider-credential")).toEqual([]);
  });

  it("never repeats a refused key in the error", async () => {
    const refused = await fresh()
      .keys.save("openai", "sk CANARY with spaces")
      .catch((error: unknown) => error);

    expect(String(refused)).not.toContain("CANARY");
    expect(JSON.stringify(refused)).not.toContain("CANARY");
  });

  it("refuses to replace when two keys are saved: the person deletes one first", async () => {
    const { records, keys } = fresh();
    await records.put("provider-credential", newCredential("openai", KEY, AT));
    await records.put(
      "provider-credential",
      newCredential("anthropic", OTHER_KEY, AT),
    );

    await expect(keys.save("openai", KEY)).rejects.toBeInstanceOf(
      SeveralKeysError,
    );

    const labels = await keys.saved();
    expect(labels.map((label) => label.name).sort()).toEqual([
      "Anthropic",
      "OpenAI",
    ]);
    expect([...labels].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      labels,
    );
  });

  it("does not write over a key that changed while it was being replaced", async () => {
    const { records, keys } = fresh();
    const saved = await keys.save("openai", KEY, AT);
    const list = records.list.bind(records);
    vi.spyOn(records, "list").mockImplementationOnce(async (kind) => {
      const found = await list(kind);
      // Sync brings another device's replacement in between.
      await records.put("provider-credential", {
        id: saved.id,
        provider: "anthropic",
        key: OTHER_KEY,
        updatedAt: LATER.toISOString(),
      });
      return found;
    });

    await expect(keys.save("openai", KEY, LATER)).rejects.toBeInstanceOf(
      StaleRecordError,
    );

    expect((await keys.saved())[0]).toMatchObject({ name: "Anthropic" });
  });

  it("is deleted for good, and deleting what is not there changes nothing", async () => {
    const { records, keys } = fresh();
    const saved = await keys.save("openai", KEY, AT);

    expect(await keys.remove(saved.id)).toBe(true);
    expect(await keys.remove(saved.id)).toBe(false);
    expect(await keys.remove("no-such-id")).toBe(false);

    expect(await keys.saved()).toEqual([]);
    expect(await records.deleted("provider-credential")).toEqual([saved.id]);
  });

  it("makes no network call and writes nothing to the console", async () => {
    const fetching = vi.spyOn(globalThis, "fetch");
    const logged = ["log", "info", "warn", "error", "debug"].map((method) =>
      vi.spyOn(console, method as "log").mockImplementation(() => undefined),
    );
    const { keys } = fresh();

    const saved = await keys.save("openai", KEY, AT);
    await keys.save("anthropic", OTHER_KEY, LATER);
    await keys.saved();
    await keys.remove(saved.id);

    expect(fetching).not.toHaveBeenCalled();
    for (const spy of logged) {
      expect(spy).not.toHaveBeenCalled();
    }
    vi.restoreAllMocks();
  });
});

describe("the key syncs only as ciphertext, among the account's own devices (AC-22, AC-05, SYNC-001)", () => {
  it("is stored and sent under its own type number, and the key is nowhere in what is stored or sent", async () => {
    const server = new MemoryServer();
    const a = await device(server);
    await new ProviderCredentials(a.store).save("openai", KEY, AT);
    await a.sync();

    const rows = await readRows<StoredRecord>(a.name, RECORDS);
    expect(rows.map((row) => row.type)).toEqual([7]);
    const stored = JSON.stringify([rows, await readRows(a.name, OUTBOX)]);
    expect(stored).not.toContain("CANARY");
    expect(stored).not.toContain("1234");
    const sent = server
      .pull(OWNER, "0")
      .changes.map((change) =>
        new TextDecoder().decode(change.payload ?? new Uint8Array()),
      )
      .join("");
    expect(sent).not.toContain("CANARY");
    expect(sent).not.toContain("openai");
  });

  it("gives another account nothing", async () => {
    const server = new MemoryServer();
    const a = await device(server);
    await new ProviderCredentials(a.store).save("openai", KEY, AT);
    await a.sync();

    expect(
      server.pull("00000000-0000-4000-8000-00000000beef", "0").changes,
    ).toEqual([]);
  });

  it("added on one device it appears on the other; replaced there it changes here; deleted here it goes there", async () => {
    const server = new MemoryServer();
    const [a, b] = [await device(server), await device(server)];
    const [onA, onB] = [
      new ProviderCredentials(a.store),
      new ProviderCredentials(b.store),
    ];

    const saved = await onA.save("openai", KEY, AT);
    await a.sync();
    await b.sync();
    expect(await onB.saved()).toEqual([saved]);

    await onB.save("anthropic", OTHER_KEY, LATER);
    await b.sync();
    await a.sync();
    expect(await onA.saved()).toEqual([
      {
        id: saved.id,
        provider: "anthropic",
        name: "Anthropic",
        ending: "5678",
      },
    ]);

    await onA.remove(saved.id);
    await a.sync();
    await b.sync();
    expect(await onB.saved()).toEqual([]);
    expect(await b.store.deleted("provider-credential")).toEqual([saved.id]);
  });

  it("is not read back as any other kind of record", async () => {
    const server = new MemoryServer();
    const first = await device(server);
    const saved = await new ProviderCredentials(first.store).save(
      "openai",
      KEY,
      AT,
    );

    const again = await device(server, undefined, { name: first.name });

    expect(await new ProviderCredentials(again.store).saved()).toEqual([saved]);
    expect(await again.store.get("journal-entry", saved.id)).toBeUndefined();
    expect(await again.store.unreadable("journal-entry")).toBe(0);
  });

  it("saved on two devices while apart leaves two keys, and neither is chosen for the person", async () => {
    const server = new MemoryServer();
    const [a, b] = [await device(server), await device(server)];
    const [onA, onB] = [
      new ProviderCredentials(a.store),
      new ProviderCredentials(b.store),
    ];
    await onA.save("openai", KEY, AT);
    await onB.save("anthropic", OTHER_KEY, AT);
    await a.sync();
    await b.sync();
    await a.sync();

    expect((await onA.saved()).map((label) => label.name).sort()).toEqual([
      "Anthropic",
      "OpenAI",
    ]);
    expect(await onA.saved()).toEqual(await onB.saved());

    const [, second] = await onA.saved();
    await onA.remove(second?.id ?? "");
    await a.sync();
    await b.sync();
    expect(await onB.saved()).toHaveLength(1);
  });

  it("replaced on two devices keeps both versions until the person chooses one", async () => {
    const server = new MemoryServer();
    const [a, b] = [await device(server), await device(server)];
    const [onA, onB] = [
      new ProviderCredentials(a.store),
      new ProviderCredentials(b.store),
    ];
    const saved = await onA.save("openai", KEY, AT);
    await a.sync();
    await b.sync();
    await onA.save("openai", `${KEY}-fromA`, LATER);
    await onB.save("anthropic", OTHER_KEY, LATER);
    await a.sync();
    await b.sync();

    const [conflict] = await listCardConflicts(b.store);
    expect(conflict).toMatchObject({
      record: "provider-credential",
      id: saved.id,
      kind: "edited",
    });
    // Nothing was chosen: this device still has its own version.
    expect((await onB.saved())[0]).toMatchObject({ name: "Anthropic" });

    if (conflict === undefined) {
      throw new Error("No conflict to settle");
    }
    await chooseVersion(b.store, conflict, "theirs");
    expect(await listCardConflicts(b.store)).toEqual([]);
    expect((await onB.saved())[0]).toMatchObject({
      name: "OpenAI",
      ending: "romA",
    });
  });

  it("deleted on one device and replaced on the other can be kept only as a new record", async () => {
    const server = new MemoryServer();
    const [a, b] = [await device(server), await device(server)];
    const [onA, onB] = [
      new ProviderCredentials(a.store),
      new ProviderCredentials(b.store),
    ];
    const saved = await onA.save("openai", KEY, AT);
    await a.sync();
    await b.sync();
    await onA.remove(saved.id);
    await onB.save("anthropic", OTHER_KEY, LATER);
    await a.sync();
    await b.sync();

    const [conflict] = await listCardConflicts(b.store);
    expect(conflict).toMatchObject({
      record: "provider-credential",
      kind: "deleted-elsewhere",
    });
    if (conflict === undefined) {
      throw new Error("No conflict to settle");
    }
    await keepAsNew(b.store, conflict, LATER);

    const [kept] = await onB.saved();
    expect(kept).toMatchObject({ name: "Anthropic", ending: "5678" });
    expect(kept?.id).not.toBe(saved.id);
    expect(await b.store.deleted("provider-credential")).toContain(saved.id);
  });
});
