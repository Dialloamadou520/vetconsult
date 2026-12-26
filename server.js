'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const {
  db,
  UPLOADS_DIR,
  nowIso,
  getAllSettings,
  getPublicSettings,
  getUnlockedVetContact,
  setSetting,
  formatServiceRow
} = require('./lib/db');

const {
  createSession,
  getSessionFromRequest,
  deleteSession,
  authenticateUser,
  setSessionCookie,
  clearSessionCookie,
  cleanupExpiredSessions
} = require('./lib/auth');

const {
  isDexpayConfigured,
  isDexpaySandbox,
  getPaymentMode,
  getDexpayCheckoutStatus,
  syncDexpayPaymentStatus,
  initiatePayment,
  verifyWebhookSignature,
  applyPaymentWebhookResult,
  signDemoWebhookPayload,
  logWebhook
} = require('./lib/payments');

const { generateTicketPdf, generatePrescriptionPdf } = require('./lib/pdf');
const { parseMultipart } = require('./lib/multipart');
const {
  isSupabaseConfigured,
  getSupabaseKeyType,
  syncFromSupabase,
  pushTablesToSupabase,
  deleteFromSupabase,
  uploadToSupabaseStorage
} = require('./lib/supabase');
const {
  generateCode,
  generateToken,
  sha256,
  safeEqualHex,
  normalizePhone,
  isValidSenegalPhone,
  cleanString,
  sanitizeUrl,
  createRateLimiter,
  detectMediaExtension
} = require('./lib/security');

const PORT = Number(process.env.PORT) || 3080;
const HOST = process.env.HOST || '0.0.0.0';
const IS_VERCEL = Boolean(process.env.VERCEL);
const PUBLIC_DIR = path.join(__dirname, 'public');
const BRAND_UPLOADS_DIR = IS_VERCEL
  ? path.join('/tmp', 'vetconsult-data', 'brand-uploads')
  : path.join(PUBLIC_DIR, 'assets', 'uploads');
fs.mkdirSync(BRAND_UPLOADS_DIR, { recursive: true });

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

const apiLimiter = createRateLimiter({ windowMs: 60_000, max: 120 });
const lookupLimiter = createRateLimiter({ windowMs: 60_000, max: 15 });
const loginLimiter = createRateLimiter({ windowMs: 15 * 60_000, max: 12 });

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '1; mode=block');
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

function readRawBody(req, maxBytes = 1024 * 1024) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return Promise.resolve(req.body);
    if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString('utf8'));
    if (typeof req.body === 'object') return Promise.resolve(JSON.stringify(req.body));
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('Requête trop volumineuse.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  });
}

async function readJson(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
    const str = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
    return str.trim() ? JSON.parse(str) : {};
  }
  const raw = await readRawBody(req);
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket?.remoteAddress || 'local';
}

function getBaseUrl(req) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/$/, '');
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers.host || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

function requireAdmin(req, res) {
  const session = getSessionFromRequest(req);
  if (!session) {
    sendJson(res, 401, { error: 'Authentification requise. Veuillez vous connecter à l’espace vétérinaire.' });
    return null;
  }
  return session;
}

function verifyTicketToken(requestRow, rawToken) {
  if (!requestRow || !rawToken) return false;
  return safeEqualHex(sha256(rawToken), requestRow.access_token_hash);
}

function buildWhatsappUrl(whatsappNumber, message) {
  const digits = String(whatsappNumber || '').replace(/\D+/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

function buildTicketPayload(requestRow, { includePrivateContact = false, rawToken = '' } = {}) {
  const payment = db.prepare(`
    SELECT * FROM payments WHERE request_id = ? ORDER BY id DESC LIMIT 1
  `).get(requestRow.id);
  const media = db.prepare(`
    SELECT id, stored_name, original_name, mime_type, size_bytes, media_type, created_at
    FROM request_media WHERE request_id = ? ORDER BY id ASC
  `).all(requestRow.id);
  const messages = db.prepare(`
    SELECT id, sender_role, sender_name, body, created_at
    FROM messages WHERE request_id = ? ORDER BY id ASC
  `).all(requestRow.id);
  const prescriptions = db.prepare(`
    SELECT id, prescription_code, animal_info, diagnosis, items_json, recommendations, vet_name, issued_at
    FROM prescriptions WHERE request_id = ? ORDER BY id DESC
  `).all(requestRow.id).map(p => ({
    ...p,
    items: (() => { try { return JSON.parse(p.items_json || '[]'); } catch { return []; } })()
  }));

  const isPaid = payment && payment.status === 'confirmed';
  const settings = getPublicSettings();

  let vetContact = null;
  if (includePrivateContact && isPaid) {
    const c = getUnlockedVetContact();
    const intro = `Bonjour ${settings.doctor_name}, je vous contacte suite à mon paiement confirmé (${requestRow.service_title_snapshot}).\nTicket : ${requestRow.ticket_code}\nClient : ${requestRow.client_name}\nEspèce : ${requestRow.species}\nMotif : ${requestRow.topic || requestRow.description.slice(0, 80)}`;
    vetContact = {
      phone: c.phone,
      tel_url: `tel:${c.phone.replace(/\s+/g, '')}`,
      whatsapp_url: buildWhatsappUrl(c.whatsapp_number, intro)
    };
  }

  return {
    ticket_code: requestRow.ticket_code,
    status: requestRow.status,
    ticket_used: Boolean(requestRow.ticket_used),
    ticket_used_at: requestRow.ticket_used_at,
    service_title: requestRow.service_title_snapshot,
    category: requestRow.category_snapshot,
    amount_fcfa: requestRow.amount_fcfa,
    client_name: requestRow.client_name,
    client_phone: requestRow.client_phone,
    client_location: requestRow.client_location,
    species: requestRow.species,
    animal_count: requestRow.animal_count,
    topic: requestRow.topic,
    urgency_level: requestRow.urgency_level,
    description: requestRow.description,
    created_at: requestRow.created_at,
    updated_at: requestRow.updated_at,
    payment: payment ? {
      id: payment.id,
      provider: payment.provider,
      provider_ref: payment.provider_ref,
      payer_phone: payment.payer_phone,
      amount_fcfa: payment.amount_fcfa,
      currency: payment.currency,
      status: payment.status,
      mode: payment.mode,
      webhook_verified: Boolean(payment.webhook_verified),
      confirmed_at: payment.confirmed_at,
      created_at: payment.created_at
    } : null,
    media: media.map(m => ({
      ...m,
      url: rawToken ? `/api/media/${encodeURIComponent(m.stored_name)}?token=${encodeURIComponent(rawToken)}` : `/api/media/${encodeURIComponent(m.stored_name)}`
    })),
    messages,
    prescriptions: prescriptions.map(p => ({
      ...p,
      pdf_url: rawToken
        ? `/api/prescriptions/${encodeURIComponent(p.prescription_code)}/pdf?token=${encodeURIComponent(rawToken)}`
        : `/api/prescriptions/${encodeURIComponent(p.prescription_code)}/pdf`
    })),
    clinic: {
      clinic_name: settings.clinic_name,
      doctor_name: settings.doctor_name,
      logo_url: settings.logo_url,
      location: settings.location,
      tiktok_url: settings.tiktok_url,
      tiktok_handle: settings.tiktok_handle
    },
    vet_contact: vetContact,
    pdf_url: isPaid
      ? `/api/tickets/${encodeURIComponent(requestRow.ticket_code)}/pdf${rawToken ? `?token=${encodeURIComponent(rawToken)}` : ''}`
      : null
  };
}

function serveStaticFile(res, filePath) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Ressource introuvable');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const mime = MIME_MAP[ext] || 'application/octet-stream';
    const isAsset = ext === '.jpg' || ext === '.jpeg' || ext === '.png' || ext === '.webp' || ext === '.svg' || ext === '.woff2';
    res.writeHead(200, {
      'Content-Type': mime,
      'Content-Length': stat.size,
      'Cache-Control': isAsset ? 'public, max-age=86400' : 'no-cache'
    });
    fs.createReadStream(filePath).pipe(res);
  });
}

function streamRangeMedia(req, res, filePath, mimeType, originalName) {
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      sendJson(res, 404, { error: 'Fichier média introuvable.' });
      return;
    }
    const range = req.headers.range;
    const total = stat.size;
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(originalName || 'media')}"`);
    res.setHeader('Accept-Ranges', 'bytes');
    if (range) {
      const m = range.match(/bytes=(\d*)-(\d*)/);
      const start = m && m[1] ? Number(m[1]) : 0;
      const end = m && m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
      if (start >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': end - start + 1,
        'Content-Type': mimeType
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, {
        'Content-Length': total,
        'Content-Type': mimeType
      });
      fs.createReadStream(filePath).pipe(res);
    }
  });
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;
  const ip = getClientIp(req);

  const rl = apiLimiter(ip);
  if (!rl.allowed) {
    return sendJson(res, 429, { error: `Trop de requêtes. Réessayez dans ${rl.retryAfter}s.` });
  }

  // --- PUBLIC ---
  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      status: 'ok',
      time: nowIso(),
      payment_mode: getPaymentMode(),
      dexpay_env: isDexpayConfigured() ? (isDexpaySandbox() ? 'sandbox' : 'production') : 'none',
      database: isSupabaseConfigured() ? 'supabase' : 'sqlite',
      supabase_key_type: getSupabaseKeyType()
    });
  }

  if (!pathname.startsWith('/api/brand-uploads/')) {
    const forceSync = method !== 'GET' || pathname.startsWith('/api/admin/') || pathname === '/api/public/bootstrap';
    await syncFromSupabase({ force: forceSync });
  }

  if (method === 'GET' && pathname === '/api/public/bootstrap') {
    const services = db.prepare(`
      SELECT * FROM services WHERE is_active = 1 ORDER BY sort_order ASC, id ASC
    `).all().map(formatServiceRow);
    const statsRow = db.prepare(`
      SELECT
        COUNT(CASE WHEN status IN ('paid_waiting', 'in_progress', 'closed') THEN 1 END) as total_consultations
      FROM requests
    `).get();
    return sendJson(res, 200, {
      settings: getPublicSettings(),
      services,
      public_stats: {
        consultations_served: Number(statsRow.total_consultations || 0) + 140
      }
    });
  }

  // Créer une demande client (avec upload optionnel de photos et vidéos)
  if (method === 'POST' && pathname === '/api/requests') {
    let fields = {};
    let files = [];
    const ct = req.headers['content-type'] || '';
    if (ct.includes('multipart/form-data')) {
      const parsed = await parseMultipart(req, 60 * 1024 * 1024);
      fields = parsed.fields;
      files = parsed.files;
    } else {
      fields = await readJson(req);
    }

    const serviceId = Number(fields.service_id);
    const service = db.prepare('SELECT * FROM services WHERE id = ? AND is_active = 1').get(serviceId);
    if (!service) {
      return sendJson(res, 400, { error: 'Prestation sélectionnée invalide ou indisponible.' });
    }

    const clientName = cleanString(fields.client_name, 120) || 'Client';
    const clientPhone = cleanString(fields.client_phone, 30);
    if (!isValidSenegalPhone(clientPhone)) {
      return sendJson(res, 400, { error: 'Veuillez renseigner un numéro de téléphone sénégalais valide (ex: 77 123 45 67).' });
    }
    const clientPhoneNorm = normalizePhone(clientPhone);
    const clientLocation = cleanString(fields.client_location, 140);
    const species = cleanString(fields.species, 60);
    if (!species) {
      return sendJson(res, 400, { error: 'Veuillez indiquer l’espèce animale concernée.' });
    }
    const animalCount = Math.max(1, Math.min(50000, Number(fields.animal_count) || 1));
    const topic = cleanString(fields.topic, 140);
    const allowedUrgency = new Set(['normale', 'elevee', 'critique']);
    const urgencyLevel = service.category === 'urgence'
      ? (allowedUrgency.has(fields.urgency_level) ? fields.urgency_level : 'critique')
      : (allowedUrgency.has(fields.urgency_level) ? fields.urgency_level : 'normale');
    const description = cleanString(fields.description, 3000);
    if (description.length < 10) {
      return sendJson(res, 400, { error: 'Veuillez décrire le problème ou votre question (au moins 10 caractères).' });
    }

    if (files.length > 5) {
      return sendJson(res, 400, { error: 'Vous pouvez joindre au maximum 5 fichiers (photos ou vidéos).' });
    }

    const validatedFiles = [];
    for (const f of files) {
      if (f.buffer.length === 0) continue;
      if (f.buffer.length > 25 * 1024 * 1024) {
        return sendJson(res, 400, { error: `Le fichier « ${f.filename} » dépasse 25 Mo.` });
      }
      const detected = detectMediaExtension(f.mimeType, f.buffer);
      if (!detected) {
        return sendJson(res, 400, { error: `Format de fichier non autorisé pour « ${f.filename} ». Utilisez JPG, PNG, WEBP, MP4, MOV ou WEBM.` });
      }
      validatedFiles.push({ ...f, ...detected });
    }

    const ticketCode = generateCode(service.category === 'urgence' ? 'URG' : 'TVT', 6);
    const rawAccessToken = generateToken(24);
    const tokenHash = sha256(rawAccessToken);
    const now = nowIso();

    const insertRes = db.prepare(`
      INSERT INTO requests (
        ticket_code, access_token_hash, service_id, service_title_snapshot, category_snapshot,
        amount_fcfa, client_name, client_phone, client_phone_norm, client_location,
        species, animal_count, topic, urgency_level, description, status, ticket_used, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'awaiting_payment', 0, ?, ?)
    `).run(
      ticketCode,
      tokenHash,
      service.id,
      service.title,
      service.category,
      service.price_fcfa,
      clientName,
      clientPhone,
      clientPhoneNorm,
      clientLocation,
      species,
      animalCount,
      topic,
      urgencyLevel,
      description,
      now,
      now
    );

    const requestId = Number(insertRes.lastInsertRowid);

    for (const vf of validatedFiles) {
      const storedName = `${ticketCode}-${generateToken(8)}${vf.ext}`;
      const dest = path.join(UPLOADS_DIR, storedName);
      fs.writeFileSync(dest, vf.buffer);
      db.prepare(`
        INSERT INTO request_media (request_id, stored_name, original_name, mime_type, size_bytes, media_type, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(requestId, storedName, vf.filename.slice(0, 180), vf.mime, vf.buffer.length, vf.type, now);
    }

    await pushTablesToSupabase(['requests', 'request_media', 'messages']);
    return sendJson(res, 201, {
      ticket_code: ticketCode,
      access_token: rawAccessToken,
      service_title: service.title,
      category: service.category,
      amount_fcfa: service.price_fcfa,
      media_count: validatedFiles.length,
      status: 'awaiting_payment'
    });
  }

  // Initier un paiement Mobile Money (Wave ou Orange Money)
  if (method === 'POST' && pathname === '/api/payments/initiate') {
    const body = await readJson(req);
    const ticketCode = cleanString(body.ticket_code, 40).toUpperCase();
    const accessToken = cleanString(body.access_token, 120);
    const provider = body.provider === 'wave' || body.provider === 'orange_money' ? body.provider : '';
    const payerPhone = cleanString(body.payer_phone, 30);

    if (!provider) {
      return sendJson(res, 400, { error: 'Choisissez un moyen de paiement : Wave ou Orange Money.' });
    }
    if (!isValidSenegalPhone(payerPhone)) {
      return sendJson(res, 400, { error: 'Saisissez un numéro Mobile Money sénégalais valide.' });
    }

    const reqRow = db.prepare('SELECT * FROM requests WHERE ticket_code = ?').get(ticketCode);
    if (!reqRow || !verifyTicketToken(reqRow, accessToken)) {
      return sendJson(res, 404, { error: 'Demande introuvable ou jeton d’accès invalide.' });
    }
    if (reqRow.status !== 'awaiting_payment') {
      return sendJson(res, 409, { error: 'Ce ticket a déjà été payé ou annulé.' });
    }

    try {
      const payment = await initiatePayment({
        requestRow: reqRow,
        provider,
        payerPhone,
        baseUrl: getBaseUrl(req)
      });
      await pushTablesToSupabase(['payments']);
      return sendJson(res, 201, { payment });
    } catch (err) {
      return sendJson(res, 502, { error: err.message || 'Impossible d’initier le paiement.' });
    }
  }

  // Confirmation en mode démonstration (passe par la VRAIE vérification HMAC webhook interne !)
  if (method === 'POST' && pathname === '/api/payments/demo-confirm') {
    if (getPaymentMode() !== 'demo') {
      return sendJson(res, 403, { error: 'Action désactivée en mode production.' });
    }
    const body = await readJson(req);
    const ticketCode = cleanString(body.ticket_code, 40).toUpperCase();
    const accessToken = cleanString(body.access_token, 120);
    const providerRef = cleanString(body.provider_ref, 80);
    const outcome = ['confirmed', 'failed', 'cancelled'].includes(body.outcome) ? body.outcome : 'confirmed';

    const reqRow = db.prepare('SELECT * FROM requests WHERE ticket_code = ?').get(ticketCode);
    if (!reqRow || !verifyTicketToken(reqRow, accessToken)) {
      return sendJson(res, 404, { error: 'Demande introuvable ou accès refusé.' });
    }

    const payment = db.prepare('SELECT * FROM payments WHERE provider_ref = ? AND request_id = ?').get(providerRef, reqRow.id);
    if (!payment) {
      return sendJson(res, 404, { error: 'Transaction introuvable.' });
    }

    const webhookPayload = {
      event_id: `evt_demo_${Date.now()}`,
      provider: payment.provider,
      provider_ref: payment.provider_ref,
      ticket_code: reqRow.ticket_code,
      amount_fcfa: payment.amount_fcfa,
      currency: 'XOF',
      status: outcome,
      demo_simulation: true,
      timestamp: nowIso()
    };
    const rawWebhook = JSON.stringify(webhookPayload);
    const sig = signDemoWebhookPayload(rawWebhook);

    const sigValid = verifyWebhookSignature({
      provider: payment.provider,
      rawBody: rawWebhook,
      headers: { 'x-demo-signature': sig },
      isDemo: true
    });
    if (!sigValid) {
      return sendJson(res, 401, { error: 'Signature webhook démo invalide.' });
    }

    const result = applyPaymentWebhookResult({
      provider: payment.provider,
      providerRef: payment.provider_ref,
      status: outcome,
      amountPaid: webhookPayload.amount_fcfa,
      eventId: webhookPayload.event_id,
      rawPayload: webhookPayload,
      signatureValid: true
    });

    if (!result.ok) {
      return sendJson(res, result.httpStatus, { error: result.error });
    }

    const updatedReq = db.prepare('SELECT * FROM requests WHERE id = ?').get(reqRow.id);
    await pushTablesToSupabase(['payments', 'requests', 'messages']);
    return sendJson(res, 200, {
      ok: true,
      outcome,
      webhook_verified: true,
      ticket: buildTicketPayload(updatedReq, { includePrivateContact: outcome === 'confirmed', rawToken: accessToken })
    });
  }

  // Webhook live DexPay (Wave & Orange Money Sénégal)
  if (method === 'POST' && pathname === '/api/webhooks/dexpay') {
    const rawBody = await readRawBody(req);
    let payload = {};
    try { payload = JSON.parse(rawBody); } catch { return sendJson(res, 400, { error: 'JSON invalide.' }); }

    const reference = cleanString(payload?.data?.reference || payload?.reference || '', 80);
    if (!reference) {
      return sendJson(res, 400, { error: 'Référence transaction manquante.' });
    }

    const paymentRow = db.prepare('SELECT * FROM payments WHERE provider_ref = ?').get(reference);
    if (!paymentRow) {
      logWebhook({ provider: 'dexpay', eventId: payload.event || '', providerRef: reference, signatureValid: false, httpStatus: 404, payload });
      return sendJson(res, 404, { error: 'Transaction introuvable.' });
    }

    const hasSecret = Boolean(process.env.DEXPAY_WEBHOOK_SECRET || process.env.DEXPAY_SECRET_KEY);
    const sigHeader = req.headers['x-webhook-signature'] || req.headers['x-dexpay-signature'] || '';
    let sigValid = false;
    if (hasSecret && sigHeader) {
      sigValid = verifyWebhookSignature({ provider: 'dexpay', rawBody, headers: req.headers, isDemo: false });
      if (!sigValid) {
        logWebhook({ provider: 'dexpay', eventId: payload.event || '', providerRef: reference, signatureValid: false, httpStatus: 401, payload });
        return sendJson(res, 401, { error: 'Signature DexPay invalide.' });
      }
    }

    // Source de vérité : vérification directe auprès de l'API DexPay
    const dexStatus = await getDexpayCheckoutStatus(reference);
    const evt = String(payload.event || '').toLowerCase();
    let outcome = null;
    if (dexStatus) {
      if (dexStatus.paid) outcome = 'confirmed';
      else if (dexStatus.cancelled) outcome = 'cancelled';
      else if (dexStatus.failed) outcome = 'failed';
    } else if (sigValid) {
      if (evt === 'checkout.completed') outcome = 'confirmed';
      else if (evt === 'checkout.cancelled') outcome = 'cancelled';
      else if (evt === 'checkout.failed') outcome = 'failed';
    }

    if (!outcome) {
      logWebhook({ provider: 'dexpay', eventId: evt, providerRef: reference, signatureValid: sigValid || Boolean(dexStatus), httpStatus: 200, payload });
      return sendJson(res, 200, { ok: true, ignored: true });
    }

    const result = applyPaymentWebhookResult({
      provider: paymentRow.provider,
      providerRef: reference,
      status: outcome,
      amountPaid: payload.amount !== undefined ? Number(payload.amount) : undefined,
      eventId: payload.transaction_id || evt || `dexpay_${Date.now()}`,
      rawPayload: payload,
      signatureValid: sigValid || Boolean(dexStatus)
    });
    await pushTablesToSupabase(['payments', 'requests', 'messages']);
    return sendJson(res, result.httpStatus, result);
  }

  // Webhook live Wave Sénégal
  if (method === 'POST' && pathname === '/api/webhooks/wave') {
    const rawBody = await readRawBody(req);
    let payload = {};
    try { payload = JSON.parse(rawBody); } catch { return sendJson(res, 400, { error: 'JSON invalide.' }); }
    const sigValid = verifyWebhookSignature({ provider: 'wave', rawBody, headers: req.headers, isDemo: false });
    if (!sigValid) {
      logWebhook({ provider: 'wave', eventId: payload.id, providerRef: payload?.data?.client_reference, signatureValid: false, httpStatus: 401, payload });
      return sendJson(res, 401, { error: 'Signature Wave invalide.' });
    }
    const data = payload.data || {};
    const status = data.payment_status === 'succeeded' || payload.type === 'checkout.session.completed'
      ? 'confirmed'
      : data.payment_status === 'cancelled'
        ? 'cancelled'
        : 'failed';
    const result = applyPaymentWebhookResult({
      provider: 'wave',
      providerRef: data.client_reference || '',
      status,
      amountPaid: data.amount !== undefined ? Number(data.amount) : undefined,
      eventId: payload.id || '',
      rawPayload: payload,
      signatureValid: true
    });
    return sendJson(res, result.httpStatus, result);
  }

  // Webhook live Orange Money Sénégal
  if (method === 'POST' && pathname === '/api/webhooks/orange-money') {
    const rawBody = await readRawBody(req);
    let payload = {};
    try { payload = JSON.parse(rawBody); } catch { return sendJson(res, 400, { error: 'JSON invalide.' }); }
    const sigValid = verifyWebhookSignature({ provider: 'orange_money', rawBody, headers: req.headers, isDemo: false });
    if (!sigValid) {
      logWebhook({ provider: 'orange_money', eventId: payload.transactionId, providerRef: payload?.metadata?.provider_ref, signatureValid: false, httpStatus: 401, payload });
      return sendJson(res, 401, { error: 'Signature Orange Money invalide.' });
    }
    const rawStatus = String(payload.status || '').toUpperCase();
    const status = rawStatus === 'SUCCESS' || rawStatus === 'SUCCEEDED'
      ? 'confirmed'
      : rawStatus === 'CANCELLED'
        ? 'cancelled'
        : 'failed';
    const result = applyPaymentWebhookResult({
      provider: 'orange_money',
      providerRef: payload?.metadata?.provider_ref || payload.provider_ref || '',
      status,
      amountPaid: payload.amount?.value !== undefined ? Number(payload.amount.value) : undefined,
      eventId: payload.transactionId || '',
      rawPayload: payload,
      signatureValid: true
    });
    return sendJson(res, result.httpStatus, result);
  }

  // Retrouver un ticket avec code + numéro de téléphone client
  if (method === 'POST' && pathname === '/api/tickets/recover') {
    const lrl = lookupLimiter(ip);
    if (!lrl.allowed) {
      return sendJson(res, 429, { error: `Trop de tentatives. Patientez ${lrl.retryAfter}s.` });
    }
    const body = await readJson(req);
    const ticketCode = cleanString(body.ticket_code, 40).toUpperCase();
    const phoneNorm = normalizePhone(body.client_phone);
    if (!ticketCode || phoneNorm.length !== 9) {
      return sendJson(res, 400, { error: 'Saisissez votre code ticket et le numéro de téléphone utilisé lors de la demande.' });
    }
    const reqRow = db.prepare('SELECT * FROM requests WHERE ticket_code = ?').get(ticketCode);
    if (!reqRow || reqRow.client_phone_norm !== phoneNorm) {
      return sendJson(res, 404, { error: 'Aucun ticket ne correspond à ce code et ce numéro de téléphone.' });
    }
    // Ré-émet un nouveau jeton d'accès sécurisé (le précédent est invalidé)
    const newRawToken = generateToken(24);
    db.prepare('UPDATE requests SET access_token_hash = ?, updated_at = ? WHERE id = ?').run(sha256(newRawToken), nowIso(), reqRow.id);
    const freshRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(reqRow.id);
    return sendJson(res, 200, {
      access_token: newRawToken,
      ticket: buildTicketPayload(freshRow, { includePrivateContact: true, rawToken: newRawToken })
    });
  }

  // Lire un ticket protégé (par token client OU session admin)
  const ticketMatch = pathname.match(/^\/api\/tickets\/([A-Z0-9-]+)$/i);
  if (method === 'GET' && ticketMatch) {
    const code = ticketMatch[1].toUpperCase();
    const token = urlObj.searchParams.get('token') || '';
    const adminSession = getSessionFromRequest(req);
    const reqRow = db.prepare('SELECT * FROM requests WHERE ticket_code = ?').get(code);
    if (!reqRow) return sendJson(res, 404, { error: 'Ticket introuvable.' });
    if (!adminSession && !verifyTicketToken(reqRow, token)) {
      return sendJson(res, 403, { error: 'Accès refusé. Ce ticket est protégé.' });
    }
    if (reqRow.status === 'awaiting_payment' && isDexpayConfigured()) {
      const pendingPay = db.prepare("SELECT * FROM payments WHERE request_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1").get(reqRow.id);
      if (pendingPay) {
        const synced = await syncDexpayPaymentStatus(pendingPay);
        if (synced) await pushTablesToSupabase(['payments', 'requests', 'messages']);
      }
    }
    const freshReq = db.prepare('SELECT * FROM requests WHERE id = ?').get(reqRow.id);
    return sendJson(res, 200, {
      ticket: buildTicketPayload(freshReq, { includePrivateContact: true, rawToken: token })
    });
  }

  // Activer / consommer un ticket à usage unique (empêche toute réutilisation multiple)
  const activateMatch = pathname.match(/^\/api\/tickets\/([A-Z0-9-]+)\/activate$/i);
  if (method === 'POST' && activateMatch) {
    const code = activateMatch[1].toUpperCase();
    const body = await readJson(req);
    const token = cleanString(body.access_token, 120);
    const reqRow = db.prepare('SELECT * FROM requests WHERE ticket_code = ?').get(code);
    if (!reqRow || !verifyTicketToken(reqRow, token)) {
      return sendJson(res, 403, { error: 'Jeton d’accès invalide.' });
    }
    const payment = db.prepare("SELECT * FROM payments WHERE request_id = ? AND status = 'confirmed' LIMIT 1").get(reqRow.id);
    if (!payment) {
      return sendJson(res, 402, { error: 'Le paiement de ce ticket n’est pas encore confirmé.' });
    }
    const now = nowIso();
    // Mise à jour atomique conditionnelle : garantit qu'un ticket ne peut être activé qu'une seule fois
    const upd = db.prepare(`
      UPDATE requests
      SET ticket_used = 1,
          ticket_used_at = ?,
          status = CASE WHEN status = 'paid_waiting' THEN 'in_progress' ELSE status END,
          updated_at = ?
      WHERE id = ? AND ticket_used = 0
    `).run(now, now, reqRow.id);

    const fresh = db.prepare('SELECT * FROM requests WHERE id = ?').get(reqRow.id);
    if (upd.changes === 0) {
      return sendJson(res, 200, {
        already_used: true,
        message: 'Ce ticket a déjà été activé pour cette consultation. Votre accès au dossier existant reste disponible en suivi, mais il ne peut pas servir à ouvrir une nouvelle consultation.',
        ticket: buildTicketPayload(fresh, { includePrivateContact: true, rawToken: token })
      });
    }

    db.prepare(`
      INSERT INTO messages (request_id, sender_role, sender_name, body, created_at)
      VALUES (?, 'system', 'Contrôle de validité', ?, ?)
    `).run(reqRow.id, `Ticket ${reqRow.ticket_code} activé à usage unique. La prise en charge avec le vétérinaire est ouverte.`, now);

    await pushTablesToSupabase(['requests', 'messages']);
    return sendJson(res, 200, {
      already_used: false,
      message: 'Ticket activé avec succès ! Le contact direct du vétérinaire est prêt.',
      ticket: buildTicketPayload(fresh, { includePrivateContact: true, rawToken: token })
    });
  }

  // Envoyer un message client dans son dossier payé
  const msgMatch = pathname.match(/^\/api\/tickets\/([A-Z0-9-]+)\/messages$/i);
  if (method === 'POST' && msgMatch) {
    const code = msgMatch[1].toUpperCase();
    const body = await readJson(req);
    const token = cleanString(body.access_token, 120);
    const text = cleanString(body.body, 2000);
    if (!text) return sendJson(res, 400, { error: 'Le message ne peut pas être vide.' });

    const reqRow = db.prepare('SELECT * FROM requests WHERE ticket_code = ?').get(code);
    if (!reqRow || !verifyTicketToken(reqRow, token)) {
      return sendJson(res, 403, { error: 'Accès refusé.' });
    }
    const payment = db.prepare("SELECT * FROM payments WHERE request_id = ? AND status = 'confirmed' LIMIT 1").get(reqRow.id);
    if (!payment) {
      return sendJson(res, 402, { error: 'Paiement requis avant d’échanger avec le vétérinaire.' });
    }
    if (reqRow.status === 'closed' || reqRow.status === 'cancelled') {
      return sendJson(res, 409, { error: 'Cette consultation est clôturée. Pour une nouvelle demande, veuillez souscrire une nouvelle prestation.' });
    }
    const now = nowIso();
    db.prepare(`
      INSERT INTO messages (request_id, sender_role, sender_name, body, created_at)
      VALUES (?, 'client', ?, ?, ?)
    `).run(reqRow.id, reqRow.client_name, text, now);
    db.prepare('UPDATE requests SET updated_at = ? WHERE id = ?').run(now, reqRow.id);
    const fresh = db.prepare('SELECT * FROM requests WHERE id = ?').get(reqRow.id);
    await pushTablesToSupabase(['messages', 'requests']);
    return sendJson(res, 201, {
      ticket: buildTicketPayload(fresh, { includePrivateContact: true, rawToken: token })
    });
  }

  // Téléchargement PDF du ticket
  const pdfMatch = pathname.match(/^\/api\/tickets\/([A-Z0-9-]+)\/pdf$/i);
  if (method === 'GET' && pdfMatch) {
    const code = pdfMatch[1].toUpperCase();
    const token = urlObj.searchParams.get('token') || '';
    const adminSession = getSessionFromRequest(req);
    const reqRow = db.prepare('SELECT * FROM requests WHERE ticket_code = ?').get(code);
    if (!reqRow) return sendJson(res, 404, { error: 'Ticket introuvable.' });
    if (!adminSession && !verifyTicketToken(reqRow, token)) {
      return sendJson(res, 403, { error: 'Accès refusé au ticket PDF.' });
    }
    const paymentRow = db.prepare('SELECT * FROM payments WHERE request_id = ? ORDER BY id DESC LIMIT 1').get(reqRow.id);
    const settings = getAllSettings();
    const unlockedContact = paymentRow && paymentRow.status === 'confirmed' ? getUnlockedVetContact() : null;
    const pdfBuf = generateTicketPdf({ requestRow: reqRow, paymentRow, settings, unlockedContact });
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Ticket-${reqRow.ticket_code}.pdf"`,
      'Content-Length': pdfBuf.length,
      'Cache-Control': 'no-store'
    });
    res.end(pdfBuf);
    return;
  }

  // Téléchargement PDF d'une ordonnance
  const prescPdfMatch = pathname.match(/^\/api\/prescriptions\/([A-Z0-9-]+)\/pdf$/i);
  if (method === 'GET' && prescPdfMatch) {
    const pCode = prescPdfMatch[1].toUpperCase();
    const token = urlObj.searchParams.get('token') || '';
    const adminSession = getSessionFromRequest(req);
    const prescription = db.prepare('SELECT * FROM prescriptions WHERE prescription_code = ?').get(pCode);
    if (!prescription) return sendJson(res, 404, { error: 'Ordonnance introuvable.' });
    const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(prescription.request_id);
    if (!adminSession && !verifyTicketToken(reqRow, token)) {
      return sendJson(res, 403, { error: 'Accès refusé à cette ordonnance.' });
    }
    const settings = getAllSettings();
    const pdfBuf = generatePrescriptionPdf({ prescription, requestRow: reqRow, settings });
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="Ordonnance-${prescription.prescription_code}.pdf"`,
      'Content-Length': pdfBuf.length,
      'Cache-Control': 'no-store'
    });
    res.end(pdfBuf);
    return;
  }

  // Accès protégé aux médias (photos / vidéos clients)
  const mediaMatch = pathname.match(/^\/api\/media\/([^/]+)$/);
  if (method === 'GET' && mediaMatch) {
    const storedName = path.basename(decodeURIComponent(mediaMatch[1]));
    const token = urlObj.searchParams.get('token') || '';
    const adminSession = getSessionFromRequest(req);
    const mediaRow = db.prepare('SELECT * FROM request_media WHERE stored_name = ?').get(storedName);
    if (!mediaRow) return sendJson(res, 404, { error: 'Média introuvable.' });
    const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(mediaRow.request_id);
    if (!adminSession && !verifyTicketToken(reqRow, token)) {
      return sendJson(res, 403, { error: 'Accès non autorisé à ce média.' });
    }
    const filePath = path.join(UPLOADS_DIR, storedName);
    streamRangeMedia(req, res, filePath, mediaRow.mime_type, mediaRow.original_name);
    return;
  }

  // --- ADMIN AUTH ---
  if (method === 'POST' && pathname === '/api/admin/login') {
    const lrl = loginLimiter(ip);
    if (!lrl.allowed) {
      return sendJson(res, 429, { error: `Trop de tentatives de connexion. Réessayez dans ${lrl.retryAfter}s.` });
    }
    const body = await readJson(req);
    const user = authenticateUser(body.email, body.password);
    if (!user) {
      return sendJson(res, 401, { error: 'Identifiants incorrects. Vérifiez votre e-mail et mot de passe.' });
    }
    cleanupExpiredSessions();
    const { rawToken } = createSession(user);
    const isSecure = req.headers['x-forwarded-proto'] === 'https' || IS_VERCEL;
    setSessionCookie(res, rawToken, isSecure);
    return sendJson(res, 200, { user });
  }

  if (method === 'POST' && pathname === '/api/admin/logout') {
    deleteSession(req);
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/admin/me') {
    const session = getSessionFromRequest(req);
    if (!session) return sendJson(res, 401, { authenticated: false });
    return sendJson(res, 200, {
      authenticated: true,
      user: {
        id: session.user_id,
        email: session.email,
        full_name: session.full_name,
        role: session.role
      },
      payment_mode: getPaymentMode(),
      demo_hint: getPaymentMode() === 'demo' ? {
        email: (process.env.ADMIN_EMAIL || 'veto@terangavet.sn')
      } : null
    });
  }

  // --- ROUTES ADMIN PROTÉGÉES ---
  if (pathname.startsWith('/api/admin/')) {
    const session = requireAdmin(req, res);
    if (!session) return;

    if (method === 'GET' && pathname === '/api/admin/dashboard') {
      const kpi = db.prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN status = 'confirmed' THEN amount_fcfa ELSE 0 END), 0) as total_revenue,
          COUNT(CASE WHEN status = 'confirmed' THEN 1 END) as confirmed_payments,
          COALESCE(SUM(CASE WHEN status = 'confirmed' AND provider = 'wave' THEN amount_fcfa ELSE 0 END), 0) as wave_revenue,
          COALESCE(SUM(CASE WHEN status = 'confirmed' AND provider = 'orange_money' THEN amount_fcfa ELSE 0 END), 0) as om_revenue,
          COUNT(CASE WHEN status = 'confirmed' AND provider = 'wave' THEN 1 END) as wave_count,
          COUNT(CASE WHEN status = 'confirmed' AND provider = 'orange_money' THEN 1 END) as om_count
        FROM payments
      `).get();

      const reqStats = db.prepare(`
        SELECT
          COUNT(CASE WHEN status = 'paid_waiting' THEN 1 END) as waiting_count,
          COUNT(CASE WHEN status = 'in_progress' THEN 1 END) as in_progress_count,
          COUNT(CASE WHEN status = 'closed' THEN 1 END) as closed_count,
          COUNT(CASE WHEN category_snapshot = 'urgence' AND status IN ('paid_waiting', 'in_progress') THEN 1 END) as active_emergencies,
          COUNT(*) as total_requests
        FROM requests
      `).get();

      const byCategory = db.prepare(`
        SELECT category_snapshot as category, COUNT(*) as count, COALESCE(SUM(CASE WHEN status IN ('paid_waiting','in_progress','closed') THEN amount_fcfa ELSE 0 END), 0) as revenue
        FROM requests GROUP BY category_snapshot
      `).all();

      const bySpecies = db.prepare(`
        SELECT species, COUNT(*) as count FROM requests GROUP BY species ORDER BY count DESC LIMIT 8
      `).all();

      const recentUrgencies = db.prepare(`
        SELECT r.*, p.provider, p.status as payment_status,
          (SELECT COUNT(*) FROM request_media m WHERE m.request_id = r.id) as media_count
        FROM requests r
        LEFT JOIN payments p ON p.id = (SELECT id FROM payments WHERE request_id = r.id ORDER BY id DESC LIMIT 1)
        WHERE r.category_snapshot = 'urgence' AND r.status IN ('paid_waiting', 'in_progress')
        ORDER BY r.created_at DESC LIMIT 6
      `).all();

      const prescCount = db.prepare('SELECT COUNT(*) as c FROM prescriptions').get().c;

      return sendJson(res, 200, {
        kpis: {
          ...kpi,
          ...reqStats,
          prescriptions_count: prescCount
        },
        by_category: byCategory,
        by_species: bySpecies,
        active_urgencies: recentUrgencies
      });
    }

    if (method === 'GET' && pathname === '/api/admin/requests') {
      const status = urlObj.searchParams.get('status') || '';
      const category = urlObj.searchParams.get('category') || '';
      const species = urlObj.searchParams.get('species') || '';
      const q = (urlObj.searchParams.get('q') || '').trim().toLowerCase();

      const conditions = [];
      const params = [];
      if (status) { conditions.push('r.status = ?'); params.push(status); }
      if (category) { conditions.push('r.category_snapshot = ?'); params.push(category); }
      if (species) { conditions.push('r.species = ?'); params.push(species); }
      if (q) {
        conditions.push('(LOWER(r.ticket_code) LIKE ? OR LOWER(r.client_name) LIKE ? OR LOWER(r.client_phone) LIKE ? OR LOWER(r.description) LIKE ? OR LOWER(r.topic) LIKE ?)');
        const like = `%${q}%`;
        params.push(like, like, like, like, like);
      }

      const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db.prepare(`
        SELECT r.*,
          p.provider, p.provider_ref, p.status as payment_status, p.confirmed_at as payment_confirmed_at,
          (SELECT COUNT(*) FROM request_media m WHERE m.request_id = r.id) as media_count,
          (SELECT COUNT(*) FROM messages msg WHERE msg.request_id = r.id) as message_count,
          (SELECT COUNT(*) FROM prescriptions pr WHERE pr.request_id = r.id) as prescription_count
        FROM requests r
        LEFT JOIN payments p ON p.id = (SELECT id FROM payments WHERE request_id = r.id ORDER BY id DESC LIMIT 1)
        ${where}
        ORDER BY
          CASE WHEN r.category_snapshot = 'urgence' AND r.status IN ('paid_waiting', 'in_progress') THEN 0 ELSE 1 END,
          CASE WHEN r.status = 'paid_waiting' THEN 0 WHEN r.status = 'in_progress' THEN 1 ELSE 2 END,
          r.created_at DESC
        LIMIT 200
      `).all(...params);
      return sendJson(res, 200, { requests: rows });
    }

    const adminReqMatch = pathname.match(/^\/api\/admin\/requests\/(\d+)$/);
    if (adminReqMatch) {
      const id = Number(adminReqMatch[1]);
      const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
      if (!reqRow) return sendJson(res, 404, { error: 'Dossier introuvable.' });

      if (method === 'GET') {
        const data = buildTicketPayload(reqRow, { includePrivateContact: true, rawToken: '' });
        return sendJson(res, 200, { request: { id: reqRow.id, vet_notes: reqRow.vet_notes, ...data } });
      }

      if (method === 'PATCH') {
        const body = await readJson(req);
        const allowedStatus = new Set(['awaiting_payment', 'paid_waiting', 'in_progress', 'closed', 'cancelled']);
        const newStatus = allowedStatus.has(body.status) ? body.status : reqRow.status;
        const vetNotes = body.vet_notes !== undefined ? cleanString(body.vet_notes, 4000) : reqRow.vet_notes;
        const markUsed = body.ticket_used === true ? 1 : reqRow.ticket_used;
        const usedAt = (markUsed === 1 && !reqRow.ticket_used_at) ? nowIso() : reqRow.ticket_used_at;

        db.prepare(`
          UPDATE requests
          SET status = ?, vet_notes = ?, ticket_used = ?, ticket_used_at = ?, updated_at = ?
          WHERE id = ?
        `).run(newStatus, vetNotes, markUsed, usedAt, nowIso(), id);

        const fresh = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
        await pushTablesToSupabase(['requests']);
        return sendJson(res, 200, {
          request: { id: fresh.id, vet_notes: fresh.vet_notes, ...buildTicketPayload(fresh, { includePrivateContact: true }) }
        });
      }
    }

    const adminMsgMatch = pathname.match(/^\/api\/admin\/requests\/(\d+)\/messages$/);
    if (method === 'POST' && adminMsgMatch) {
      const id = Number(adminMsgMatch[1]);
      const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
      if (!reqRow) return sendJson(res, 404, { error: 'Dossier introuvable.' });
      const body = await readJson(req);
      const text = cleanString(body.body, 3000);
      if (!text) return sendJson(res, 400, { error: 'Le message est vide.' });
      const now = nowIso();
      const settings = getAllSettings();
      db.prepare(`
        INSERT INTO messages (request_id, sender_role, sender_name, body, created_at)
        VALUES (?, 'vet', ?, ?, ?)
      `).run(id, settings.doctor_name || session.full_name, text, now);

      // Passe automatiquement en "in_progress" + ticket utilisé dès que le vétérinaire répond
      db.prepare(`
        UPDATE requests
        SET status = CASE WHEN status = 'paid_waiting' THEN 'in_progress' ELSE status END,
            ticket_used = 1,
            ticket_used_at = COALESCE(ticket_used_at, ?),
            updated_at = ?
        WHERE id = ?
      `).run(now, now, id);

      const fresh = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
      await pushTablesToSupabase(['messages', 'requests']);
      return sendJson(res, 201, {
        request: { id: fresh.id, vet_notes: fresh.vet_notes, ...buildTicketPayload(fresh, { includePrivateContact: true }) }
      });
    }

    const adminPrescMatch = pathname.match(/^\/api\/admin\/requests\/(\d+)\/prescriptions$/);
    if (method === 'POST' && adminPrescMatch) {
      const id = Number(adminPrescMatch[1]);
      const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
      if (!reqRow) return sendJson(res, 404, { error: 'Dossier introuvable.' });
      const body = await readJson(req);
      const animalInfo = cleanString(body.animal_info, 200) || `${reqRow.species} (${reqRow.animal_count} sujet(s))`;
      const diagnosis = cleanString(body.diagnosis, 600);
      if (!diagnosis) return sendJson(res, 400, { error: 'Indiquez le diagnostic ou l’indication.' });
      const items = Array.isArray(body.items) ? body.items
        .map(it => ({
          drug: cleanString(it.drug, 180),
          dosage: cleanString(it.dosage, 220),
          duration: cleanString(it.duration, 100),
          instructions: cleanString(it.instructions, 260)
        }))
        .filter(it => it.drug) : [];
      if (items.length === 0) return sendJson(res, 400, { error: 'Ajoutez au moins un médicament ou produit.' });
      const recommendations = cleanString(body.recommendations, 1500);
      const settings = getAllSettings();
      const prescCode = generateCode('ORD', 5);
      const now = nowIso();
      db.prepare(`
        INSERT INTO prescriptions (prescription_code, request_id, ticket_code, animal_info, diagnosis, items_json, recommendations, vet_name, issued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(prescCode, id, reqRow.ticket_code, animalInfo, diagnosis, JSON.stringify(items), recommendations, settings.doctor_name || session.full_name, now);

      db.prepare(`
        INSERT INTO messages (request_id, sender_role, sender_name, body, created_at)
        VALUES (?, 'system', 'Ordonnance numérique', ?, ?)
      `).run(id, `Une nouvelle ordonnance vétérinaire (${prescCode}) a été émise par ${settings.doctor_name || session.full_name}. Elle est disponible au téléchargement en PDF dans votre espace.`, now);

      const fresh = db.prepare('SELECT * FROM requests WHERE id = ?').get(id);
      await pushTablesToSupabase(['prescriptions', 'messages', 'requests']);
      return sendJson(res, 201, {
        prescription_code: prescCode,
        pdf_url: `/api/prescriptions/${encodeURIComponent(prescCode)}/pdf`,
        request: { id: fresh.id, vet_notes: fresh.vet_notes, ...buildTicketPayload(fresh, { includePrivateContact: true }) }
      });
    }

    if (method === 'GET' && pathname === '/api/admin/prescriptions') {
      const rows = db.prepare(`
        SELECT pr.*, r.client_name, r.client_phone, r.species
        FROM prescriptions pr
        JOIN requests r ON r.id = pr.request_id
        ORDER BY pr.issued_at DESC LIMIT 200
      `).all().map(p => ({
        ...p,
        items: (() => { try { return JSON.parse(p.items_json || '[]'); } catch { return []; } })()
      }));
      return sendJson(res, 200, { prescriptions: rows });
    }

    if (method === 'GET' && pathname === '/api/admin/payments') {
      const payments = db.prepare(`
        SELECT p.*, r.client_name, r.service_title_snapshot, r.category_snapshot, r.species
        FROM payments p
        JOIN requests r ON r.id = p.request_id
        ORDER BY p.created_at DESC LIMIT 200
      `).all();
      const webhooks = db.prepare(`
        SELECT * FROM webhook_logs ORDER BY id DESC LIMIT 60
      `).all();
      return sendJson(res, 200, { payments, webhooks });
    }

    if (method === 'GET' && pathname === '/api/admin/services') {
      const rows = db.prepare('SELECT * FROM services ORDER BY sort_order ASC, id ASC').all().map(formatServiceRow);
      return sendJson(res, 200, { services: rows });
    }

    if (method === 'POST' && pathname === '/api/admin/services') {
      const body = await readJson(req);
      const category = ['consultation', 'conseil', 'urgence'].includes(body.category) ? body.category : 'consultation';
      const title = cleanString(body.title, 140);
      const price = Math.max(0, Math.round(Number(body.price_fcfa) || 0));
      if (!title) return sendJson(res, 400, { error: 'Le titre de la prestation est requis.' });
      const slug = `${title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`;
      const features = Array.isArray(body.features) ? body.features.map(f => cleanString(f, 180)).filter(Boolean) : [];
      const resIns = db.prepare(`
        INSERT INTO services (slug, category, title, subtitle, description, features_json, price_fcfa, cta_label, badge, response_sla, is_active, sort_order, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        slug,
        category,
        title,
        cleanString(body.subtitle, 200),
        cleanString(body.description, 1000),
        JSON.stringify(features),
        price,
        cleanString(body.cta_label, 60) || 'DEMANDER',
        cleanString(body.badge, 50),
        cleanString(body.response_sla, 100),
        body.is_active === false ? 0 : 1,
        Number(body.sort_order) || 10,
        nowIso()
      );
      const created = db.prepare('SELECT * FROM services WHERE id = ?').get(Number(resIns.lastInsertRowid));
      await pushTablesToSupabase(['services']);
      return sendJson(res, 201, { service: formatServiceRow(created) });
    }

    const svcMatch = pathname.match(/^\/api\/admin\/services\/(\d+)$/);
    if (svcMatch) {
      const id = Number(svcMatch[1]);
      const existing = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
      if (!existing) return sendJson(res, 404, { error: 'Prestation introuvable.' });

      if (method === 'PUT') {
        const body = await readJson(req);
        const category = ['consultation', 'conseil', 'urgence'].includes(body.category) ? body.category : existing.category;
        const title = cleanString(body.title, 140) || existing.title;
        const price = body.price_fcfa !== undefined ? Math.max(0, Math.round(Number(body.price_fcfa) || 0)) : existing.price_fcfa;
        const features = Array.isArray(body.features)
          ? body.features.map(f => cleanString(f, 180)).filter(Boolean)
          : (() => { try { return JSON.parse(existing.features_json || '[]'); } catch { return []; } })();

        db.prepare(`
          UPDATE services
          SET category = ?, title = ?, subtitle = ?, description = ?, features_json = ?,
              price_fcfa = ?, cta_label = ?, badge = ?, response_sla = ?, is_active = ?, sort_order = ?, updated_at = ?
          WHERE id = ?
        `).run(
          category,
          title,
          body.subtitle !== undefined ? cleanString(body.subtitle, 200) : existing.subtitle,
          body.description !== undefined ? cleanString(body.description, 1000) : existing.description,
          JSON.stringify(features),
          price,
          body.cta_label !== undefined ? cleanString(body.cta_label, 60) : existing.cta_label,
          body.badge !== undefined ? cleanString(body.badge, 50) : existing.badge,
          body.response_sla !== undefined ? cleanString(body.response_sla, 100) : existing.response_sla,
          body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active,
          body.sort_order !== undefined ? Number(body.sort_order) || 0 : existing.sort_order,
          nowIso(),
          id
        );
        const updated = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
        await pushTablesToSupabase(['services']);
        return sendJson(res, 200, { service: formatServiceRow(updated) });
      }

      if (method === 'DELETE') {
        db.prepare('DELETE FROM services WHERE id = ?').run(id);
        await deleteFromSupabase('services', 'id', id);
        return sendJson(res, 200, { ok: true });
      }
    }

    if (method === 'GET' && pathname === '/api/admin/settings') {
      const s = getAllSettings();
      let activities = [];
      let specialties = [];
      try { activities = JSON.parse(s.activities || '[]'); } catch { activities = []; }
      try { specialties = JSON.parse(s.specialties || '[]'); } catch { specialties = []; }
      return sendJson(res, 200, {
        settings: { ...s, activities, specialties, payment_mode: getPaymentMode() }
      });
    }

    if (method === 'PUT' && pathname === '/api/admin/settings') {
      const body = await readJson(req);
      const textKeys = [
        'clinic_name', 'clinic_tagline', 'doctor_name', 'doctor_title', 'doctor_bio',
        'doctor_credentials', 'location', 'address_detail', 'opening_hours',
        'tiktok_handle', 'public_email', 'protected_phone', 'protected_whatsapp',
        'wave_merchant_name', 'om_merchant_name', 'demo_notice'
      ];
      for (const k of textKeys) {
        if (body[k] !== undefined) setSetting(k, cleanString(body[k], 1500));
      }
      if (body.tiktok_url !== undefined) setSetting('tiktok_url', sanitizeUrl(body.tiktok_url));
      if (body.logo_url !== undefined) setSetting('logo_url', sanitizeUrl(body.logo_url) || '/assets/vet-logo.jpg?v=suv2');
      if (body.doctor_photo_url !== undefined) setSetting('doctor_photo_url', sanitizeUrl(body.doctor_photo_url) || '/assets/vet-doctor.jpg');
      if (body.clinic_photo_url !== undefined) setSetting('clinic_photo_url', sanitizeUrl(body.clinic_photo_url) || '/assets/cabinet-hero.jpg');
      if (Array.isArray(body.activities)) {
        setSetting('activities', JSON.stringify(body.activities.map(a => cleanString(a, 240)).filter(Boolean)));
      }
      if (Array.isArray(body.specialties)) {
        setSetting('specialties', JSON.stringify(body.specialties.map(sp => cleanString(sp, 60)).filter(Boolean)));
      }
      if (body.doctor_name !== undefined && cleanString(body.doctor_name, 120)) {
        db.prepare('UPDATE users SET full_name = ? WHERE id = ?').run(cleanString(body.doctor_name, 120), session.user_id);
      }
      await pushTablesToSupabase(['settings', 'users']);
      return sendJson(res, 200, { ok: true, settings: getAllSettings() });
    }

    if (method === 'POST' && pathname === '/api/admin/settings/upload') {
      const parsed = await parseMultipart(req, 10 * 1024 * 1024);
      const slot = ['logo_url', 'doctor_photo_url', 'clinic_photo_url'].includes(parsed.fields.slot)
        ? parsed.fields.slot
        : '';
      const file = parsed.files[0];
      if (!slot || !file) return sendJson(res, 400, { error: 'Image ou emplacement manquant.' });
      const detected = detectMediaExtension(file.mimeType, file.buffer);
      if (!detected || detected.type !== 'image') {
        return sendJson(res, 400, { error: 'Format image requis (JPG, PNG, WEBP).' });
      }
      const filename = `${slot}-${Date.now()}${detected.ext}`;
      let publicUrl = await uploadToSupabaseStorage(`brand/${filename}`, file.buffer, file.mimeType || 'image/jpeg');
      if (!publicUrl) {
        fs.writeFileSync(path.join(BRAND_UPLOADS_DIR, filename), file.buffer);
        publicUrl = IS_VERCEL ? `/api/brand-uploads/${filename}` : `/assets/uploads/${filename}`;
      }
      setSetting(slot, publicUrl);
      await pushTablesToSupabase(['settings']);
      return sendJson(res, 201, { url: publicUrl, slot });
    }
  }

  if (method === 'GET' && pathname.startsWith('/api/brand-uploads/')) {
    const filename = path.basename(pathname.replace('/api/brand-uploads/', ''));
    const filePath = path.join(BRAND_UPLOADS_DIR, filename);
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      serveStaticFile(res, filePath);
      return;
    }
    return sendJson(res, 404, { error: 'Fichier introuvable.' });
  }

  return sendJson(res, 404, { error: 'Endpoint API introuvable.' });
}

async function handleRequest(req, res) {
  setSecurityHeaders(res);
  try {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (
      (urlObj.pathname === '/api' || urlObj.pathname === '/api/' || urlObj.pathname === '/api/index' || urlObj.pathname === '/api/index.js') &&
      urlObj.searchParams.has('__apiPath')
    ) {
      const apiPath = urlObj.searchParams.getAll('__apiPath').filter(Boolean).join('/');
      urlObj.searchParams.delete('__apiPath');
      if (apiPath) {
        urlObj.pathname = `/api/${apiPath.replace(/^\/+/, '')}`;
      }
    }
    const pathname = urlObj.pathname;

    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, urlObj);
      return;
    }

    // Pages HTML
    if (pathname === '/admin' || pathname === '/admin/' || pathname === '/admin.html') {
      serveStaticFile(res, path.join(PUBLIC_DIR, 'admin.html'));
      return;
    }

    // Fichiers statiques sécurisés (empêche path traversal)
    const safeRel = pathname === '/' ? 'index.html' : path.normalize(pathname).replace(/^(\.\.(\/|\\|$))+/, '').replace(/^\/+/, '');
    const candidate = path.join(PUBLIC_DIR, safeRel);
    if (!candidate.startsWith(PUBLIC_DIR)) {
      res.writeHead(403);
      res.end('Accès refusé');
      return;
    }

    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      serveStaticFile(res, candidate);
    } else {
      serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
    }
  } catch (err) {
    console.error('[SERVER ERROR]', err);
    if (!res.headersSent) {
      sendJson(res, 500, { error: err.message || 'Erreur interne du serveur.' });
    }
  }
}

module.exports = handleRequest;

if (require.main === module) {
  const server = http.createServer(handleRequest);
  server.listen(PORT, HOST, () => {
    console.log(`\n✅ SEN Urgences Véto démarré sur http://localhost:${PORT}`);
    console.log(`🔐 Espace administrateur : http://localhost:${PORT}/admin`);
    console.log(`💳 Mode de paiement : ${getPaymentMode().toUpperCase()}\n`);
  });
}
