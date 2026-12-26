'use strict';

const crypto = require('node:crypto');
const { db, nowIso, getAllSettings } = require('./db');
const { hmacSha256, safeEqualHex, formatFcfa } = require('./security');

const DEMO_WEBHOOK_SECRET = process.env.WEBHOOK_DEMO_SECRET || crypto.createHash('sha256').update('terangavet-demo-webhook-key-v1').digest('hex');

function isDexpayConfigured() {
  return Boolean((process.env.DEXPAY_PUBLIC_KEY || '').trim());
}

function isDexpaySandbox() {
  const pub = (process.env.DEXPAY_PUBLIC_KEY || '').trim();
  const sec = (process.env.DEXPAY_SECRET_KEY || '').trim();
  return pub.startsWith('pk_test_') || sec.startsWith('sk_test_');
}

function getDexpayBaseUrl() {
  const explicit = (process.env.DEXPAY_BASE_URL || '').trim();
  if (explicit) return explicit.replace(/\/$/, '');
  return isDexpaySandbox()
    ? 'https://api-sandbox.dexpay.africa/api/v1'
    : 'https://api.dexpay.africa/api/v1';
}

function getPaymentMode() {
  if (process.env.PAYMENT_MODE === 'live' || isDexpayConfigured()) return 'live';
  return 'demo';
}

function normalizeSenegalPhone9(raw) {
  const digits = String(raw || '').replace(/\D+/g, '');
  const local = digits.startsWith('221') ? digits.slice(3) : digits;
  return /^[0-9]{9}$/.test(local) ? local : null;
}

async function getDexpayCheckoutStatus(reference) {
  const apiKey = (process.env.DEXPAY_PUBLIC_KEY || '').trim();
  if (!apiKey || !reference) return null;
  try {
    const resp = await fetch(`${getDexpayBaseUrl()}/checkout-sessions/${encodeURIComponent(reference)}`, {
      headers: { 'x-api-key': apiKey }
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const session = json.data || json;
    const st = String(session.status || '').toLowerCase();
    return {
      status: st,
      paid: st === 'completed' || st === 'paid' || st === 'success',
      failed: st === 'failed' || st === 'expired',
      cancelled: st === 'cancelled' || st === 'canceled',
      raw: json
    };
  } catch {
    return null;
  }
}

async function syncDexpayPaymentStatus(paymentRow) {
  if (!paymentRow || paymentRow.status !== 'pending' || !isDexpayConfigured()) return null;
  const st = await getDexpayCheckoutStatus(paymentRow.provider_ref);
  if (!st) return null;
  if (st.paid) {
    return applyPaymentWebhookResult({
      provider: paymentRow.provider,
      providerRef: paymentRow.provider_ref,
      status: 'confirmed',
      eventId: `dexpay_sync_${Date.now()}`,
      rawPayload: st.raw,
      signatureValid: true
    });
  }
  if (st.cancelled || st.failed) {
    return applyPaymentWebhookResult({
      provider: paymentRow.provider,
      providerRef: paymentRow.provider_ref,
      status: st.cancelled ? 'cancelled' : 'failed',
      eventId: `dexpay_sync_${Date.now()}`,
      rawPayload: st.raw,
      signatureValid: true
    });
  }
  return null;
}

function makeProviderRef(provider) {
  const prefix = provider === 'wave' ? 'WV' : 'OM';
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${ts}-${rnd}`;
}

/**
 * Initialise une session de paiement Wave Sénégal ou Orange Money Sénégal.
 * - En mode "demo" : crée une transaction en attente prête à être confirmée via le webhook signé HMAC interne.
 * - En mode "live" : appelle les endpoints API officiels si les clés d'environnement sont configurées.
 */
async function initiatePayment({ requestRow, provider, payerPhone, baseUrl }) {
  const mode = getPaymentMode();
  const settings = getAllSettings();
  const providerRef = makeProviderRef(provider);
  const createdAt = nowIso();
  const amount = Number(requestRow.amount_fcfa);

  let checkoutUrl = '';
  let externalPayload = { mode, provider, initiated_at: createdAt };

  if (mode === 'live') {
    if (isDexpayConfigured() || (!process.env.WAVE_API_KEY && !process.env.OM_CLIENT_ID)) {
      const apiKey = (process.env.DEXPAY_PUBLIC_KEY || '').trim();
      if (!apiKey) {
        throw new Error('Clé publique DexPay (DEXPAY_PUBLIC_KEY) non configurée sur le serveur.');
      }
      const apiBase = getDexpayBaseUrl();
      const localPhone = normalizeSenegalPhone9(payerPhone) || payerPhone;
      const resp = await fetch(`${apiBase}/checkout-sessions`, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          reference: providerRef,
          item_name: requestRow.service_title_snapshot || 'Consultation vétérinaire SEN Urgences Véto',
          amount,
          currency: 'XOF',
          countryISO: 'SN',
          is_one_shot_payment: true,
          webhook_url: `${baseUrl}/api/webhooks/dexpay`,
          success_url: `${baseUrl}/?payment=success&ticket=${encodeURIComponent(requestRow.ticket_code)}`,
          failure_url: `${baseUrl}/?payment=failed&ticket=${encodeURIComponent(requestRow.ticket_code)}`,
          customer: {
            name: requestRow.client_name || 'Client',
            phone: localPhone
          },
          metadata: {
            ticket_code: requestRow.ticket_code,
            request_id: requestRow.id,
            provider
          }
        })
      });
      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`Erreur DexPay (${resp.status}) : ${text.slice(0, 220)}`);
      }
      const json = await resp.json();
      const session = json.data || json;
      const hostedUrl = session.payment_url || session.sandbox_payment_url || session.checkout_url || '';
      checkoutUrl = hostedUrl;
      externalPayload = {
        ...externalPayload,
        gateway: 'dexpay',
        dexpay_session_id: session.id || null,
        payment_url: hostedUrl
      };
    } else if (provider === 'wave') {
      const apiKey = process.env.WAVE_API_KEY;
      if (!apiKey) {
        throw new Error('Clé API Wave (WAVE_API_KEY) non configurée sur le serveur.');
      }
      const apiBase = process.env.WAVE_API_BASE || 'https://api.wave.com';
      const resp = await fetch(`${apiBase}/v1/checkout/sessions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: String(amount),
          currency: 'XOF',
          client_reference: providerRef,
          error_url: `${baseUrl}/?payment=error&ticket=${encodeURIComponent(requestRow.ticket_code)}`,
          success_url: `${baseUrl}/?payment=success&ticket=${encodeURIComponent(requestRow.ticket_code)}`
        })
      });
      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`Erreur Wave Checkout (${resp.status}) : ${text.slice(0, 200)}`);
      }
      const data = await resp.json();
      checkoutUrl = data.wave_launch_url || '';
      externalPayload = { ...externalPayload, wave_id: data.id, checkout_status: data.checkout_status };
    } else if (provider === 'orange_money') {
      const clientId = process.env.OM_CLIENT_ID;
      const clientSecret = process.env.OM_CLIENT_SECRET;
      const merchantCode = process.env.OM_MERCHANT_CODE;
      if (!clientId || !clientSecret || !merchantCode) {
        throw new Error('Identifiants API Orange Money (OM_CLIENT_ID / OM_CLIENT_SECRET / OM_MERCHANT_CODE) non configurés.');
      }
      const apiBase = process.env.OM_API_BASE || 'https://api.orange-sonatel.com';
      // 1. Token OAuth2
      const tokenResp = await fetch(`${apiBase}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret
        }).toString()
      });
      if (!tokenResp.ok) {
        throw new Error(`Échec authentification Orange Money (${tokenResp.status}).`);
      }
      const tokenData = await tokenResp.json();
      // 2. Création transaction QR / WebPay
      const payResp = await fetch(`${apiBase}/api/eWallet/v4/qrcode`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${tokenData.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: { unit: 'XOF', value: amount },
          code: merchantCode,
          metadata: { provider_ref: providerRef, ticket_code: requestRow.ticket_code },
          name: settings.om_merchant_name || settings.clinic_name || 'SEN URGENCES VÉTO',
          validity: 900,
          callbackSuccessUrl: `${baseUrl}/?payment=success&ticket=${encodeURIComponent(requestRow.ticket_code)}`,
          callbackCancelUrl: `${baseUrl}/?payment=cancel&ticket=${encodeURIComponent(requestRow.ticket_code)}`
        })
      });
      if (!payResp.ok) {
        const text = await payResp.text();
        throw new Error(`Erreur Orange Money (${payResp.status}) : ${text.slice(0, 200)}`);
      }
      const payData = await payResp.json();
      checkoutUrl = payData.deepLink || payData.shortLink || '';
      externalPayload = { ...externalPayload, qr_id: payData.qrId, deep_link: checkoutUrl };
    }
  }

  const res = db.prepare(`
    INSERT INTO payments (
      request_id, ticket_code, provider, provider_ref, payer_phone, amount_fcfa,
      currency, status, mode, checkout_url, webhook_verified, raw_payload, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'XOF', 'pending', ?, ?, 0, ?, ?)
  `).run(
    requestRow.id,
    requestRow.ticket_code,
    provider,
    providerRef,
    payerPhone,
    amount,
    mode,
    checkoutUrl,
    JSON.stringify(externalPayload),
    createdAt
  );

  return {
    id: Number(res.lastInsertRowid),
    provider,
    provider_ref: providerRef,
    amount_fcfa: amount,
    payer_phone: payerPhone,
    mode,
    status: 'pending',
    checkout_url: checkoutUrl,
    merchant_name: provider === 'wave' ? settings.wave_merchant_name : settings.om_merchant_name,
    created_at: createdAt
  };
}

function logWebhook({ provider, eventId, providerRef, signatureValid, httpStatus, payload }) {
  db.prepare(`
    INSERT INTO webhook_logs (provider, event_id, provider_ref, signature_valid, http_status, payload_json, received_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    provider,
    eventId || '',
    providerRef || '',
    signatureValid ? 1 : 0,
    httpStatus,
    JSON.stringify(payload || {}).slice(0, 4000),
    nowIso()
  );
}

/**
 * Vérification de signature webhook (HMAC-SHA256).
 * Compatible Wave-Signature (t=...,v1=...), Orange Money X-OM-Signature, et mode démo X-Demo-Signature.
 */
function verifyWebhookSignature({ provider, rawBody, headers, isDemo = false }) {
  if (isDemo) {
    const sig = headers['x-demo-signature'] || '';
    const expected = hmacSha256(DEMO_WEBHOOK_SECRET, rawBody);
    return safeEqualHex(sig, expected);
  }
  if (provider === 'wave') {
    const secret = process.env.WAVE_WEBHOOK_SECRET || '';
    if (!secret) return false;
    const header = headers['wave-signature'] || '';
    const parts = Object.fromEntries(header.split(',').map(p => p.trim().split('=')));
    if (!parts.t || !parts.v1) return false;
    const expected = hmacSha256(secret, `${parts.t}${rawBody}`);
    return safeEqualHex(parts.v1, expected);
  }
  if (provider === 'dexpay') {
    const secret = process.env.DEXPAY_WEBHOOK_SECRET || process.env.DEXPAY_SECRET_KEY || '';
    if (!secret) return false;
    const sig = headers['x-webhook-signature'] || headers['x-dexpay-signature'] || '';
    if (!sig) return false;
    const expected = hmacSha256(secret, rawBody);
    return safeEqualHex(sig.replace(/^sha256=/i, ''), expected);
  }
  if (provider === 'orange_money') {
    const secret = process.env.OM_WEBHOOK_SECRET || '';
    if (!secret) return false;
    const sig = headers['x-om-signature'] || headers['x-signature'] || '';
    const expected = hmacSha256(secret, rawBody);
    return safeEqualHex(sig, expected);
  }
  return false;
}

/**
 * Traite de manière atomique et idempotente une notification de paiement confirmé/échoué.
 * Ne génère jamais de doublon si le prestataire renvoie le même webhook.
 */
function applyPaymentWebhookResult({ provider, providerRef, status, amountPaid, eventId, rawPayload, signatureValid }) {
  const payment = db.prepare('SELECT * FROM payments WHERE provider_ref = ? AND provider = ?').get(providerRef, provider);
  if (!payment) {
    logWebhook({ provider, eventId, providerRef, signatureValid, httpStatus: 404, payload: rawPayload });
    return { ok: false, httpStatus: 404, error: 'Transaction introuvable.' };
  }

  // Vérifier que le montant correspond bien au montant attendu pour empêcher toute falsification
  if (status === 'confirmed' && amountPaid !== undefined && Number(amountPaid) !== Number(payment.amount_fcfa)) {
    logWebhook({ provider, eventId, providerRef, signatureValid, httpStatus: 400, payload: { ...rawPayload, mismatch: true } });
    return { ok: false, httpStatus: 400, error: 'Montant payé incohérent avec la prestation.' };
  }

  // Idempotence : si déjà confirmé, on acquitte 200 sans réinitialiser ticket_used ni dupliquer le message
  if (payment.status === 'confirmed' && status === 'confirmed') {
    logWebhook({ provider, eventId, providerRef, signatureValid, httpStatus: 200, payload: { ...rawPayload, idempotent: true } });
    return { ok: true, httpStatus: 200, alreadyConfirmed: true, ticket_code: payment.ticket_code };
  }

  const now = nowIso();
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(`
      UPDATE payments
      SET status = ?, webhook_verified = ?, raw_payload = ?, confirmed_at = CASE WHEN ? = 'confirmed' THEN ? ELSE confirmed_at END
      WHERE id = ?
    `).run(status, signatureValid ? 1 : 0, JSON.stringify(rawPayload || {}), status, now, payment.id);

    if (status === 'confirmed') {
      const reqRow = db.prepare('SELECT * FROM requests WHERE id = ?').get(payment.request_id);
      if (reqRow && reqRow.status === 'awaiting_payment') {
        db.prepare(`
          UPDATE requests SET status = 'paid_waiting', updated_at = ? WHERE id = ?
        `).run(now, reqRow.id);
        const providerLabel = provider === 'wave' ? 'Wave Sénégal' : 'Orange Money Sénégal';
        db.prepare(`
          INSERT INTO messages (request_id, sender_role, sender_name, body, created_at)
          VALUES (?, 'system', 'Système de paiement', ?, ?)
        `).run(
          reqRow.id,
          `Paiement de ${formatFcfa(payment.amount_fcfa)} confirmé automatiquement via ${providerLabel} (réf. ${providerRef}). Votre ticket ${reqRow.ticket_code} est actif et le contact direct du vétérinaire est désormais débloqué.`,
          now
        );
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  logWebhook({ provider, eventId, providerRef, signatureValid, httpStatus: 200, payload: rawPayload });
  return { ok: true, httpStatus: 200, ticket_code: payment.ticket_code, status };
}

function signDemoWebhookPayload(rawBody) {
  return hmacSha256(DEMO_WEBHOOK_SECRET, rawBody);
}

module.exports = {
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
};
