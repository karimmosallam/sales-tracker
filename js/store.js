// Data layer. Loads all of the user's rows into memory (a personal app has a few thousand rows
// at most), keeps a copy in localStorage for offline reading, and writes straight to the backend.
// Backend = Supabase when configured, otherwise a local demo backend (localStorage).

import { SUPABASE_URL, SUPABASE_ANON_KEY, DEMO } from './config.js';

export const TABLES = [
  'employers', 'targets', 'areas', 'product_lines', 'companies', 'people', 'competitors',
  'projects', 'project_parties', 'quotations', 'quotation_revisions',
  'purchase_orders', 'invoices', 'collections', 'activities', 'competitor_prices',
  'project_stage_history',
];

// Pinned copy of supabase-js inside the app (works offline, no CDN at start). See vendor/README.md.
const SUPABASE_LIB = '../vendor/supabase-js-2.120.1.mjs';

// Tables whose rows carry employer_id and follow the Current/All employer switch.
export const EMPLOYER_TABLES = ['product_lines', 'companies', 'projects', 'quotations', 'purchase_orders', 'activities', 'targets'];
// Companies keep the employer they were added under, but are shown under every employer:
// contacts are his own and move with him from Employer A to Employer B. Quotes, POs, target stay per employer.
export const FILTERED_TABLES = EMPLOYER_TABLES.filter((t) => t !== 'companies');

// Order to write tables so references exist first (restore from a full backup).
export const RESTORE_ORDER = ['employers', 'targets', 'areas', 'product_lines', 'companies', 'people', 'competitors',
  'projects', 'project_parties', 'quotations', 'quotation_revisions', 'purchase_orders', 'invoices', 'collections',
  'activities', 'competitor_prices', 'project_stage_history'];

// Columns the database computes; never send them on insert/update.
const COMPUTED = { quotation_revisions: ['net_value'] };

const CACHE_KEY = 'st-cache-v1';
const DEMO_KEY = 'st-demo-v1';
// Where supabase-js keeps the login on this device. Same as its default name, so existing logins stay valid.
export const AUTH_KEY = SUPABASE_URL ? `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token` : '';
const SIGN_OUT_WAIT = 5000; // ms to wait for the server before signing out on this device anyway

const DEFAULT_SETTINGS = {
  base_currency: 'EGP', target_basis: 'invoiced', default_follow_up: '1w', stale_days: 14,
  morning_time: '08:00', review_day: 5, review_time: '17:00', timezone: 'Africa/Cairo',
  current_employer_id: null, motivation_lines: '',
};

const DEFAULT_AREAS = [
  ['New Cairo (Tagamoa)', 'Cairo'], ['New Capital', 'Cairo'], ['6th of October', 'Cairo'],
  ['Sheikh Zayed', 'Cairo'], ['Nasr City', 'Cairo'], ['Downtown', 'Cairo'], ['Giza', 'Cairo'],
  ['Sharm El Sheikh', 'Coast and Sinai'], ['Hurghada', 'Coast and Sinai'], ['South Sinai', 'Coast and Sinai'],
  ['North Coast', 'Coast and Sinai'], ['Ras El Hekma', 'Coast and Sinai'], ['Alamein', 'Coast and Sinai'],
  ['Alexandria', 'Other'], ['Delta', 'Other'], ['Upper Egypt', 'Other'], ['Suez Canal', 'Other'],
];

const uuid = () => crypto.randomUUID();
const now = () => new Date().toISOString();

function clean(table, row) {
  const out = { ...row };
  for (const c of COMPUTED[table] || []) delete out[c];
  for (const k of Object.keys(out)) if (out[k] === '' || out[k] === undefined) out[k] = null;
  return out;
}

// ---------------- Supabase backend ----------------
export class SupabaseBackend {
  async init() {
    const { createClient } = await import(SUPABASE_LIB);
    this.sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: AUTH_KEY },
    });
  }
  /**
   * The login on this device. The access token lasts about an hour and needs the network to renew, so
   * supabase-js reports no session when it is expired and the network is down. The stored login then still
   * says who the user is, which is enough to open the offline copy. A login the server refuses is not used.
   */
  async session() {
    if (!navigator.onLine) return this.storedSession();
    const { data, error } = await this.sb.auth.getSession();
    if (data.session) return data.session;
    return error?.name === 'AuthRetryableFetchError' ? this.storedSession() : null;
  }
  storedSession() {
    try {
      const s = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null');
      return s?.user?.id && s.refresh_token ? s : null;
    } catch { return null; }
  }
  async signIn(email, password) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }
  // Always signs out on this device. supabase-js keeps the login when the server cannot be reached,
  // so the login and the offline copy are removed here whatever the server call did.
  async signOut() {
    let timer;
    try {
      if (navigator.onLine) {
        await Promise.race([this.sb.auth.signOut(), new Promise((res) => { timer = setTimeout(res, SIGN_OUT_WAIT); })]);
      }
    } catch (e) {
      console.warn('Server sign-out failed; signed out on this device', e);
    } finally {
      clearTimeout(timer);
      localStorage.removeItem(AUTH_KEY);
      localStorage.removeItem(CACHE_KEY);
    }
  }

  /** includeDeleted: soft-deleted rows too (backup needs them, or a live row could point at a missing parent). */
  async selectAll(table, { includeDeleted = false } = {}) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      let q = this.sb.from(table).select('*');
      if (!includeDeleted) q = q.is('deleted_at', null);
      const { data, error } = await q.order('id').range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) return rows;
    }
  }
  /** exists=true -> UPDATE only the given columns (a partial upsert would fail NOT NULL checks). */
  async upsert(table, row, exists = false) {
    const r = clean(table, row);
    const q = exists
      ? this.sb.from(table).update(r).eq('id', r.id)
      : this.sb.from(table).insert(r);
    const { data, error } = await q.select().single();
    if (error) throw error;
    return data;
  }
  async upsertMany(table, rows) {
    // Bulk upsert sends one column list for the whole batch, so rows with different columns
    // are grouped first; otherwise missing columns would be overwritten with null/default.
    const groups = new Map();
    for (const r of rows.map((x) => clean(table, x))) {
      const k = Object.keys(r).sort().join(',');
      (groups.get(k) || groups.set(k, []).get(k)).push(r);
    }
    const out = [];
    for (const g of groups.values()) {
      for (let i = 0; i < g.length; i += 500) {
        const { data, error } = await this.sb.from(table).upsert(g.slice(i, i + 500)).select();
        if (error) throw error;
        out.push(...data);
      }
    }
    return out;
  }
  async softDelete(table, id) {
    const { error } = await this.sb.from(table).update({ deleted_at: now() }).eq('id', id);
    if (error) throw error;
  }
  async softDeleteMany(table, ids) {
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await this.sb.from(table).update({ deleted_at: now() }).in('id', ids.slice(i, i + 100));
      if (error) throw error;
    }
  }
  async getSettings() {
    // Without this, supabase-js first retries an expired login for about 25 seconds.
    if (!navigator.onLine) throw new Error('You are offline.');
    await this.sb.rpc('seed_defaults');
    const { data, error } = await this.sb.from('settings').select('*').single();
    if (error) throw error;
    return data;
  }
  async saveSettings(patch) {
    const { data, error } = await this.sb.from('settings').update(patch).eq('user_id', patch.user_id).select().single();
    if (error) throw error;
    return data;
  }
  async uploadCard(path, blob) {
    const uid = (await this.session()).user.id;
    const full = `${uid}/${path}`;
    const { error } = await this.sb.storage.from('cards').upload(full, blob, { upsert: true, contentType: 'image/jpeg' });
    if (error) throw error;
    return full;
  }
  async cardUrl(path) {
    const { data } = await this.sb.storage.from('cards').createSignedUrl(path, 3600);
    return data?.signedUrl;
  }
  get client() { return this.sb; }
}

// ---------------- Demo backend (this browser only) ----------------
class LocalBackend {
  async init() {
    this.db = JSON.parse(localStorage.getItem(DEMO_KEY) || 'null') || { settings: null };
    for (const t of TABLES) this.db[t] ||= [];
    if (!this.db.areas.length) {
      this.db.areas = DEFAULT_AREAS.map(([name, region], i) => ({ id: uuid(), name, region, sort: i, created_at: now(), updated_at: now() }));
    }
    this.db.settings ||= { user_id: 'demo', ...DEFAULT_SETTINGS };
    this.db.settings.motivation_lines ??= ''; // demo data saved before 0.2.11
    this.persist();
  }
  persist() { localStorage.setItem(DEMO_KEY, JSON.stringify(this.db)); }
  async session() { return { user: { id: 'demo', email: 'demo@local' } }; }
  async signIn() {}
  async signOut() {}
  async selectAll(table, { includeDeleted = false } = {}) { return this.db[table].filter((r) => includeDeleted || !r.deleted_at); }
  _calc(table, r) {
    if (table === 'quotation_revisions') {
      r.net_value = Math.round(Number(r.gross_value) * (1 - (Number(r.discount_pct) || 0) / 100) * 100) / 100;
    }
    return r;
  }
  async upsert(table, row) {
    const list = this.db[table];
    const r = clean(table, row);
    r.id ||= uuid();
    const i = list.findIndex((x) => x.id === r.id);
    const old = i >= 0 ? list[i] : null;
    // Mirror the database column defaults that the forms do not send (schema.sql).
    const defaults = old ? {} : table === 'projects' ? { stage: 'design_spec', status: 'open' } : table === 'quotations' ? { status: 'sent' } : {};
    const merged = this._calc(table, { ...defaults, ...(old || { created_at: now() }), ...r, updated_at: now() });
    if (i >= 0) list[i] = merged; else list.push(merged);
    if (table === 'projects') this._history(old, merged);
    this.persist();
    return merged;
  }
  /** Same as the database trigger log_project_stage (schema.sql), for demo mode. */
  _history(old, p) {
    if (old && old.stage === p.stage && old.status === p.status) return;
    const t = now();
    this.db.project_stage_history.push({
      id: uuid(), project_id: p.id, from_stage: old?.stage ?? null, to_stage: p.stage,
      from_status: old?.status ?? null, to_status: p.status ?? 'open',
      changed_at: old ? t : (p.created_at || t), created_at: t, updated_at: t,
    });
  }
  async upsertMany(table, rows) {
    const out = [];
    for (const r of rows) out.push(await this.upsert(table, r));
    return out;
  }
  async softDelete(table, id) { await this.upsert(table, { id, deleted_at: now() }); }
  async softDeleteMany(table, ids) { for (const id of ids) await this.softDelete(table, id); }
  async getSettings() { return this.db.settings; }
  async saveSettings(patch) { Object.assign(this.db.settings, patch); this.persist(); return this.db.settings; }
  async uploadCard(path, blob) {
    // Demo only: keep the photo as a data URL.
    const url = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    return url;
  }
  async cardUrl(path) { return path; }
}

// ---------------- Store ----------------
export const store = {
  // Tests run on the demo backend even though config.js now holds the real Supabase keys.
  backend: (DEMO || globalThis.__ST_FORCE_DEMO) ? new LocalBackend() : new SupabaseBackend(),
  data: Object.fromEntries(TABLES.map((t) => [t, []])),
  settings: { ...DEFAULT_SETTINGS },
  employerFilter: localStorage.getItem('st-employer-filter') || 'current', // 'current' | 'all'
  online: navigator.onLine,
  listeners: new Set(),

  async init() { await this.backend.init(); },
  session() { return this.backend.session(); },

  /** Load everything. Falls back to the offline cache when the network fails. */
  // A load that started before a save finished must not replace what was just saved.
  writes: 0,
  loadSeq: 0,
  async loadAll({ again = true } = {}) {
    this.uid = (await this.backend.session().catch(() => null))?.user?.id; // owner of the offline copy
    const seq = ++this.loadSeq;
    const writesAtStart = this.writes;
    let settings, results;
    try {
      settings = { ...DEFAULT_SETTINGS, ...(await this.backend.getSettings()) };
      results = await Promise.all(TABLES.map((t) => this.backend.selectAll(t)));
    } catch (e) {
      if (seq !== this.loadSeq) return;
      if (this.ready) { this.online = false; this.emit({ refresh: true }); return; } // keep what is on screen
      const uid = (await this.backend.session().catch(() => null))?.user?.id;
      if (!this.readCache(uid)) throw e;
      this.online = false;
      this.emit();
      return;
    }
    if (seq !== this.loadSeq) return; // a newer load is running
    if (this.writes !== writesAtStart) { // saved something meanwhile: load again once
      if (again) return this.loadAll({ again: false });
      return;
    }
    this.settings = settings;
    TABLES.forEach((t, i) => { this.data[t] = results[i]; });
    this.online = true;
    this.ready = true;
    this.writeCache();
    this.emit({ refresh: true });
  },

  /**
   * Fast start: show the offline copy of the login stored on this device, without any network call.
   * Returns false when there is no such copy (always in demo mode); the caller then waits for loadAll().
   */
  openCopy() {
    const uid = this.backend.storedSession?.()?.user.id;
    if (!this.readCache(uid)) return false;
    this.uid = uid;
    return true;
  },

  /** The offline copy is only for the user who saved it; anything else (or an old copy without an owner) is ignored. */
  readCache(uid) {
    let cache = null;
    try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch { /* damaged copy: same as none */ }
    if (!uid || cache?.uid !== uid || !cache.settings || !cache.data) return false;
    this.settings = { ...DEFAULT_SETTINGS, ...cache.settings };
    this.data = { ...Object.fromEntries(TABLES.map((t) => [t, []])), ...cache.data };
    this.cacheTime = cache.at;
    this.ready = true;
    return true;
  },

  /** Offline copy. A full browser storage is reported, never mistaken for a network error. */
  writeCache() {
    try {
      if (!this.uid) return; // no signed-in user known: do not keep a copy nobody can be matched to
      // Signed out while a load was still running: do not bring the removed copy back.
      if (this.backend.storedSession && this.backend.storedSession()?.user.id !== this.uid) return;
      localStorage.setItem(CACHE_KEY, JSON.stringify({ at: now(), uid: this.uid, settings: this.settings, data: this.data }));
      this.cacheProblem = null;
    } catch (e) {
      this.cacheProblem = 'The offline copy is too big for this browser. Data is safe online.';
      console.warn('Offline cache not saved', e);
    }
  },

  /** Rows of a table, without deleted ones, filtered by the employer switch where it applies. */
  list(table, { allEmployers = false } = {}) {
    const rows = this.data[table].filter((r) => !r.deleted_at);
    const emp = this.settings.current_employer_id;
    if (allEmployers || this.employerFilter === 'all' || !emp || !FILTERED_TABLES.includes(table)) return rows;
    return rows.filter((r) => !r.employer_id || r.employer_id === emp);
  },
  get(table, id) { return id ? this.data[table].find((r) => r.id === id) : undefined; },
  where(table, key, value) { return this.data[table].filter((r) => !r.deleted_at && r[key] === value); },

  /** Insert or update one row. New rows in employer tables get the current employer. */
  async save(table, row) {
    if (!navigator.onLine) throw new Error('You are offline. Saving needs a connection.');
    const r = { ...row };
    if (!r.id && EMPLOYER_TABLES.includes(table) && r.employer_id === undefined) {
      r.employer_id = this.settings.current_employer_id;
    }
    const old = r.id ? this.data[table].find((x) => x.id === r.id) : undefined;
    const exists = !!old;
    this.writes++;
    const saved = await this.backend.upsert(table, r, exists);
    this.writes++;
    const list = this.data[table];
    const i = list.findIndex((x) => x.id === saved.id);
    if (i >= 0) list[i] = saved; else list.push(saved);
    if (table === 'projects' && (!old || old.stage !== saved.stage || old.status !== saved.status)) {
      // The database trigger wrote the move; read the small history table back.
      try { this.data.project_stage_history = await this.backend.selectAll('project_stage_history'); } catch { /* next load gets it */ }
    }
    this.writeCache();
    this.emit();
    return saved;
  },
  async saveMany(table, rows) {
    this.writes++;
    const saved = await this.backend.upsertMany(table, rows);
    this.writes++;
    for (const s of saved) {
      const i = this.data[table].findIndex((x) => x.id === s.id);
      if (i >= 0) this.data[table][i] = s; else this.data[table].push(s);
    }
    this.writeCache();
    this.emit();
    return saved;
  },
  async remove(table, id) {
    if (!navigator.onLine) throw new Error('You are offline. Deleting needs a connection.');
    this.writes++;
    await this.backend.softDelete(table, id, true);
    this.writes++;
    const r = this.get(table, id);
    if (r) r.deleted_at = now();
    this.writeCache();
    this.emit();
  },
  async saveSettings(patch) {
    this.writes++;
    this.settings = { ...this.settings, ...(await this.backend.saveSettings({ ...patch, user_id: this.settings.user_id })) };
    this.writes++;
    this.writeCache();
    this.emit();
  },

  /** Full backup: every table, every employer, plus settings, read fresh from the server. */
  async fullBackup() {
    const settings = await this.backend.getSettings();
    const results = await Promise.all(TABLES.map((t) => this.backend.selectAll(t, { includeDeleted: true })));
    return {
      app: 'sales-tracker', kind: 'full-backup', version: 1, at: now(),
      settings, data: Object.fromEntries(TABLES.map((t, i) => [t, results[i]])),
    };
  },

  /**
   * Restore a full backup. Rows keep their ids, so restoring twice updates instead of duplicating.
   * Two things the database adds by itself must not double up on a fresh account:
   *  - the seeded areas (same names, new ids): backup areas are matched by name and references are re-pointed;
   *  - the stage-history rows the trigger writes when projects are inserted: the extra ones are removed
   *    after the projects are restored, and the backup's own history rows are restored instead.
   */
  async restoreBackup(backup) {
    if (backup?.kind !== 'full-backup' || !backup.data) throw new Error('This file is not a Sales Tracker full backup.');
    const strip = (r) => { const { user_id, ...rest } = r; return rest; }; // the signed-in account owns the rows
    const data = Object.fromEntries(RESTORE_ORDER.map((t) => [t, (backup.data[t] || []).map(strip)]));

    // Areas: reuse an existing area with the same name instead of adding a second one.
    const existingAreas = await this.backend.selectAll('areas', { includeDeleted: true });
    const areaMap = new Map();
    const existingIds = new Set(existingAreas.map((e) => e.id));
    const sameName = (e, a) => String(e.name).trim().toLowerCase() === String(a.name).trim().toLowerCase();
    data.areas = data.areas.filter((a) => {
      if (existingIds.has(a.id)) return true; // same id already here: keep the backup row, never remap
      const hits = existingAreas.filter((e) => sameName(e, a));
      const hit = hits.find((e) => !e.deleted_at) || hits[0]; // prefer a live area over a deleted one
      if (!hit) return true;
      areaMap.set(a.id, hit.id);
      return false;
    });
    if (areaMap.size) for (const rows of Object.values(data)) for (const r of rows) if (areaMap.has(r.area_id)) r.area_id = areaMap.get(r.area_id);

    const historyBefore = new Set((await this.backend.selectAll('project_stage_history', { includeDeleted: true })).map((r) => r.id));
    const backupHistory = new Set(data.project_stage_history.map((r) => r.id));
    const counts = {};
    for (const t of RESTORE_ORDER) {
      if (t === 'project_stage_history') {
        const extra = (await this.backend.selectAll(t, { includeDeleted: true }))
          .filter((r) => !historyBefore.has(r.id) && !backupHistory.has(r.id)).map((r) => r.id);
        if (extra.length) await this.backend.softDeleteMany(t, extra);
      }
      const rows = data[t];
      if (rows.length) { await this.saveMany(t, rows); counts[t] = rows.length; }
    }
    if (backup.settings) {
      const { user_id, created_at, updated_at, ...prefs } = backup.settings;
      await this.saveSettings(prefs);
    }
    await this.loadAll();
    return counts;
  },
  setEmployerFilter(v) {
    this.employerFilter = v;
    localStorage.setItem('st-employer-filter', v);
    this.emit();
  },
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  /** refresh: true = data was reloaded in the background, not changed by something the user just did. */
  emit(info = {}) { for (const fn of this.listeners) fn(info); },
};
