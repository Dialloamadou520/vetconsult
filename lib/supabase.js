'use strict';

const { db } = require('./db');

const SYNC_TTL_MS = 2000;
let lastSyncAt = 0;
let inflightSync = null;

function getSupabaseUrl() {
  return String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

function getSupabaseKey() {
  return String(
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
}

function isSupabaseConfigured() {
  return Boolean(getSupabaseUrl() && getSupabaseKey());
}

function getSupabaseKeyType() {
  const k = getSupabaseKey();
  if (!k) return 'none';
  if (k.startsWith('sb_secret_')) return 'secret';
  if (k.startsWith('sb_publishable_')) return 'publishable';
  if (k.startsWith('eyJ')) return 'jwt';
  return 'other';
}

function sbHeaders(extra = {}) {
  const key = getSupabaseKey();
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    ...extra
  };
}

async function sbFetch(path, options = {}) {
  const url = `${getSupabaseUrl()}${path}`;
  const resp = await fetch(url, {
    ...options,
    headers: sbHeaders(options.headers || {})
  });
  return resp;
}

const TABLE_SPECS = [
  {
    name: 'settings',
    pk: 'key',
    cols: ['key', 'value', 'updated_at']
  },
  {
    name: 'users',
    pk: 'id',
    cols: ['id', 'email', 'password_hash', 'full_name', 'role', 'created_at']
  },
  {
    name: 'services',
    pk: 'id',
    cols: [
      'id', 'slug', 'category', 'title', 'subtitle', 'description',
      'features_json', 'price_fcfa', 'cta_label', 'badge', 'response_sla',
      'is_active', 'sort_order', 'updated_at'
    ]
  },
  {
    name: 'requests',
    pk: 'id',
    cols: [
      'id', 'ticket_code', 'access_token_hash', 'service_id', 'service_title_snapshot',
      'category_snapshot', 'amount_fcfa', 'client_name', 'client_phone', 'client_phone_norm',
      'client_location', 'species', 'animal_count', 'topic', 'urgency_level', 'description',
      'status', 'ticket_used', 'ticket_used_at', 'vet_notes', 'created_at', 'updated_at'
    ]
  },
  {
    name: 'request_media',
    pk: 'id',
    cols: ['id', 'request_id', 'media_type', 'original_name', 'stored_name', 'mime_type', 'size_bytes', 'created_at']
  },
  {
    name: 'payments',
    pk: 'id',
    cols: [
      'id', 'request_id', 'ticket_code', 'provider', 'provider_ref', 'payer_phone',
      'amount_fcfa', 'currency', 'status', 'mode', 'checkout_url', 'webhook_verified',
      'raw_payload', 'confirmed_at', 'created_at'
    ]
  },
  {
    name: 'messages',
    pk: 'id',
    cols: ['id', 'request_id', 'sender_role', 'sender_name', 'body', 'created_at']
  },
  {
    name: 'prescriptions',
    pk: 'id',
    cols: [
      'id', 'prescription_code', 'request_id', 'ticket_code', 'animal_info',
      'diagnosis', 'items_json', 'recommendations', 'vet_name', 'issued_at'
    ]
  }
];

async function syncFromSupabase({ force = false } = {}) {
  if (!isSupabaseConfigured()) return false;
  const now = Date.now();
  if (!force && now - lastSyncAt < SYNC_TTL_MS) return true;
  if (inflightSync) return inflightSync;

  inflightSync = (async () => {
    try {
      const results = await Promise.all(
        TABLE_SPECS.map(async (spec) => {
          const resp = await sbFetch(`/rest/v1/${spec.name}?select=*`, { method: 'GET' });
          if (!resp.ok) {
            const txt = await resp.text().catch(() => '');
            throw new Error(`Supabase GET ${spec.name} (${resp.status}): ${txt.slice(0, 180)}`);
          }
          const rows = await resp.json();
          return { spec, rows: Array.isArray(rows) ? rows : [] };
        })
      );

      db.exec('PRAGMA foreign_keys = OFF; BEGIN;');
      try {
        for (const { spec, rows } of results) {
          // If Supabase has rows for this table, replace/upsert local SQLite to match Supabase truth
          if (spec.name === 'settings') {
            if (rows.length > 0) {
              const stmt = db.prepare(
                'INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
              );
              for (const r of rows) {
                stmt.run(r.key, r.value, r.updated_at || new Date().toISOString());
              }
            }
            continue;
          }

          if (spec.name === 'users' || spec.name === 'services') {
            if (rows.length === 0) continue;
          }

          db.prepare(`DELETE FROM ${spec.name}`).run();
          if (rows.length > 0) {
            const placeholders = spec.cols.map(() => '?').join(', ');
            const stmt = db.prepare(
              `INSERT OR REPLACE INTO ${spec.name} (${spec.cols.join(', ')}) VALUES (${placeholders})`
            );
            for (const r of rows) {
              stmt.run(...spec.cols.map((c) => (r[c] === undefined ? null : r[c])));
            }
          }
        }
        db.exec('COMMIT; PRAGMA foreign_keys = ON;');
      } catch (err) {
        db.exec('ROLLBACK; PRAGMA foreign_keys = ON;');
        throw err;
      }

      // If Supabase settings/services/users were empty on first run, seed Supabase from local defaults
      const emptyBootstrap = results
        .filter((r) => (r.spec.name === 'settings' || r.spec.name === 'users' || r.spec.name === 'services') && r.rows.length === 0)
        .map((r) => r.spec.name);
      if (emptyBootstrap.length > 0) {
        await pushTablesToSupabase(emptyBootstrap).catch(() => {});
      }

      lastSyncAt = Date.now();
      return true;
    } catch (err) {
      console.error('[supabase] syncFromSupabase error:', err.message);
      return false;
    } finally {
      inflightSync = null;
    }
  })();

  return inflightSync;
}

async function pushTablesToSupabase(tableNames = []) {
  if (!isSupabaseConfigured()) return false;
  const targets = TABLE_SPECS.filter((s) => tableNames.includes(s.name));
  for (const spec of targets) {
    const rows = db.prepare(`SELECT ${spec.cols.join(', ')} FROM ${spec.name}`).all();
    if (!rows.length) continue;
    const resp = await sbFetch(`/rest/v1/${spec.name}?on_conflict=${spec.pk}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify(rows)
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      console.error(`[supabase] push ${spec.name} failed (${resp.status}):`, txt.slice(0, 200));
      const hint = getSupabaseKeyType() === 'publishable'
        ? 'Utilisez la clé secrète sb_secret_... dans SUPABASE_SERVICE_ROLE_KEY (pas sb_publishable_...).'
        : `Erreur Supabase (${resp.status}) sur ${spec.name}.`;
      throw new Error(`Sauvegarde Supabase refusée : ${hint}`);
    }
  }
  lastSyncAt = Date.now();
  return true;
}

async function deleteFromSupabase(tableName, column, value) {
  if (!isSupabaseConfigured()) return false;
  const resp = await sbFetch(`/rest/v1/${tableName}?${encodeURIComponent(column)}=eq.${encodeURIComponent(String(value))}`, {
    method: 'DELETE',
    headers: { Prefer: 'return=minimal' }
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    console.error(`[supabase] delete ${tableName} failed (${resp.status}):`, txt.slice(0, 200));
  }
  lastSyncAt = Date.now();
  return resp.ok;
}

async function uploadToSupabaseStorage(objectPath, buffer, contentType = 'application/octet-stream') {
  if (!isSupabaseConfigured()) return null;
  const cleanPath = String(objectPath || '').replace(/^\/+/, '');
  const resp = await sbFetch(`/storage/v1/object/vetconsult-media/${cleanPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': contentType,
      'x-upsert': 'true'
    },
    body: buffer
  });
  if (!resp.ok) {
    const txt = await resp.text().catch(() => '');
    console.error(`[supabase] storage upload failed (${resp.status}):`, txt.slice(0, 200));
    return null;
  }
  return `${getSupabaseUrl()}/storage/v1/object/public/vetconsult-media/${cleanPath}`;
}

module.exports = {
  isSupabaseConfigured,
  getSupabaseKeyType,
  syncFromSupabase,
  pushTablesToSupabase,
  deleteFromSupabase,
  uploadToSupabaseStorage
};
