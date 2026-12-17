// The people who can call V (docs/design.md, Phone calls). Each of the game's contacts has a phase that waits
// for a fact, rings the phone, shows the caller and says when V answered, rejected, or the call ended; a quest
// only sets and waits for the facts. What a call needs is read from the contact's own scene
// (base\quest\holocalls\<who>\<who>_holocall.scene), so EDGEquest ships no game data. Kept in EDGEquest's
// cache folder, made again when the game changes.

import * as fs from "fs";
import * as path from "path";
import type { BridgeClient } from "./bridgeClient";
import type { Json } from "./graph";
import { gameKey, listGameFiles } from "./questIndex";

export interface Contact {
  /** The short name a story calls them by: "judy", "mr_hands", "reggie". The scene's file name. */
  id: string;
  /** The name in the facts, nearly always the id: holo_<fact>_calls_v_start_activate. */
  fact: string;
  /** Where the game keeps the caller's figure: a spawn set's NodeRef and entry ("#judy_holo", "judy_holo"). */
  node: string;
  entry: string;
  voiceTag: string;
  /** V can reject their call. Phantom Liberty's contacts cannot be rejected. */
  rejectable: boolean;
  /** Their journal entry ("contacts/judy"): the index has their full name by it. */
  journal?: string;
}

const ContactScene = /\\holocalls\\[^\\]+\\([a-z0-9_]+)_holocall\.scene$/i;
const value = (x: Json): Json => (x && typeof x === "object" && "$value" in x ? x.$value : x);

/** A contact from their own holocall scene; undefined when they cannot call V with a picture (voice-only
 *  contacts, and those only found in their own quest). */
export function readContact(scenePath: string, root: Json): Contact | undefined {
  const id = ContactScene.exec(scenePath)?.[1].toLowerCase();
  const actor = (root?.actors ?? []).find((a: Json) => a.acquisitionPlan === "spawnSet" && String(value(a.spawnSetParams?.reference) ?? "").startsWith("#"));
  if (!id || !actor) return undefined;
  const facts = new Set<string>();
  let journal: string | undefined;
  const walk = (x: Json): void => {
    if (!x || typeof x !== "object") return;
    if (typeof x.factName === "string") facts.add(x.factName);
    else if (x.factName) facts.add(String(value(x.factName)));
    if (x.$type === "questCallContact_NodeType") {
      const caller = x.caller?.Data?.realPath ?? x.caller?.realPath;
      if (typeof caller === "string" && caller !== "contacts/player") journal ??= caller;
    }
    for (const v of Array.isArray(x) ? x : Object.values(x)) walk(v);
  };
  walk(root.sceneGraph);
  // One contact can have several figures (Delamain's moods), and a name of its own in the facts (Frank's is
  // frank_nostra): the one named as the file, else the first that starts and ends a call.
  const names = [...facts].map((f) => /^holo_(.+)_calls_v_start_done$/.exec(f)?.[1]).filter((n): n is string => !!n && facts.has(`holo_${n}_calls_v_end_done`));
  const fact = names.find((n) => n === id) ?? names[0];
  if (!fact) return undefined;
  return {
    id, fact, node: String(value(actor.spawnSetParams.reference)), entry: String(value(actor.spawnSetParams.entryName)),
    voiceTag: String(value(actor.voicetagId?.id) ?? "0"), rejectable: facts.has(`holo_${fact}_calls_v_rejectable`), ...(journal ? { journal } : {}),
  };
}

const CacheVersion = 1;
const cacheFile = (cacheDir: string) => path.join(cacheDir, "contacts.json");

/** The contacts read before, if any (for pickers that cannot wait for the game). */
export function loadContacts(cacheDir: string): { key: string; contacts: Contact[] } | undefined {
  try {
    const c = JSON.parse(fs.readFileSync(cacheFile(cacheDir), "utf8")) as { version: number; key: string; contacts: Contact[] };
    return c.version === CacheVersion && Array.isArray(c.contacts) ? { key: c.key, contacts: c.contacts } : undefined;
  } catch {
    return undefined;
  }
}

/** Everyone who can call V, from the game (about 5 s the first time). */
export async function gameContacts(bridge: BridgeClient, cacheDir: string): Promise<Contact[]> {
  const key = await gameKey(bridge);
  const cached = loadContacts(cacheDir);
  if (cached?.key === key) return cached.contacts;
  const contacts: Contact[] = [];
  for (const p of await listGameFiles(bridge, "_holocall.scene")) {
    if (!ContactScene.test(p) || /\\versions\\/i.test(p)) continue;
    const c = readContact(p, JSON.parse((await bridge.toJson(p)).json ?? "null")?.Data?.RootChunk);
    if (c && !contacts.some((x) => x.id === c.id)) contacts.push(c);
  }
  if (!contacts.length) throw new Error("No phone contacts were found in the game.");
  contacts.sort((a, b) => a.id.localeCompare(b.id));
  fs.mkdirSync(cacheDir, { recursive: true });
  fs.writeFileSync(cacheFile(cacheDir), JSON.stringify({ version: CacheVersion, key, contacts }));
  return contacts;
}

const plain = (s: string) => s.toLowerCase().replace(/["'.]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");

/** A contact's name as the game shows it ("Regina Jones"), from the quest index. Until that is built, in words
 *  from their id, or from their journal entry when it says more ("reggie" is contacts/regina_jones). */
export function contactName(c: Contact, names?: Record<string, { text?: string }>): string {
  const text = c.journal && names?.[c.journal]?.text;
  if (text) return text;
  const entry = c.journal?.split("/").pop() ?? "";
  const from = !/\d/.test(entry) && entry.split("_").length > c.id.split("_").length ? entry : c.id;
  return from.split("_").map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(" ");
}

/** The contact a story means by call: their id, full name, or a part of their name only they have
 *  ("Regina", "El Capitan"). */
export function findContact(contacts: Contact[], call: string, names?: Record<string, { text?: string }>): Contact | undefined {
  const want = plain(call);
  if (!want) return undefined;
  const exact = contacts.find((c) => c.id === want || c.fact === want) ?? contacts.find((c) => plain(contactName(c, names)) === want || (c.journal && plain(c.journal.split("/").pop()!) === want));
  if (exact) return exact;
  const part = contacts.filter((c) => `_${plain(contactName(c, names))}_${c.journal ? `${plain(c.journal.split("/").pop()!)}_` : ""}`.includes(`_${want}_`));
  return part.length === 1 ? part[0] : undefined;
}
