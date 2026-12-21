'use strict';

/**
 * Générateur PDF 1.4 pur Node.js (zéro dépendance externe).
 * Produit des tickets électroniques et des ordonnances vétérinaires nets,
 * avec accents français (WinAnsiEncoding), emblème vectoriel et code-barres Code-39 scannable.
 */

const { formatFcfa, formatDateFr } = require('./security');

// Mapping caractères hors ASCII -> WinAnsiEncoding (ISO-8859-1 / cp1252)
const CP1252_EXTRA = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87,
  'ˆ': 0x88, '‰': 0x89, 'Š': 0x8A, '‹': 0x8B, 'Œ': 0x8C, 'Ž': 0x8E,
  '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B, 'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F
};

function escapePdfString(text) {
  const s = String(text ?? '').replace(/\r?\n/g, ' ');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const code = ch.charCodeAt(0);
    if (ch === '\\' || ch === '(' || ch === ')') {
      out += '\\' + ch;
    } else if (code >= 0x20 && code <= 0x7E) {
      out += ch;
    } else if (code >= 0xA0 && code <= 0xFF) {
      out += '\\' + code.toString(8).padStart(3, '0');
    } else if (CP1252_EXTRA[ch] !== undefined) {
      out += '\\' + CP1252_EXTRA[ch].toString(8).padStart(3, '0');
    } else if (ch === ' ') {
      out += ' ';
    } else {
      // fallback espace/tiret propre pour les caractères exotiques (emoji etc.)
      if (code === 0x202F || code === 0x00A0) out += ' ';
      else if (code === 0x2713 || code === 0x2714) out += 'v';
    }
  }
  return out;
}

function wrapText(text, maxChars = 72) {
  const paragraphs = String(text ?? '').replace(/\r/g, '').split('\n');
  const lines = [];
  for (const p of paragraphs) {
    const words = p.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lines.push('');
      continue;
    }
    let current = '';
    for (const w of words) {
      if ((current + ' ' + w).trim().length <= maxChars) {
        current = (current + ' ' + w).trim();
      } else {
        if (current) lines.push(current);
        current = w.length > maxChars ? w.slice(0, maxChars) : w;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

// Encodage Code-39 (véritable code-barres scannable)
const CODE39 = {
  '0': 'nnnwwnwnn', '1': 'wnnwnnnnw', '2': 'nnwwnnnnw', '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw', '5': 'wnnwwnnnn', '6': 'nnwwwnnnn', '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn', '9': 'nnwwnnwnn', 'A': 'wnnnnwnnw', 'B': 'nnwnnwnnw',
  'C': 'wnwnnwnnn', 'D': 'nnnnwwnnw', 'E': 'wnnnwwnnn', 'F': 'nnwnwwnnn',
  'G': 'nnnnnwwnw', 'H': 'wnnnnwwnn', 'I': 'nnwnnwwnn', 'J': 'nnnnwwwnn',
  'K': 'wnnnnnnww', 'L': 'nnwnnnnww', 'M': 'wnwnnnnwn', 'N': 'nnnnwnnww',
  'O': 'wnnnwnnwn', 'P': 'nnwnwnnwn', 'Q': 'nnnnnnwww', 'R': 'wnnnnnwwn',
  'S': 'nnwnnnwwn', 'T': 'nnnnwnwwn', 'U': 'wwnnnnnnw', 'V': 'nwwnnnnnw',
  'W': 'wwwnnnnnn', 'X': 'nwnnwnnnw', 'Y': 'wwnnwnnnn', 'Z': 'nwwnwnnnn',
  '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn'
};

function drawBarcode39(cmds, text, x, y, height, narrow = 1.25) {
  const clean = '*' + String(text).toUpperCase().replace(/[^0-9A-Z\-. ]/g, '-') + '*';
  const wide = narrow * 2.5;
  let curX = x;
  cmds.push('0.06 0.16 0.11 rg');
  for (let i = 0; i < clean.length; i++) {
    const pattern = CODE39[clean[i]];
    if (!pattern) continue;
    for (let j = 0; j < 9; j++) {
      const w = pattern[j] === 'w' ? wide : narrow;
      if (j % 2 === 0) {
        cmds.push(`${curX.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${height.toFixed(2)} re f`);
      }
      curX += w;
    }
    curX += narrow; // gap inter-caractère
  }
  return curX - x;
}

function drawClinicEmblem(cmds, cx, cy, size = 34) {
  const r = size / 2;
  // Cercle fond émeraude bordure or
  cmds.push('0.85 0.47 0.02 rg'); // gold
  cmds.push(`${cx - r - 2} ${cy - r - 2} ${size + 4} ${size + 4} re f`);
  cmds.push('0.06 0.32 0.20 rg'); // deep emerald
  cmds.push(`${cx - r} ${cy - r} ${size} ${size} re f`);
  // Croix médicale blanche centrée
  const armW = size * 0.24;
  const armL = size * 0.62;
  cmds.push('1 1 1 rg');
  cmds.push(`${(cx - armW / 2).toFixed(2)} ${(cy - armL / 2).toFixed(2)} ${armW.toFixed(2)} ${armL.toFixed(2)} re f`);
  cmds.push(`${(cx - armL / 2).toFixed(2)} ${(cy - armW / 2).toFixed(2)} ${armL.toFixed(2)} ${armW.toFixed(2)} re f`);
}

function textCmd(cmds, font, size, x, y, text, color = '0.09 0.12 0.10') {
  cmds.push(`${color} rg`);
  cmds.push(`BT /${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td (${escapePdfString(text)}) Tj ET`);
}

function rectFill(cmds, x, y, w, h, rgb) {
  cmds.push(`${rgb} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
}

function rectStroke(cmds, x, y, w, h, rgb = '0.82 0.86 0.83', lineW = 0.8) {
  cmds.push(`${lineW} w ${rgb} RG ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`);
}

function line(cmds, x1, y1, x2, y2, rgb = '0.85 0.88 0.86', lineW = 0.7) {
  cmds.push(`${lineW} w ${rgb} RG ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S`);
}

function compilePdf(contentStream, pageW = 595.28, pageH = 841.89) {
  const streamBytes = Buffer.from(contentStream, 'latin1');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    `3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >> endobj`,
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >> endobj',
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >> endobj',
    `6 0 obj << /Length ${streamBytes.length} >>\nstream\n${contentStream}\nendstream endobj`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj + '\n';
  }
  const xrefPos = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

function generateTicketPdf({ requestRow, paymentRow, settings, unlockedContact }) {
  const cmds = [];
  const W = 595.28;
  const H = 841.89;
  const M = 42;
  const innerW = W - M * 2;
  const isUrgence = requestRow.category_snapshot === 'urgence';
  const accent = isUrgence ? '0.78 0.14 0.14' : '0.06 0.32 0.20';

  // Bordure carte ticket
  rectFill(cmds, M - 8, 56, innerW + 16, H - 104, '0.99 0.995 0.99');
  rectStroke(cmds, M - 8, 56, innerW + 16, H - 104, '0.80 0.85 0.82', 1.1);

  // Bandeau header
  rectFill(cmds, M - 8, H - 148, innerW + 16, 100, accent);
  rectFill(cmds, M - 8, H - 152, innerW + 16, 4, '0.85 0.47 0.02'); // filet or

  // Emblème vectoriel
  drawClinicEmblem(cmds, M + 24, H - 98, 42);

  textCmd(cmds, 'F2', 16, M + 58, H - 84, settings.clinic_name || 'Cabinet Vétérinaire Teranga Vet', '1 1 1');
  textCmd(cmds, 'F1', 10, M + 58, H - 101, `${settings.doctor_name || 'Dr. Amadou Diallo'} — Médecin Vétérinaire`, '0.90 0.96 0.92');
  textCmd(cmds, 'F1', 8.5, M + 58, H - 116, settings.location || 'Saint-Louis, Sénégal', '0.82 0.92 0.86');

  // Badge type document à droite
  textCmd(cmds, 'F2', 9, W - M - 156, H - 80, isUrgence ? 'TICKET URGENCE PRIORITAIRE' : 'TICKET ÉLECTRONIQUE OFFICIEL', '1 0.88 0.60');
  textCmd(cmds, 'F2', 14, W - M - 156, H - 100, requestRow.ticket_code, '1 1 1');
  textCmd(cmds, 'F1', 8.5, W - M - 156, H - 116, 'USAGE UNIQUE — NON CESSIBLE', '0.92 0.96 0.93');

  let y = H - 182;

  // Bandeau statut paiement
  const isConfirmed = paymentRow && paymentRow.status === 'confirmed';
  rectFill(cmds, M + 8, y - 34, innerW - 16, 42, isConfirmed ? '0.90 0.97 0.92' : '0.99 0.94 0.88');
  rectStroke(cmds, M + 8, y - 34, innerW - 16, 42, isConfirmed ? '0.14 0.50 0.29' : '0.85 0.47 0.02', 0.9);
  textCmd(
    cmds,
    'F2',
    11,
    M + 22,
    y - 11,
    isConfirmed ? 'STATUT DU PAIEMENT : PAYÉ — CONFIRMÉ AUTOMATIQUEMENT' : 'STATUT DU PAIEMENT : EN ATTENTE DE CONFIRMATION',
    isConfirmed ? '0.06 0.35 0.20' : '0.70 0.36 0.02'
  );
  textCmd(
    cmds,
    'F1',
    9,
    M + 22,
    y - 25,
    requestRow.ticket_used
      ? `Ticket déjà activé / utilisé le ${formatDateFr(requestRow.ticket_used_at)} (accès suivi conservé)`
      : 'Ticket actif — Valable pour 1 seule consultation / demande',
    '0.22 0.28 0.25'
  );

  y -= 58;

  // Grille informations principales (2 colonnes)
  const col1 = M + 12;
  const col2 = M + innerW / 2 + 12;
  const row = (label, value, x, curY, boldVal = false) => {
    textCmd(cmds, 'F1', 8, x, curY, label.toUpperCase(), '0.40 0.46 0.42');
    textCmd(cmds, boldVal ? 'F2' : 'F1', 11, x, curY - 14, value || '—', '0.08 0.12 0.10');
  };

  textCmd(cmds, 'F2', 11, col1, y, 'DÉTAILS DE LA PRESTATION', accent);
  line(cmds, col1, y - 6, W - M - 12, y - 6, '0.82 0.86 0.83', 0.8);
  y -= 26;

  row('Numéro de référence', requestRow.ticket_code, col1, y, true);
  row('Date & heure du paiement', formatDateFr(paymentRow?.confirmed_at || requestRow.created_at), col2, y);
  y -= 36;

  row('Prestation achetée', requestRow.service_title_snapshot, col1, y, true);
  row('Montant payé', formatFcfa(requestRow.amount_fcfa), col2, y, true);
  y -= 36;

  row(
    'Moyen de paiement',
    paymentRow ? (paymentRow.provider === 'wave' ? 'Wave Sénégal' : 'Orange Money Sénégal') : '—',
    col1,
    y
  );
  row('Référence transaction', paymentRow?.provider_ref || '—', col2, y);
  y -= 36;

  row('Client / Éleveur', requestRow.client_name || 'Non renseigné', col1, y);
  row('Téléphone client', requestRow.client_phone || '—', col2, y);
  y -= 36;

  row('Espèce animale', `${requestRow.species} (${requestRow.animal_count || 1} sujet(s))`, col1, y);
  row('Localité', requestRow.client_location || 'Sénégal', col2, y);
  y -= 44;

  // Motif & description
  textCmd(cmds, 'F2', 11, col1, y, 'MOTIF DE LA DEMANDE', accent);
  line(cmds, col1, y - 6, W - M - 12, y - 6, '0.82 0.86 0.83', 0.8);
  y -= 22;
  if (requestRow.topic) {
    textCmd(cmds, 'F2', 10, col1, y, `Sujet : ${requestRow.topic}`, '0.12 0.18 0.15');
    y -= 16;
  }
  const descLines = wrapText(requestRow.description, 82).slice(0, 6);
  for (const dl of descLines) {
    textCmd(cmds, 'F1', 9.5, col1, y, dl, '0.18 0.22 0.20');
    y -= 13;
  }

  y -= 14;

  // Encadré coordonnées débloquées (UNIQUEMENT si paiement confirmé !)
  rectFill(cmds, M + 8, y - 78, innerW - 16, 86, '0.94 0.96 0.95');
  rectStroke(cmds, M + 8, y - 78, innerW - 16, 86, accent, 1.0);
  textCmd(cmds, 'F2', 10.5, col1 + 6, y - 10, 'ACCÈS AU SERVICE VÉTÉRINAIRE', accent);
  if (isConfirmed && unlockedContact) {
    textCmd(cmds, 'F1', 9.5, col1 + 6, y - 28, `Médecin vétérinaire : ${settings.doctor_name}`, '0.10 0.15 0.12');
    textCmd(cmds, 'F2', 12, col1 + 6, y - 47, `Ligne directe / WhatsApp : ${unlockedContact.phone}`, '0.06 0.32 0.20');
    textCmd(cmds, 'F1', 8.5, col1 + 6, y - 64, 'Présentez la référence de ce ticket lors de votre échange avec le vétérinaire. Ce ticket est strictement à usage unique.', '0.32 0.38 0.35');
  } else {
    textCmd(cmds, 'F1', 9.5, col1 + 6, y - 34, 'Les coordonnées directes du vétérinaire sont verrouillées jusqu’à confirmation du paiement.', '0.50 0.28 0.05');
  }

  y -= 104;

  // Code-barres Code-39 centré
  const tmpCmds = [];
  const realWidth = drawBarcode39(tmpCmds, requestRow.ticket_code, 0, 0, 42, 1.15);
  const startX = (W - realWidth) / 2;
  drawBarcode39(cmds, requestRow.ticket_code, startX, 112, 42, 1.15);
  textCmd(cmds, 'F2', 9.5, startX + realWidth / 2 - 44, 98, requestRow.ticket_code, '0.12 0.18 0.15');

  // Pied de page
  line(cmds, M + 8, 84, W - M - 8, 84, '0.82 0.86 0.83', 0.6);
  textCmd(cmds, 'F1', 7.8, M + 10, 70, `${settings.clinic_name} — ${settings.doctor_credentials || 'Cabinet vétérinaire agréé'}`, '0.40 0.45 0.42');
  textCmd(cmds, 'F1', 7.8, M + 10, 60, `TikTok professionnel : ${settings.tiktok_handle || '@terangavet.sn'} | Document généré automatiquement — ${formatDateFr(new Date().toISOString())}`, '0.45 0.50 0.47');

  return compilePdf(cmds.join('\n'), W, H);
}

function generatePrescriptionPdf({ prescription, requestRow, settings }) {
  const cmds = [];
  const W = 595.28;
  const H = 841.89;
  const M = 44;
  const innerW = W - M * 2;
  const accent = '0.06 0.32 0.20';

  // En-tête ordonnance
  rectFill(cmds, 0, H - 118, W, 118, accent);
  rectFill(cmds, 0, H - 122, W, 4, '0.85 0.47 0.02');
  drawClinicEmblem(cmds, M + 22, H - 62, 42);
  textCmd(cmds, 'F2', 17, M + 56, H - 48, settings.clinic_name || 'Cabinet Vétérinaire Teranga Vet', '1 1 1');
  textCmd(cmds, 'F1', 10, M + 56, H - 66, `${prescription.vet_name || settings.doctor_name} — ${settings.doctor_title || 'Médecin Vétérinaire'}`, '0.90 0.96 0.92');
  textCmd(cmds, 'F1', 8.5, M + 56, H - 82, settings.doctor_credentials || '', '0.82 0.91 0.86');
  textCmd(cmds, 'F1', 8.5, M + 56, H - 96, settings.location || 'Saint-Louis, Sénégal', '0.82 0.91 0.86');

  let y = H - 156;
  textCmd(cmds, 'F2', 15, M, y, 'ORDONNANCE VÉTÉRINAIRE NUMÉRIQUE', accent);
  textCmd(cmds, 'F2', 10, W - M - 150, y + 2, `Réf. : ${prescription.prescription_code}`, '0.25 0.30 0.27');
  y -= 14;
  line(cmds, M, y, W - M, y, accent, 1.2);
  y -= 24;

  // Bloc patient / propriétaire
  rectFill(cmds, M, y - 54, innerW, 60, '0.95 0.97 0.95');
  rectStroke(cmds, M, y - 54, innerW, 60, '0.80 0.86 0.82', 0.8);
  textCmd(cmds, 'F2', 9.5, M + 12, y - 10, `Propriétaire / Éleveur : ${requestRow.client_name}`, '0.08 0.12 0.10');
  textCmd(cmds, 'F1', 9, W - M - 170, y - 10, `Date : ${formatDateFr(prescription.issued_at)}`, '0.25 0.30 0.27');
  textCmd(cmds, 'F1', 9, M + 12, y - 27, `Animal / Lot : ${prescription.animal_info}`, '0.15 0.20 0.17');
  textCmd(cmds, 'F1', 9, W - M - 170, y - 27, `Ticket : ${requestRow.ticket_code}`, '0.25 0.30 0.27');
  textCmd(cmds, 'F1', 9, M + 12, y - 44, `Localité : ${requestRow.client_location || 'Sénégal'} | Tél : ${requestRow.client_phone}`, '0.25 0.30 0.27');
  y -= 80;

  // Orientation diagnostique
  textCmd(cmds, 'F2', 10.5, M, y, 'ORIENTATION DIAGNOSTIQUE / INDICATION', accent);
  y -= 15;
  for (const dl of wrapText(prescription.diagnosis, 86).slice(0, 4)) {
    textCmd(cmds, 'F1', 10, M, y, dl, '0.12 0.16 0.14');
    y -= 14;
  }
  y -= 14;

  // Prescription items
  textCmd(cmds, 'F2', 10.5, M, y, 'PRESCRIPTION & POSOLOGIE', accent);
  y -= 8;
  line(cmds, M, y, W - M, y, '0.80 0.85 0.82', 0.8);
  y -= 18;

  let items = [];
  try { items = JSON.parse(prescription.items_json || '[]'); } catch { items = []; }
  items.forEach((item, idx) => {
    rectFill(cmds, M, y - 34, innerW, 42, idx % 2 === 0 ? '0.98 0.99 0.98' : '1 1 1');
    rectStroke(cmds, M, y - 34, innerW, 42, '0.86 0.89 0.87', 0.6);
    textCmd(cmds, 'F2', 10.5, M + 10, y - 6, `${idx + 1}. ${item.drug || ''}`, '0.06 0.28 0.17');
    textCmd(cmds, 'F2', 9, W - M - 165, y - 6, item.duration ? `Durée : ${item.duration}` : '', '0.30 0.35 0.32');
    textCmd(cmds, 'F1', 9.2, M + 20, y - 21, `Posologie : ${item.dosage || 'Selon avis vétérinaire'}`, '0.15 0.20 0.17');
    if (item.instructions) {
      textCmd(cmds, 'F1', 8.5, M + 20, y - 31, `Consigne : ${item.instructions}`, '0.35 0.40 0.37');
    }
    y -= 50;
  });

  if (prescription.recommendations) {
    y -= 8;
    textCmd(cmds, 'F2', 10.5, M, y, 'RECOMMANDATIONS & MESURES SANITAIRES', accent);
    y -= 16;
    for (const rl of wrapText(prescription.recommendations, 86).slice(0, 6)) {
      textCmd(cmds, 'F1', 9.5, M, y, rl, '0.18 0.22 0.20');
      y -= 13;
    }
  }

  // Zone signature
  const sigY = 148;
  rectStroke(cmds, W - M - 190, sigY - 52, 190, 68, '0.78 0.84 0.80', 0.8);
  textCmd(cmds, 'F1', 8.5, W - M - 180, sigY + 2, 'Signature & Cachet numérique', '0.40 0.45 0.42');
  textCmd(cmds, 'F2', 11, W - M - 180, sigY - 22, prescription.vet_name || settings.doctor_name, accent);
  textCmd(cmds, 'F1', 8, W - M - 180, sigY - 38, `Validé le ${formatDateFr(prescription.issued_at)}`, '0.35 0.40 0.37');

  // Pied de page
  line(cmds, M, 68, W - M, 68, '0.82 0.86 0.83', 0.7);
  textCmd(cmds, 'F1', 7.5, M, 54, 'Ordonnance délivrée dans le cadre d’une téléconsultation vétérinaire. Respecter strictement les délais d’attente avant consommation.', '0.42 0.46 0.44');
  textCmd(cmds, 'F1', 7.5, M, 43, `${settings.clinic_name} — ${settings.public_email || ''} — Réf. ${prescription.prescription_code}`, '0.42 0.46 0.44');

  return compilePdf(cmds.join('\n'), W, H);
}

module.exports = {
  generateTicketPdf,
  generatePrescriptionPdf
};
