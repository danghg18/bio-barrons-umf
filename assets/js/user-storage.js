/* Immediate cache + durable, owner-scoped outbox. No network access here. */
(function () {
  'use strict';
  if (window.BBUserStorage) return;
  const personal = window.BBPersonalRecords;
  const personalKey = key => !!personal?.isKey(key);
  const index = window.BB_QUIZ_INDEX || [];
  const keys = ['bb.study.v1', ...index.map(q => q.storageKey)];
  const auxiliary = index.map(q => q.storageKey + '.attempts.v1');
  const prefix = 'bb.user-cache.v1:';
  const recordPrefix = 'bb.user-record.v1:';
  const simulationPrefix = 'bb.simulation.v1:';
  const ackPrefix = 'bb.user-ack.v1:';
  const ownerKey = 'bb.cache-owner.v1';
  const memory = new Map();
  const unpersisted = new Set();
  const indexed = new Set(), simulationWrites = new Map();
  let simulationReady = Promise.resolve(), simulationEpoch = 0;
  let database, channel;
  let persistent = true;
  let owner = 'guest';
  const clone = value => value == null ? value : JSON.parse(JSON.stringify(value));
  const revision = () => Date.now().toString(36) + Math.random().toString(36).slice(2);
  const writer = revision();
  const scoped = (base, id) => base + encodeURIComponent(id) + ':';
  const recordName = (key, id = owner) => scoped(recordPrefix, id) + encodeURIComponent(key);
  const ackName = (key, id = owner) => scoped(ackPrefix, id) + encodeURIComponent(key);
  function read(key) {
    // Quota errors can reject writes while reads continue to succeed. A stale
    // disk value must never replace the newer session-only draft or tombstone.
    if (unpersisted.has(key) || indexed.has(key)) return memory.get(key) ?? null;
    try {
      const value = window.localStorage.getItem(key);
      if (value !== null) memory.set(key, value); else memory.delete(key);
      return value;
    } catch (_) { persistent = false; return memory.get(key) ?? null; }
  }
  function write(key, value, hasFallback = false) {
    if (value === null) memory.delete(key); else memory.set(key, value);
    try {
      if (value === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, value);
      unpersisted.delete(key);
    } catch (_) { if (!hasFallback) persistent = false; unpersisted.add(key); }
  }
  function parse(value, fallback) { try { return JSON.parse(value) || fallback; } catch (_) { return fallback; } }
  function metadata(id = owner) {
    const value = parse(read(prefix + id), null);
    return value && typeof value === 'object' && !Array.isArray(value)
      ? {...value, backups:Array.isArray(value.backups) ? value.backups : []}
      : {backups:[], imported:false};
  }
  function saveMetadata(value, id = owner) { write(prefix + id, JSON.stringify(value)); }
  function record(key, id = owner) {
    const saved = parse(read(recordName(key, id)), null);
    if (saved && Object.prototype.hasOwnProperty.call(saved, 'value')) return saved;
    // Preserve caches written by an earlier version of the adapter. New writes
    // override only their record; migration never rewrites unrelated records.
    const old = metadata(id);
    return {value:old.values?.[key] ?? null, revision:old.pending?.[key] || null};
  }
  function putRecord(key, value, pending, id = owner, base) {
    // Guest data has no cloud outbox. Keep its legacy record stable: adding a
    // per-tab writer/base makes identical writes trigger storage invalidations.
    const sync = id === 'guest' ? {} : {writer, ...(base !== undefined ? {base:clone(base)} : {})};
    // Hydration is not a new edit. Retain the original writer when payload,
    // outbox revision and merge base are unchanged, including across tabs.
    const name = recordName(key,id);
    const previousRaw = read(name), previous = parse(previousRaw,null);
    if (!unpersisted.has(name) && previous && equal(previous.value,value) && previous.revision === (pending || null) &&
        equal(previous.base,sync.base)) return;
    const raw = JSON.stringify({value:clone(value), revision:pending || null, ...sync});
    if (!key.startsWith(simulationPrefix)) return write(name,raw);
    // Once a run moves to IndexedDB keep all its edits, acknowledgements and
    // tombstones there. A smaller later write must not create two histories.
    if (indexed.has(name)) { memory.set(name,raw); unpersisted.add(name); }
    else write(name,raw,true);
    // Keep a failed edit and its outbox revision together across same-tab
    // navigation. Do not copy the whole cloud history into sessionStorage.
    try {
      const tab = window.sessionStorage;
      if (!unpersisted.has(name)) tab.removeItem(name);
      else if (id === 'guest' || pending || tab.getItem(name) !== null) tab.setItem(name,raw);
    } catch (_) { /* The in-memory copy is still available for export. */ }
    if (unpersisted.has(name)) saveSimulation(key,name,raw,previousRaw);
  }
  function recordLocation(key) {
    const name = recordName(key);
    if (!unpersisted.has(name)) return indexed.has(name) ? 'indexeddb' : 'local';
    try {
      if (memory.has(name) && window.sessionStorage.getItem(name) === memory.get(name)) return 'tab';
    } catch (_) { /* No readable handoff to the next page. */ }
    return 'memory';
  }
  // The secondary store holds the same atomic {value, revision, writer} as
  // localStorage. Never treat a successful request as a committed transaction.
  async function simulationTransaction(mode, request) {
    if (!database) {
      database = new Promise((resolve,reject) => {
        const open = window.indexedDB.open('bb.simulation-cache.v1',1);
        open.onupgradeneeded = () => open.result.createObjectStore('runs',{keyPath:'name'});
        open.onerror = () => reject(open.error);
        open.onblocked = () => reject(new Error('Simulation storage is blocked'));
        open.onsuccess = () => {
          const db = open.result;
          db.onversionchange = () => { db.close(); database = null; };
          resolve(db);
        };
      });
    }
    const db = await database;
    return new Promise((resolve,reject) => {
      const tx = db.transaction('runs',mode);
      const operation = request(tx.objectStore('runs'));
      tx.oncomplete = () => resolve(operation.result);
      tx.onabort = () => reject(tx.error);
    });
  }
  function saveSimulation(key,name,raw,previousRaw) {
    let committed = raw;
    const writing = simulationTransaction('readwrite',store => {
      // Cloud acknowledgements do not take the editor's Web Lock. Read and
      // reconcile inside the transaction so a late reply cannot erase an edit.
      const current = store.get(name);
      current.onsuccess = () => {
        const other = current.result?.raw;
        if (other && other !== previousRaw && other !== raw) {
          const saved = parse(other,null), next = parse(raw,null);
          if (saved?.value?.version !== 1 || saved.value.owner !== next.value.owner ||
              saved.value.id !== next.value.id) { store.transaction.abort(); return; }
          if (!next.revision && equal(next.value,parse(previousRaw,null)?.value)) {
            committed = other; return;
          }
          const merged = personal.merge(key,next.value,saved.value);
          if (equal(merged,saved.value)) { committed = other; return; }
          if (!equal(merged,next.value)) committed = JSON.stringify({...next,value:merged,
            revision:merged.owner === 'guest' ? null : revision()});
        }
        store.put({name,raw:committed});
      };
      return current;
    }).then(() => {
      if (memory.get(name) !== raw || simulationWrites.get(name) !== writing) return;
      memory.set(name,committed);
      indexed.add(name);
      unpersisted.delete(name);
      // Retire only the exact copy just superseded, after the commit.
      try {
        if (previousRaw && window.localStorage.getItem(name) === previousRaw) window.localStorage.removeItem(name);
      } catch (_) {}
      try { if (window.sessionStorage.getItem(name) === raw) window.sessionStorage.removeItem(name); } catch (_) {}
      if (committed !== raw) {
        announce('bb:cache-change',{reason:'external',key});
        if (pendingRevision(key,record(key))) announce('bb:cache-write',{owner,key});
      }
      channel?.postMessage(name);
    }).catch(() => { /* Keep the tab copy and the export warning. */ }).finally(() => {
      if (simulationWrites.get(name) !== writing) return;
      simulationWrites.delete(name);
      if (name === recordName(key)) announce('bb:simulation-change',{id:key.slice(simulationPrefix.length)});
    });
    simulationWrites.set(name,writing);
  }
  function flushSimulation(key) { return simulationWrites.get(recordName(key)); }
  function loadSimulation({name,raw}) {
    const draft = parse(raw,null), run = draft?.value;
    if (run?.version !== 1 || run.owner !== owner || typeof run.id !== 'string' ||
        name !== recordName(simulationPrefix + run.id) || unpersisted.has(name)) return false;
    const previous = read(name);
    if (previous === raw && indexed.has(name)) return false;
    const saved = parse(previous,null)?.value;
    if (saved && (saved.version !== 1 || saved.owner !== owner)) return false;
    if (saved?.deleted && !run.deleted) return false;
    if (run.status === 'active' && (saved?.status === 'completed' || saved?.revision > run.revision)) return false;
    memory.set(name,raw);
    indexed.add(name);
    return true;
  }
  async function refreshSimulation(key) {
    const epoch = simulationEpoch, name = recordName(key);
    if (!key.startsWith(simulationPrefix) || !database) return false;
    const row = await simulationTransaction('readonly',store => store.get(name)).catch(() => null);
    return !!row && epoch === simulationEpoch && loadSimulation(row);
  }
  function recoverSimulations(importGuest = false) {
    const epoch = ++simulationEpoch, id = owner;
    const readRuns = who => {
      const start = recordName(simulationPrefix,who);
      return simulationTransaction('readonly',store => store.getAll(window.IDBKeyRange.bound(start,start+'\uffff'))).catch(() => []);
    };
    simulationReady = (async () => {
      let available;
      try { available = personal && window.indexedDB; } catch (_) {}
      if (!available) { restoreSimulations(); return; }
      const rows = await readRuns(id);
      if (epoch !== simulationEpoch) return;
      for (const row of rows) loadSimulation(row);
      // Imports from the legacy, synchronous cache can finish before the
      // guest's overflow records are available. Only the first owner claims them.
      if (importGuest) {
        const guests = await readRuns('guest');
        if (epoch !== simulationEpoch || !canClaimGuestRecords()) return;
        for (const {name,raw} of guests) {
          const run = parse(raw,null)?.value;
          if (run?.version !== 1 || run.owner !== 'guest' || typeof run.id !== 'string') continue;
          const key = simulationPrefix + run.id;
          if (name === recordName(key,'guest')) set(key,personal.merge(key,{...run,owner:id},get(key)));
        }
      }
      const restored = restoreSimulations();
      await Promise.all(simulationWrites.values());
      if (epoch === simulationEpoch && (rows.length || importGuest || restored)) announce('bb:cache-change',{reason:'simulation-restore'});
    })();
  }
  function restoreSimulations() {
    if (!personal) return;
    const start = recordName(simulationPrefix);
    let names;
    try { names = Object.keys(window.sessionStorage).filter(name => name.startsWith(start)); }
    catch (_) { return; }
    for (const name of names) {
      let draft;
      try { draft = parse(window.sessionStorage.getItem(name),null); } catch (_) { continue; }
      const run = draft?.value;
      if (run?.version !== 1 || run.owner !== owner || typeof run.id !== 'string') continue;
      const key = simulationPrefix + run.id;
      if (name !== recordName(key)) continue;
      const saved = record(key);
      if (saved.value && (saved.value.version !== 1 || saved.value.owner !== owner)) continue;
      // Another tab may already have submitted or deleted this test.
      const merged = personal.merge(key,run,saved.value);
      if (equal(merged,saved.value) && !unpersisted.has(name)) {
        try { window.sessionStorage.removeItem(name); } catch (_) {}
        continue;
      }
      putRecord(key,merged,draft.revision);
    }
    return names.length > 0;
  }
  function pendingRevision(key, saved, id = owner) {
    return saved.revision && read(ackName(key, id)) !== saved.revision ? saved.revision : null;
  }
  function storedKeys() {
    const names = new Set(memory.keys());
    try {
      const storage = window.localStorage;
      for (let i = 0; i < storage.length; i++) { const name = storage.key(i); if (name) names.add(name); }
    } catch (_) { persistent = false; }
    return names;
  }
  function recordKeys(id = owner) {
    const names = new Set([...keys, ...auxiliary, ...Object.keys(metadata(id).values || {})]);
    const start = scoped(recordPrefix, id);
    storedKeys().forEach(name => {
      if (!name.startsWith(start)) return;
      try { names.add(decodeURIComponent(name.slice(start.length))); } catch (_) { /* Ignore an unrelated malformed key. */ }
    });
    return names;
  }
  function vault(id = owner) {
    const meta = metadata(id);
    const result = {...meta, values:{}, pending:{}};
    recordKeys(id).forEach(key => {
      const saved = record(key, id);
      if (saved.value !== null) result.values[key] = clone(saved.value);
      const pending = pendingRevision(key, saved, id);
      if (pending) result.pending[key] = pending;
    });
    return result;
  }
  function announce(type, detail) { document.dispatchEvent(new CustomEvent(type, {detail})); }
  function mirror(key, value) {
    if (read(ownerKey) !== owner) return;
    if (keys.includes(key) || auxiliary.includes(key)) write(key, value === null ? null : JSON.stringify(value));
  }
  function mirrors(id = owner) {
    [...keys, ...auxiliary].forEach(key => mirror(key, record(key, id).value));
  }
  function dropOtherMemory() {
    for (const key of memory.keys()) {
      const privateKey = key.startsWith(prefix) || key.startsWith(recordPrefix) || key.startsWith(ackPrefix);
      const ownKey = key === prefix + owner || key.startsWith(scoped(recordPrefix, owner)) || key.startsWith(scoped(ackPrefix, owner));
      if (privateKey && !ownKey) { memory.delete(key); unpersisted.delete(key); indexed.delete(key); }
    }
  }
  // A previous guest may have used an older version of the site that only wrote
  // raw keys. Import their latest mirrors before consumers initialize.
  const previousOwner = read(ownerKey);
  if (!previousOwner || previousOwner === 'guest') {
    [...keys, ...auxiliary].forEach(key => putRecord(key, parse(read(key), null), null));
    recoverSimulations();
  }
  // Page boot must not change another authenticated tab's identity or mirrors.
  if (!previousOwner) write(ownerKey, owner);
  try {
    channel = new window.BroadcastChannel('bb.simulation-cache.v1');
    channel.onmessage = async ({data:name}) => {
      if (typeof name !== 'string' || !name.startsWith(recordName(simulationPrefix))) return;
      let key;
      try { key = decodeURIComponent(name.slice(scoped(recordPrefix,owner).length)); } catch (_) { return; }
      if (await refreshSimulation(key)) announce('bb:cache-change',{reason:'external',key});
    };
  } catch (_) { /* Web Locks still refresh the record before editing. */ }
  function get(key) { return clone(record(key).value); }
  function set(key, value) {
    if (read(ownerKey) && read(ownerKey) !== owner) return false;
    const syncable = owner !== 'guest' && (keys.includes(key) || key.startsWith('note:') || personalKey(key));
    // One atomic localStorage write owns one value and its pending revision.
    // Concurrent changes to distinct notes/quizzes cannot overwrite each other.
    const saved = record(key);
    const old = saved.value;
    // A stale consumer in another tab may submit a whole snapshot before its
    // storage invalidation arrives. Retain the displaced pending branch before
    // replacing it; neither a cloud CAS nor later hydration can recover it.
    if (syncable && !personalKey(key) && pendingRevision(key,saved) && saved.writer !== writer &&
        JSON.stringify(old) !== JSON.stringify(value)) backup(key,old,'concurrent-tab-before-write');
    if (personalKey(key) && old?.deleted) value = personal.merge(key, old, value);
    if (personalKey(key) && JSON.stringify(old) === JSON.stringify(value)) return true;
    putRecord(key, value, syncable ? revision() : null, owner,
      personalKey(key) ? undefined : pendingRevision(key,saved) ? saved.base : old);
    mirror(key, value);
    announce('bb:cache-write', {key, owner});
    return true;
  }
  function importableGuestRecord(key, value, values) {
    // A visitor's bulk clear is local to that identity. Import surviving records,
    // never a command that would clear unrelated, already-existing account data.
    if (key.startsWith('bb.highlight-clear.v1:') || key.startsWith('bb.analytics-clear.v1:')) return false;
    if (value.deleted) return true;
    const highlight = key.startsWith('bb.highlight.v1:');
    const analytics = key.startsWith('bb.analytics.v1:');
    if (!highlight && !analytics) return true;
    const quiz = key.startsWith('bb.analytics.v1:metadata:') ? value.key : value.storageKey;
    return Object.entries(values).every(([barrierKey, barrier]) => {
      const applies = highlight ? barrierKey.startsWith('bb.highlight-clear.v1:') && (barrier.chapterNum === null || Number(barrier.chapterNum) === Number(value.chapterNum))
        : barrierKey.startsWith('bb.analytics-clear.v1:') && (!barrier.quizKey || barrier.quizKey === quiz);
      return !applies || (value.clearIds || []).includes(barrier.id);
    });
  }
  function activate(id) {
    id = id || 'guest';
    if (id === owner && read(ownerKey) === id) return;
    const guest = metadata('guest');
    const target = metadata(id);
    let importGuest = false;
    if (id !== 'guest' && !target.imported) {
      if (!guest.claimedBy) {
        // Never attach guest tests to an account if the claim itself could
        // disappear on reload, allowing a different account to claim them too.
        guest.claimedBy = id;
        saveMetadata(guest, 'guest');
        importGuest = !unpersisted.has(prefix + 'guest');
      }
      if (importGuest) {
        const guestValues = vault('guest').values;
        [...new Set([...keys, ...recordKeys('guest')])].forEach(key => {
          const saved = record(key, 'guest').value;
          if (saved == null) return;
          if (personalKey(key)) {
            if (!importableGuestRecord(key,saved,guestValues)) return;
            const imported = key.startsWith(simulationPrefix) ? {...saved, owner:id} : saved;
            putRecord(key, personal.merge(key, record(key,id).value, imported), revision(), id);
          } else if (keys.includes(key) && record(key, id).value == null) putRecord(key, saved, null, id);
        });
      }
      if (!unpersisted.has(prefix + 'guest')) {
        target.imported = true;
        saveMetadata(target, id);
      }
    }
    owner = id;
    write(ownerKey, owner);
    recoverSimulations(importGuest);
    mirrors();
    dropOtherMemory();
    announce('bb:cache-owner-change', {owner});
    announce('bb:cache-change', {reason:'identity'});
  }
  function backup(key, value, reason) {
    if (value == null) return;
    const data = metadata();
    const serialized = JSON.stringify(value);
    if (data.backups.some(item => item.key === key && item.reason === reason && JSON.stringify(item.value) === serialized)) return;
    data.backups.push({key, value:clone(value), reason, at:new Date().toISOString()});
    saveMetadata(data);
  }
  function hydrate(remote, skip = new Set()) {
    if (read(ownerKey) !== owner) return false;
    const all = new Set([...recordKeys(), ...Object.keys(remote)]);
    all.forEach(key => {
      if (skip.has(key) || auxiliary.includes(key) || (!personalKey(key) && key.startsWith(simulationPrefix))) return;
      const incoming = remote[key];
      const saved = record(key);
      const local = saved.value;
      if (personalKey(key)) {
        if (local != null && local.version !== 1) { if (incoming != null) backup(key,incoming,'cloud-with-unsupported-local'); return; }
        if (incoming != null && incoming.version !== 1) { backup(key, incoming, 'unsupported-cloud-version'); return; }
        if (key.startsWith('bb.analytics.v1:attempt:') && local != null && incoming != null && personal.stable(local) !== personal.stable(incoming)) backup(key,local,'immutable-attempt-conflict');
        const merged = personal.merge(key, local, incoming);
        if (merged == null) return;
        if (local != null && incoming != null && key.startsWith(simulationPrefix) && !equal(local,incoming)) backup(key, local, 'device-before-merge');
        const needsWrite = incoming == null || personal.stable(merged) !== personal.stable(incoming);
        putRecord(key, merged, needsWrite ? (pendingRevision(key,saved) || revision()) : null);
        return;
      }
      acceptState(key, incoming ?? null, undefined, undefined, false);
    });
    mirrors();
    announce('bb:cache-change', {reason:'cloud'});
  }
  function entries(start = '') {
    const result = [];
    for (const key of recordKeys()) {
      if (!key.startsWith(start)) continue;
      const value = record(key).value;
      if (value !== null) result.push([key,clone(value)]);
    }
    return result;
  }
  function canClaimGuestRecords() {
    const claim = metadata('guest').claimedBy;
    return owner !== 'guest' && read(ownerKey) === owner && (!claim || claim === owner);
  }
  function claimGuestRecords(records) {
    if (!canClaimGuestRecords()) return false;
    const guest = metadata('guest'); guest.claimedBy = owner; saveMetadata(guest,'guest');
    if (unpersisted.has(prefix + 'guest')) return false;
    const guestValues = vault('guest').values;
    for (const [key,value] of Object.entries(records)) {
      if (!personalKey(key) || !importableGuestRecord(key,value,guestValues)) continue;
      const existing = get(key);
      if (key.startsWith('bb.analytics.v1:attempt:') && existing != null) {
        if (personal.stable(existing) !== personal.stable(value)) backup(key,value,'guest-attempt-conflict');
        continue;
      }
      set(key,personal.merge(key,existing,value));
    }
    return true;
  }
  function acceptPersonal(key, value, pending) {
    if (read(ownerKey) !== owner || !personalKey(key)) return false;
    const saved = record(key);
    if (key.startsWith('bb.analytics.v1:attempt:') && saved.value != null && personal.stable(saved.value) !== personal.stable(value)) backup(key,saved.value,'immutable-attempt-conflict');
    const merged = personal.merge(key,saved.value,value);
    const changedDuringRequest = pending && pendingRevision(key,saved) && pendingRevision(key,saved) !== pending;
    const needsWrite = (!key.startsWith('bb.analytics.v1:attempt:') && changedDuringRequest) || personal.stable(merged) !== personal.stable(value);
    putRecord(key, merged, needsWrite ? (pendingRevision(key,saved) || revision()) : null);
    if (!equal(saved.value,merged)) announce('bb:cache-change', {reason:'personal-cloud',key});
    else if (pending && key.startsWith(simulationPrefix) && !needsWrite) announce('bb:simulation-change',{id:merged.id});
    return true;
  }
  function stable(value) { return value && typeof value === 'object'
    ? Array.isArray(value) ? '[' + value.map(stable).join(',') + ']'
      : '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}'
    : JSON.stringify(value); }
  function equal(a,b) { return stable(a) === stable(b); }
  // Three-way merge only at semantic boundaries. A question's answer/verified
  // fields and a note body are indivisible; never synthesize an unchosen answer.
  function mergeState(key, base, local, remote) {
    let conflict = false;
    function merge(b,l,r,path = '') {
      if (equal(l,r) || equal(r,b)) return clone(l);
      if (equal(l,b)) return clone(r);
      if (path.endsWith('.completedSections') && Array.isArray(l) && Array.isArray(r)) {
        const previous = Array.isArray(b) ? b : [];
        return [...new Set([...l,...r])].filter(item => !previous.includes(item) || (l.includes(item) && r.includes(item)));
      }
      const object = v => v && typeof v === 'object' && !Array.isArray(v);
      const atomic = key.startsWith('note:') || /^questions\.[^.]+$/.test(path) || path === 'lastVisited';
      if (!atomic && object(l) && object(r)) {
        const result = {};
        for (const k of new Set([...Object.keys(b || {}),...Object.keys(l),...Object.keys(r)])) {
          const value = merge(b?.[k],l[k],r[k],path ? path + '.' + k : k);
          if (value !== undefined) Object.defineProperty(result,k,{value,enumerable:true,writable:true,configurable:true});
        }
        return result;
      }
      conflict = true;
      return clone(r); // retain the accepted cloud value; save the other branch below
    }
    const value = key.startsWith('note:')
      ? {...remote,body:merge(base?.body,local?.body,remote?.body,'body')} : merge(base,local,remote);
    if (conflict) { backup(key,local,'concurrent-local-conflict'); backup(key,remote,'concurrent-cloud-conflict'); }
    return value;
  }
  function acceptState(key, incoming, pending, sent, notify = true) {
    if (read(ownerKey) !== owner) return false;
    const saved = record(key), local = saved.value;
    const dirty = pendingRevision(key,saved);
    // A successful write is the base for any edits made while it was in flight.
    const base = sent !== undefined ? sent : saved.base;
    let merged;
    if (dirty) merged = incoming == null ? local : mergeState(key,base,local,incoming);
    else if (pending && !equal(local,sent)) return false; // newer acknowledged cross-tab state
    else {
      merged = incoming ?? local;
      if (local != null && incoming != null && !equal(local,incoming)) backup(key,local,'local-before-cloud');
    }
    if (merged == null) return true;
    putRecord(key,merged,!equal(merged,incoming) ? (dirty || revision()) : null,owner,incoming);
    mirror(key,merged);
    if (notify && !equal(local,merged)) announce('bb:cache-change',{reason:'cloud',key});
    return true;
  }
  function acknowledge(key, pending) {
    // Acknowledgements have a separate key: a response for revision A can never
    // rewrite/delete a newer record B produced while the request was in flight.
    if (record(key).revision === pending) write(ackName(key), pending);
  }
  window.addEventListener('storage', async event => {
    if (event.key === ownerKey || event.key === null) {
      const latestOwner = read(ownerKey);
      if (latestOwner !== owner) {
        const verified = window.BBAuth?.getState().user?.id;
        owner = verified && verified === latestOwner ? verified : 'guest';
        dropOtherMemory();
        if (owner === latestOwner) recoverSimulations();
        else ++simulationEpoch;
        announce('bb:cache-owner-change', {owner});
        announce('bb:cache-change', {reason:'identity'});
      }
    }
    const ownRecord = event.key?.startsWith(scoped(recordPrefix, owner));
    const ownAck = event.key?.startsWith(scoped(ackPrefix, owner));
    if (event.key === prefix + owner || ownRecord || ownAck || keys.includes(event.key) || event.key === null) {
      if (read(ownerKey) !== owner) return;
      // Storage events are queued and may carry an obsolete newValue. The
      // canonical current record is always read again by consumers.
      let key;
      if (ownRecord || ownAck) {
        try { key = decodeURIComponent(event.key.slice(scoped(ownRecord ? recordPrefix : ackPrefix,owner).length)); } catch (_) {}
      } else if (keys.includes(event.key)) key = event.key;
      // Another tab can retire a full localStorage snapshot after moving it.
      // Resolve the new location before telling the player the run disappeared.
      if (ownRecord && key?.startsWith(simulationPrefix) && event.newValue === null) {
        const epoch = simulationEpoch;
        await refreshSimulation(key);
        if (epoch !== simulationEpoch || read(ownerKey) !== owner) return;
      }
      announce('bb:cache-change', {reason:'external',key});
      announce('bb:cache-write', {owner,key});
    }
  });
  window.BBUserStorage = {
    get, set, activate, hydrate, acknowledge, entries, canClaimGuestRecords, claimGuestRecords, acceptPersonal, acceptState, recordLocation,
    simulationsReady: () => simulationReady, flushSimulation, refreshSimulation,
    owner: () => owner,
    snapshot: () => clone(vault()),
    pending: key => pendingRevision(key,record(key)),
    canPersist: () => persistent,
    keys: () => keys.slice(),
    authStorage: {getItem:read, setItem:write, removeItem:key => write(key, null)}
  };
}());
