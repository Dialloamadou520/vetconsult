'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword, generateCode, generateToken, sha256 } = require('./security');

const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = process.env.DATA_DIR || (IS_VERCEL ? path.join('/tmp', 'vetconsult-data') : path.join(__dirname, '..', 'data'));
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_PATH = path.join(DATA_DIR, 'vetconsult.sqlite');

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'vet_admin',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL CHECK(category IN ('consultation', 'conseil', 'urgence')),
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      features_json TEXT NOT NULL DEFAULT '[]',
      price_fcfa INTEGER NOT NULL CHECK(price_fcfa >= 0),
      cta_label TEXT NOT NULL DEFAULT 'CHOISIR',
      badge TEXT NOT NULL DEFAULT '',
      response_sla TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_code TEXT NOT NULL UNIQUE,
      access_token_hash TEXT NOT NULL,
      service_id INTEGER,
      service_title_snapshot TEXT NOT NULL,
      category_snapshot TEXT NOT NULL,
      amount_fcfa INTEGER NOT NULL,
      client_name TEXT NOT NULL,
      client_phone TEXT NOT NULL,
      client_phone_norm TEXT NOT NULL,
      client_location TEXT NOT NULL DEFAULT '',
      species TEXT NOT NULL,
      animal_count INTEGER NOT NULL DEFAULT 1,
      topic TEXT NOT NULL DEFAULT '',
      urgency_level TEXT NOT NULL DEFAULT 'normale',
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK(status IN ('awaiting_payment', 'paid_waiting', 'in_progress', 'closed', 'cancelled')),
      ticket_used INTEGER NOT NULL DEFAULT 0,
      ticket_used_at TEXT,
      vet_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS request_media (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      stored_name TEXT NOT NULL UNIQUE,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      media_type TEXT NOT NULL CHECK(media_type IN ('image', 'video')),
      created_at TEXT NOT NULL,
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      ticket_code TEXT NOT NULL,
      provider TEXT NOT NULL CHECK(provider IN ('wave', 'orange_money')),
      provider_ref TEXT NOT NULL UNIQUE,
      payer_phone TEXT NOT NULL,
      amount_fcfa INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'XOF',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'confirmed', 'failed', 'cancelled')),
      mode TEXT NOT NULL DEFAULT 'demo',
      checkout_url TEXT NOT NULL DEFAULT '',
      webhook_verified INTEGER NOT NULL DEFAULT 0,
      raw_payload TEXT NOT NULL DEFAULT '{}',
      confirmed_at TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS webhook_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      event_id TEXT NOT NULL DEFAULT '',
      provider_ref TEXT NOT NULL DEFAULT '',
      signature_valid INTEGER NOT NULL DEFAULT 0,
      http_status INTEGER NOT NULL,
      payload_json TEXT NOT NULL,
      received_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL,
      sender_role TEXT NOT NULL CHECK(sender_role IN ('client', 'vet', 'system')),
      sender_name TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS prescriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      prescription_code TEXT NOT NULL UNIQUE,
      request_id INTEGER NOT NULL,
      ticket_code TEXT NOT NULL,
      animal_info TEXT NOT NULL,
      diagnosis TEXT NOT NULL,
      items_json TEXT NOT NULL,
      recommendations TEXT NOT NULL DEFAULT '',
      vet_name TEXT NOT NULL,
      issued_at TEXT NOT NULL,
      FOREIGN KEY (request_id) REFERENCES requests(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_requests_ticket ON requests(ticket_code);
    CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status);
    CREATE INDEX IF NOT EXISTS idx_payments_ref ON payments(provider_ref);
    CREATE INDEX IF NOT EXISTS idx_payments_request ON payments(request_id);
    CREATE INDEX IF NOT EXISTS idx_messages_request ON messages(request_id);
    CREATE INDEX IF NOT EXISTS idx_media_request ON request_media(request_id);
  `);
}

function nowIso() {
  return new Date().toISOString();
}

function seedDefaults() {
  const now = nowIso();
  const defaultSettings = {
    clinic_name: 'SEN Urgences Véto',
    clinic_tagline: 'Médecine vétérinaire rurale & urbaine • Télémédecine 24h/24',
    doctor_name: 'Dr. Fallou Thiam',
    doctor_title: 'Médecin Vétérinaire — Docteur en Médecine Vétérinaire (EISMV Dakar)',
    doctor_bio: 'Fort de plus de 10 ans d’expérience en élevage sahélien et médecine des animaux de compagnie, j’accompagne les éleveurs, fermes agricoles et familles au Sénégal pour des diagnostics rapides, des conseils zootechniques fiables et des interventions d’urgence à distance.',
    doctor_credentials: 'Inscrit à l’Ordre National des Vétérinaires du Sénégal',
    activities: JSON.stringify([
      'Consultations vétérinaires à distance et orientation diagnostique',
      'Médecine préventive, vaccination et plans de prophylaxie',
      'Conseils en alimentation animale, reproduction et gestion de troupeau',
      'Prise en charge prioritaire des urgences d’élevage et de compagnie'
    ]),
    specialties: JSON.stringify(['Bovins', 'Ovins', 'Caprins', 'Volailles', 'Chiens', 'Chats']),
    location: 'Saint-Louis, Sénégal',
    address_detail: 'Cabinet vétérinaire basé à Saint-Louis — Intervention à distance partout au Sénégal',
    opening_hours: 'Demandes en ligne 24h/24 • Prise en charge directe 7j/7 (07h30 – 22h00, urgences prioritaires)',
    tiktok_url: 'https://www.tiktok.com/@terangavet.sn',
    tiktok_handle: '@terangavet.sn',
    public_email: 'contact@terangavet.sn',
    // Ces deux champs ne sont JAMAIS renvoyés par les routes publiques !
    protected_phone: '+221 77 412 88 90',
    protected_whatsapp: '221774128890',
    logo_url: '/assets/vet-logo.jpg?v=suv2',
    doctor_photo_url: '/assets/vet-doctor.jpg',
    clinic_photo_url: '/assets/cabinet-hero.jpg',
    wave_merchant_name: 'SEN URGENCES VÉTO SAINT-LOUIS',
    om_merchant_name: 'SEN URGENCES VÉTO SN',
    demo_notice: ''
  };

  const insertSetting = db.prepare(`
    INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)
  `);
  for (const [key, value] of Object.entries(defaultSettings)) {
    insertSetting.run(key, value, now);
  }
  db.prepare("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'clinic_photo_url' AND value = '/assets/vet-clinic.jpg'").run('/assets/cabinet-hero.jpg', now);
  db.prepare("UPDATE settings SET value = ?, updated_at = ? WHERE key = 'logo_url' AND value = '/assets/vet-logo.jpg'").run('/assets/vet-logo.jpg?v=suv2', now);

  // Admin account
  const existingUsers = db.prepare('SELECT COUNT(*) as c FROM users').get();
  if (existingUsers.c === 0) {
    const email = (process.env.ADMIN_EMAIL || 'veto@terangavet.sn').toLowerCase();
    const password = process.env.ADMIN_PASSWORD || 'TerangaVet2026!';
    const fullName = process.env.ADMIN_NAME || 'Dr. Fallou Thiam';
    db.prepare(`
      INSERT INTO users (email, password_hash, full_name, role, created_at)
      VALUES (?, ?, ?, 'vet_admin', ?)
    `).run(email, hashPassword(password), fullName, now);
  }

  // Services
  const existingServices = db.prepare('SELECT COUNT(*) as c FROM services').get();
  if (existingServices.c === 0) {
    const insertService = db.prepare(`
      INSERT INTO services (slug, category, title, subtitle, description, features_json, price_fcfa, cta_label, badge, response_sla, is_active, sort_order, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `);

    insertService.run(
      'consultation-en-ligne',
      'consultation',
      'Consultation vétérinaire en ligne',
      'Évaluation personnalisée des symptômes & orientation diagnostique',
      'Échangez directement avec le médecin vétérinaire après validation du paiement. Transmettez vos photos et vidéos pour obtenir une évaluation fiable et des recommandations adaptées.',
      JSON.stringify([
        'Consultation personnalisée avec le médecin vétérinaire',
        'Échange détaillé sur les symptômes et la santé de l’animal',
        'Envoi de photos et de vidéos haute lisibilité',
        'Orientation diagnostique, recommandations & ordonnance PDF si besoin'
      ]),
      5000,
      'CONSULTER UN VÉTÉRINAIRE',
      'Le plus demandé',
      'Réponse prioritaire sous 30 à 60 min',
      1,
      now
    );

    insertService.run(
      'conseils-veterinaires-zootechniques',
      'conseil',
      'Conseils vétérinaires et zootechniques',
      'Accompagnement technique pour améliorer la santé & la rentabilité',
      'Obtenez l’avis d’un vétérinaire pour optimiser votre élevage : alimentation, reproduction, vaccination, prévention des maladies et conduite quotidienne de vos animaux.',
      JSON.stringify([
        'Alimentation animale & rationnement équilibré',
        'Suivi de la reproduction et productivité',
        'Prophylaxie, déparasitage et calendrier de vaccination',
        'Gestion sanitaire des élevages & prévention des maladies'
      ]),
      3000,
      'DEMANDER UN CONSEIL',
      'Idéal éleveurs',
      'Réponse détaillée sous 1 à 2 h',
      2,
      now
    );

    insertService.run(
      'urgence-veterinaire',
      'urgence',
      'Urgence vétérinaire en ligne',
      'Signalement immédiat & prise en charge prioritaire en direct',
      'Situation critique (mise bas difficile, intoxication, blessure grave, mortalité subite dans le troupeau) ? Décrivez l’urgence, joignez des photos/vidéos et accédez immédiatement au vétérinaire après paiement.',
      JSON.stringify([
        'Signalement prioritaire en tête de file chez le vétérinaire',
        'Transmission immédiate de photos et vidéos de la situation',
        'Déblocage instantané du contact direct après paiement confirmé',
        'Instructions de premiers secours en attendant l’intervention'
      ]),
      5000,
      'URGENCE VÉTÉRINAIRE',
      'Priorité 24h/24',
      'Traitement immédiat en priorité absolue',
      3,
      now
    );
  }

  if (process.env.SEED_DEMO_RECORDS === 'true') {
    const existingReq = db.prepare('SELECT COUNT(*) as c FROM requests').get();
    if (existingReq.c === 0) {
      seedDemoRecords();
    }
  } else {
    purgeSeededDemoRecords();
  }
}

function purgeSeededDemoRecords() {
  const demoCodes = ['TVT-2026-URG102', 'TVT-2026-CSL218', 'TVT-2026-CNS304', 'TVT-2026-CSL415'];
  const placeholders = demoCodes.map(() => '?').join(', ');
  db.prepare(`DELETE FROM requests WHERE ticket_code IN (${placeholders})`).run(...demoCodes);
}

function seedDemoRecords() {
  const consult = db.prepare("SELECT * FROM services WHERE slug = 'consultation-en-ligne'").get();
  const conseil = db.prepare("SELECT * FROM services WHERE slug = 'conseils-veterinaires-zootechniques'").get();
  const urgence = db.prepare("SELECT * FROM services WHERE slug = 'urgence-veterinaire'").get();
  if (!consult || !conseil || !urgence) return;

  const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();

  const insertReq = db.prepare(`
    INSERT INTO requests (
      ticket_code, access_token_hash, service_id, service_title_snapshot, category_snapshot,
      amount_fcfa, client_name, client_phone, client_phone_norm, client_location,
      species, animal_count, topic, urgency_level, description, status, ticket_used,
      ticket_used_at, vet_notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertPay = db.prepare(`
    INSERT INTO payments (
      request_id, ticket_code, provider, provider_ref, payer_phone, amount_fcfa,
      currency, status, mode, checkout_url, webhook_verified, raw_payload, confirmed_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'XOF', 'confirmed', 'demo', '', 1, ?, ?, ?)
  `);

  const insertMsg = db.prepare(`
    INSERT INTO messages (request_id, sender_role, sender_name, body, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  const demoRows = [
    {
      code: 'TVT-2026-URG102',
      svc: urgence,
      name: 'Ibrahima Ndiaye',
      phone: '77 654 21 09',
      norm: '776542109',
      loc: 'Thiès — Keur Cheikh',
      species: 'Bovins',
      count: 1,
      topic: 'Mise bas difficile (dystocie)',
      urgency: 'critique',
      desc: 'Une vache laitière est en travail depuis 3 heures sans expulsion du veau. Elle reste couchée et s’agite beaucoup.',
      status: 'paid_waiting',
      used: 0,
      provider: 'wave',
      ref: 'WV-DEMO-2026102',
      ago: 0.4,
      notes: ''
    },
    {
      code: 'TVT-2026-CSL218',
      svc: consult,
      name: 'Awa Sarr',
      phone: '78 321 44 55',
      norm: '783214455',
      loc: 'Rufisque — Sangalkam',
      species: 'Volailles',
      count: 150,
      topic: 'Baisse d’appétit & diarrhée',
      urgency: 'normale',
      desc: 'Depuis deux jours, environ 25 poulets de chair sur 150 présentent des fientes blanchâtres et restent prostrés sous le chauffage.',
      status: 'in_progress',
      used: 1,
      provider: 'orange_money',
      ref: 'OM-DEMO-2026218',
      ago: 3.5,
      notes: 'Suspicion de coccidiose ou salmonellose débutante. Demander photo de la litière et des abreuvoirs.'
    },
    {
      code: 'TVT-2026-CNS304',
      svc: conseil,
      name: 'Moussa Fall',
      phone: '76 809 12 33',
      norm: '768091233',
      loc: 'Louga — Kébémer',
      species: 'Ovins',
      count: 32,
      topic: 'Prophylaxie et vaccination',
      urgency: 'normale',
      desc: 'Je prépare la campagne de vaccination avant l’hivernage pour mon troupeau de moutons Ladoum et Bali-Bali. Quel calendrier recommandez-vous ?',
      status: 'closed',
      used: 1,
      provider: 'wave',
      ref: 'WV-DEMO-2026304',
      ago: 22,
      notes: 'Calendrier de prophylaxie envoyé avec rappel déparasitage interne/externe.'
    },
    {
      code: 'TVT-2026-CSL415',
      svc: consult,
      name: 'Fatou Diop',
      phone: '77 908 77 14',
      norm: '779087714',
      loc: 'Dakar — Mermoz',
      species: 'Chiens',
      count: 1,
      topic: 'Vomissements & fatigue',
      urgency: 'elevee',
      desc: 'Mon chiot Berger Allemand de 5 mois vomit depuis ce matin et refuse de boire de l’eau. Dernier vaccin fait il y a 2 mois.',
      status: 'closed',
      used: 1,
      provider: 'orange_money',
      ref: 'OM-DEMO-2026415',
      ago: 48,
      notes: 'Réhydratation orale conseillée + orientation vers contrôle parvovirose en clinique si persistance.'
    }
  ];

  for (const r of demoRows) {
    const createdAt = hoursAgo(r.ago);
    const usedAt = r.used ? hoursAgo(Math.max(0.1, r.ago - 0.5)) : null;
    const res = insertReq.run(
      r.code,
      sha256(generateToken(16)),
      r.svc.id,
      r.svc.title,
      r.svc.category,
      r.svc.price_fcfa,
      r.name,
      r.phone,
      r.norm,
      r.loc,
      r.species,
      r.count,
      r.topic,
      r.urgency,
      r.desc,
      r.status,
      r.used,
      usedAt,
      r.notes,
      createdAt,
      usedAt || createdAt
    );
    const reqId = Number(res.lastInsertRowid);
    insertPay.run(
      reqId,
      r.code,
      r.provider,
      r.ref,
      r.phone,
      r.svc.price_fcfa,
      JSON.stringify({ demo: true, seeded: true, provider: r.provider, ref: r.ref }),
      createdAt,
      createdAt
    );
    insertMsg.run(
      reqId,
      'system',
      'SEN Urgences Véto',
      `Paiement de ${r.svc.price_fcfa} FCFA confirmé via ${r.provider === 'wave' ? 'Wave Sénégal' : 'Orange Money Sénégal'}. Ticket ${r.code} émis.`,
      createdAt
    );
    if (r.status === 'in_progress' || r.status === 'closed') {
      insertMsg.run(
        reqId,
        'vet',
        'Dr. Fallou Thiam',
        r.status === 'closed'
          ? 'Bonjour, j’ai analysé votre demande. Vous trouverez mes recommandations complètes et le programme adapté dans votre ordonnance / fiche de suivi.'
          : 'Bonjour Awa, j’ai bien pris en charge votre dossier volailles. Isolez immédiatement les sujets prostrés et vérifiez la propreté de la litière. Pouvez-vous me confirmer la température du bâtiment ?',
        usedAt || createdAt
      );
    }
    if (r.code === 'TVT-2026-CNS304') {
      db.prepare(`
        INSERT INTO prescriptions (prescription_code, request_id, ticket_code, animal_info, diagnosis, items_json, recommendations, vet_name, issued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        generateCode('ORD', 5),
        reqId,
        r.code,
        'Ovins (32 têtes) — Troupeau Ladoum & Bali-Bali',
        'Programme de prophylaxie sanitaire pré-hivernage',
        JSON.stringify([
          { drug: 'Ivermectine 1% injectable', dosage: '1 ml / 50 kg PV (SC)', duration: '1 injection (rappel J15 si gale)', instructions: 'À administrer le matin à la fraîche' },
          { drug: 'Vaccin PPR (Peste des petits ruminants)', dosage: '1 ml / animal (SC)', duration: 'Rappel annuel', instructions: 'Respecter la chaîne de froid 2–8°C' },
          { drug: 'Complexe vitaminé AD3E', dosage: '5 ml / 10 L eau de boisson', duration: '5 jours', instructions: 'Soutien immunitaire post-vaccination' }
        ]),
        'Assurer un abreuvement propre et permanent, désinfecter les mangeoires et surveiller l’appétit pendant 72 h après vaccination.',
        'Dr. Fallou Thiam',
        usedAt || createdAt
      );
    }
  }
}

initSchema();
seedDefaults();

function getAllSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function getPublicSettings() {
  const s = getAllSettings();
  let activities = [];
  let specialties = [];
  try { activities = JSON.parse(s.activities || '[]'); } catch { activities = []; }
  try { specialties = JSON.parse(s.specialties || '[]'); } catch { specialties = []; }

  // STRICT SECURITY: never expose protected_phone or protected_whatsapp publicly!
  return {
    clinic_name: s.clinic_name || 'SEN Urgences Véto',
    clinic_tagline: s.clinic_tagline || '',
    doctor_name: s.doctor_name || '',
    doctor_title: s.doctor_title || '',
    doctor_bio: s.doctor_bio || '',
    doctor_credentials: s.doctor_credentials || '',
    activities,
    specialties,
    location: s.location || '',
    address_detail: s.address_detail || '',
    opening_hours: s.opening_hours || '',
    tiktok_url: s.tiktok_url || '',
    tiktok_handle: s.tiktok_handle || '',
    public_email: s.public_email || '',
    logo_url: s.logo_url || '/assets/vet-logo.jpg',
    doctor_photo_url: s.doctor_photo_url || '/assets/vet-doctor.jpg',
    clinic_photo_url: s.clinic_photo_url || '/assets/vet-clinic.jpg',
    wave_merchant_name: s.wave_merchant_name || 'SEN URGENCES VÉTO',
    om_merchant_name: s.om_merchant_name || 'SEN URGENCES VÉTO',
    payment_mode: (process.env.PAYMENT_MODE === 'live' || Boolean((process.env.DEXPAY_PUBLIC_KEY || '').trim())) ? 'live' : 'demo',
    demo_notice: s.demo_notice || ''
  };
}

function getUnlockedVetContact() {
  const s = getAllSettings();
  const phone = s.protected_phone || '';
  const whatsapp = String(s.protected_whatsapp || phone).replace(/\D+/g, '');
  return {
    phone,
    whatsapp_number: whatsapp
  };
}

function setSetting(key, value) {
  db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, String(value ?? ''), nowIso());
}

function formatServiceRow(row) {
  if (!row) return null;
  let features = [];
  try { features = JSON.parse(row.features_json || '[]'); } catch { features = []; }
  return {
    id: row.id,
    slug: row.slug,
    category: row.category,
    title: row.title,
    subtitle: row.subtitle,
    description: row.description,
    features,
    price_fcfa: row.price_fcfa,
    cta_label: row.cta_label,
    badge: row.badge,
    response_sla: row.response_sla,
    is_active: Boolean(row.is_active),
    sort_order: row.sort_order,
    updated_at: row.updated_at
  };
}

module.exports = {
  db,
  DATA_DIR,
  UPLOADS_DIR,
  DB_PATH,
  nowIso,
  getAllSettings,
  getPublicSettings,
  getUnlockedVetContact,
  setSetting,
  formatServiceRow
};
