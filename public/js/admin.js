(() => {
  'use strict';

  const state = {
    user: null,
    activeTab: 'overview',
    services: [],
    currentDossierId: null
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fcfa(val) {
    return `${Math.round(Number(val) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function toast(msg, type = 'success') {
    const el = $('#adm-toast');
    el.className = `alert alert-${type}`;
    el.textContent = msg;
    el.hidden = false;
    setTimeout(() => { el.hidden = true; }, 4000);
  }

  const STATUS_BADGE = {
    awaiting_payment: ['badge-slate', 'Paiement en attente'],
    paid_waiting: ['badge-gold', 'Payé — En attente'],
    in_progress: ['badge-emerald', 'En cours'],
    closed: ['badge-slate', 'Clôturée'],
    cancelled: ['badge-danger', 'Annulée']
  };

  const CAT_BADGE = {
    consultation: ['badge-emerald', 'Consultation'],
    conseil: ['badge-gold', 'Conseil'],
    urgence: ['badge-danger', 'URGENCE']
  };

  async function api(url, opts = {}) {
    const resp = await fetch(url, { cache: 'no-store', ...opts });
    if (resp.status === 401 && !url.includes('/login')) {
      showLogin();
      throw new Error('Session expirée.');
    }
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || `Erreur (${resp.status})`);
    return data;
  }

  function showLogin() {
    $('#admin-login-view').hidden = false;
    $('#admin-app-view').hidden = true;
  }

  function showApp(user, paymentMode) {
    state.user = user;
    $('#admin-login-view').hidden = true;
    $('#admin-app-view').hidden = false;
    $('#adm-user-name').textContent = user.full_name || user.email;
    $('#adm-mode-indicator').textContent = paymentMode === 'live'
      ? 'Production — API Wave & Orange Money actives'
      : 'SEN Urgences Véto — Plateforme officielle';
    switchTab(state.activeTab);
  }

  async function checkAuth() {
    try {
      const data = await fetch('/api/admin/me');
      if (!data.ok) return showLogin();
      const json = await data.json();
      if (json.authenticated) {
        const sRes = await api('/api/admin/settings');
        $('#adm-brand-logo').src = sRes.settings.logo_url || '/assets/vet-logo.jpg';
        $('#adm-brand-name').textContent = sRes.settings.clinic_name || 'SEN Urgences Véto';
        showApp(json.user, json.payment_mode);
      } else {
        showLogin();
      }
    } catch {
      showLogin();
    }
  }

  const TAB_TITLES = {
    overview: 'Vue d’ensemble',
    urgences: 'File prioritaire — Urgences vétérinaires',
    requests: 'Consultations & Historique',
    payments: 'Paiements Mobile Money & Tickets',
    prescriptions: 'Ordonnances numériques',
    services: 'Prestations & Tarifs',
    settings: 'Profil du cabinet & Paramètres'
  };

  async function switchTab(tab) {
    state.activeTab = tab;
    $$('.admin-nav button').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    $$('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== tab; });
    $('#adm-page-title').textContent = TAB_TITLES[tab] || 'Tableau de bord';

    try {
      if (tab === 'overview') await renderOverview();
      else if (tab === 'urgences') await renderUrgences();
      else if (tab === 'requests') await renderRequests();
      else if (tab === 'payments') await renderPayments();
      else if (tab === 'prescriptions') await renderPrescriptions();
      else if (tab === 'services') await renderServices();
      else if (tab === 'settings') await renderSettings();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function updateSidebarBadges(activeEmergencies, waitingCount) {
    const bu = $('#badge-urgences');
    const bw = $('#badge-waiting');
    bu.textContent = activeEmergencies;
    bu.hidden = !activeEmergencies;
    bw.textContent = waitingCount;
    bw.hidden = !waitingCount;
  }

  async function renderOverview() {
    const data = await api('/api/admin/dashboard');
    const k = data.kpis;
    updateSidebarBadges(k.active_emergencies, k.waiting_count);

    const maxPay = Math.max(1, Number(k.wave_revenue) + Number(k.om_revenue));
    const wavePct = Math.round((Number(k.wave_revenue) / maxPay) * 100);
    const omPct = Math.round((Number(k.om_revenue) / maxPay) * 100);
    const maxSpecies = Math.max(1, ...data.by_species.map(s => s.count));

    const panel = $('[data-panel="overview"]');
    panel.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-label">Recettes confirmées</div>
          <div class="kpi-value">${esc(fcfa(k.total_revenue))}</div>
          <div class="kpi-sub">${esc(k.confirmed_payments)} paiement(s) validé(s)</div>
        </div>
        <div class="kpi-card urgent">
          <div class="kpi-label">Urgences actives</div>
          <div class="kpi-value">${esc(k.active_emergencies)}</div>
          <div class="kpi-sub">Priorité immédiate</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">En attente de réponse</div>
          <div class="kpi-value">${esc(k.waiting_count)}</div>
          <div class="kpi-sub">${esc(k.in_progress_count)} en cours • ${esc(k.closed_count)} clôturée(s)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Ordonnances émises</div>
          <div class="kpi-value">${esc(k.prescriptions_count)}</div>
          <div class="kpi-sub">Documents PDF archivés</div>
        </div>
      </div>

      ${data.active_urgencies.length ? `
        <div class="panel" style="border-color:#f5b9b9;background:#fffafa;">
          <div class="panel-head">
            <h2 style="color:#991b1b;">🚨 Urgences en attente de prise en charge</h2>
            <button type="button" class="btn btn-danger btn-sm" id="goto-urgences-btn">Voir toutes</button>
          </div>
          <div class="table-wrap">
            <table class="data-table">
              <thead><tr><th>Ticket</th><th>Client</th><th>Espèce</th><th>Motif</th><th>Paiement</th><th></th></tr></thead>
              <tbody>
                ${data.active_urgencies.map(u => `
                  <tr>
                    <td><strong>${esc(u.ticket_code)}</strong><div style="font-size:0.74rem;color:var(--text-muted);">${esc(fmtDate(u.created_at))}</div></td>
                    <td>${esc(u.client_name)}<div style="font-size:0.76rem;color:var(--text-muted);">${esc(u.client_location || u.client_phone)}</div></td>
                    <td><strong>${esc(u.species)}</strong></td>
                    <td>${esc(u.topic || u.description.slice(0, 60))}</td>
                    <td><span class="badge ${u.provider === 'wave' ? 'badge-wave' : 'badge-om'}">${u.provider === 'wave' ? 'Wave' : 'Orange Money'}</span></td>
                    <td><button type="button" class="btn btn-danger btn-sm" data-open-dossier="${u.id}">Ouvrir</button></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}

      <div class="split-2">
        <div class="panel">
          <div class="panel-head"><h3>Répartition Mobile Money</h3></div>
          <div class="bar-row">
            <div class="bar-meta"><span>Wave Sénégal (${k.wave_count})</span><strong>${esc(fcfa(k.wave_revenue))} (${wavePct}%)</strong></div>
            <div class="bar-track"><div class="bar-fill wave" style="width:${wavePct}%"></div></div>
          </div>
          <div class="bar-row">
            <div class="bar-meta"><span>Orange Money (${k.om_count})</span><strong>${esc(fcfa(k.om_revenue))} (${omPct}%)</strong></div>
            <div class="bar-track"><div class="bar-fill om" style="width:${omPct}%"></div></div>
          </div>
          <div style="margin-top:18px;">
            <h4 style="margin:0 0 10px;font-size:0.88rem;color:var(--emerald-950);">Par catégorie de prestation</h4>
            ${data.by_category.map(c => {
              const label = CAT_BADGE[c.category]?.[1] || c.category;
              return `<div style="display:flex;justify-content:space-between;font-size:0.85rem;padding:6px 0;border-bottom:1px solid #edf2ee;">
                <span>${esc(label)} (${c.count})</span><strong>${esc(fcfa(c.revenue))}</strong>
              </div>`;
            }).join('')}
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Demandes par espèce animale</h3></div>
          ${data.by_species.map(s => `
            <div class="bar-row">
              <div class="bar-meta"><span>${esc(s.species)}</span><strong>${s.count} demande(s)</strong></div>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.round((s.count / maxSpecies) * 100)}%"></div></div>
            </div>
          `).join('') || '<p style="color:var(--text-muted);font-size:0.86rem;">Aucune donnée pour le moment.</p>'}
        </div>
      </div>
    `;

    $('#goto-urgences-btn', panel)?.addEventListener('click', () => switchTab('urgences'));
    $$('[data-open-dossier]', panel).forEach(b => b.addEventListener('click', () => openDossier(Number(b.dataset.openDossier))));
  }

  async function renderUrgences() {
    const data = await api('/api/admin/requests?category=urgence');
    const panel = $('[data-panel="urgences"]');
    panel.innerHTML = `
      <div class="panel" style="border-color:#f5b9b9;">
        <div class="panel-head">
          <h2 style="color:#991b1b;">🚨 Toutes les demandes d’urgence (${data.requests.length})</h2>
        </div>
        ${buildRequestsTableHtml(data.requests)}
      </div>
    `;
    $$('[data-open-dossier]', panel).forEach(b => b.addEventListener('click', () => openDossier(Number(b.dataset.openDossier))));
  }

  async function renderRequests() {
    const params = new URLSearchParams();
    const q = $('#filter-q').value.trim();
    const status = $('#filter-status').value;
    const category = $('#filter-category').value;
    const species = $('#filter-species').value;
    if (q) params.set('q', q);
    if (status) params.set('status', status);
    if (category) params.set('category', category);
    if (species) params.set('species', species);

    const data = await api(`/api/admin/requests?${params.toString()}`);
    const wrap = $('#requests-table-wrap');
    wrap.innerHTML = buildRequestsTableHtml(data.requests);
    $$('[data-open-dossier]', wrap).forEach(b => b.addEventListener('click', () => openDossier(Number(b.dataset.openDossier))));
  }

  function buildRequestsTableHtml(rows) {
    if (!rows.length) {
      return '<p style="text-align:center;color:var(--text-muted);padding:18px;">Aucune demande trouvée.</p>';
    }
    return `
      <table class="data-table">
        <thead>
          <tr>
            <th>Ticket</th>
            <th>Client</th>
            <th>Prestation</th>
            <th>Espèce</th>
            <th>Montant</th>
            <th>Statut</th>
            <th>Médias</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(r => {
            const sb = STATUS_BADGE[r.status] || ['badge-slate', r.status];
            const cb = CAT_BADGE[r.category_snapshot] || ['badge-slate', r.category_snapshot];
            return `
              <tr>
                <td>
                  <strong>${esc(r.ticket_code)}</strong>
                  <div style="font-size:0.73rem;color:var(--text-muted);">${esc(fmtDate(r.created_at))}</div>
                </td>
                <td>
                  <strong>${esc(r.client_name)}</strong>
                  <div style="font-size:0.75rem;color:var(--text-muted);">${esc(r.client_phone)} ${r.client_location ? '• ' + esc(r.client_location) : ''}</div>
                </td>
                <td><span class="badge ${cb[0]}">${cb[1]}</span></td>
                <td>${esc(r.species)} <small style="color:var(--text-muted);">(${r.animal_count})</small></td>
                <td>
                  <strong>${esc(fcfa(r.amount_fcfa))}</strong>
                  <div style="font-size:0.72rem;color:var(--text-muted);">${r.provider === 'wave' ? 'Wave' : r.provider === 'orange_money' ? 'Orange Money' : '—'}</div>
                </td>
                <td>
                  <span class="badge ${sb[0]}">${sb[1]}</span>
                  ${r.ticket_used ? '<div style="font-size:0.68rem;color:var(--emerald-800);font-weight:700;margin-top:2px;">✓ Ticket utilisé</div>' : ''}
                </td>
                <td>${r.media_count ? `📎 ${r.media_count}` : '—'}</td>
                <td style="white-space:nowrap;">
                  <button type="button" class="btn btn-primary btn-sm" data-open-dossier="${r.id}">Ouvrir</button>
                  <a href="/api/tickets/${encodeURIComponent(r.ticket_code)}/pdf" class="btn btn-outline btn-sm">PDF</a>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  }

  async function openDossier(id) {
    state.currentDossierId = id;
    const data = await api(`/api/admin/requests/${id}`);
    const r = data.request;
    const isUrgence = r.category === 'urgence';
    const sb = STATUS_BADGE[r.status] || ['badge-slate', r.status];

    $('#dossier-modal-header').classList.toggle('urgence', isUrgence);
    $('#dossier-modal-title').textContent = `${isUrgence ? '🚨 ' : ''}Dossier ${r.ticket_code} — ${r.client_name}`;
    $('#dossier-modal-sub').textContent = `${r.service_title} • ${fcfa(r.amount_fcfa)} • ${fmtDate(r.created_at)}`;

    const mediaHtml = r.media.length
      ? `
        <div class="media-gallery">
          ${r.media.map(m => m.media_type === 'video'
            ? `<div class="media-item"><video src="${esc(m.url)}" controls preload="metadata"></video></div>`
            : `<div class="media-item"><a href="${esc(m.url)}" target="_blank" rel="noopener"><img src="${esc(m.url)}" alt="${esc(m.original_name)}" /></a></div>`
          ).join('')}
        </div>
      `
      : '<p style="font-size:0.84rem;color:var(--text-muted);margin:4px 0 0;">Aucune photo ou vidéo jointe.</p>';

    const prescHtml = r.prescriptions.length
      ? r.prescriptions.map(p => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:10px;margin-bottom:6px;background:#fefce8;">
            <div><strong>${esc(p.prescription_code)}</strong> <small>(${esc(fmtDate(p.issued_at))})</small><div style="font-size:0.8rem;">${esc(p.diagnosis)}</div></div>
            <a href="${esc(p.pdf_url)}" class="btn btn-gold btn-sm">PDF</a>
          </div>
        `).join('')
      : '<p style="font-size:0.83rem;color:var(--text-muted);margin:4px 0 0;">Aucune ordonnance émise pour ce dossier.</p>';

    $('#dossier-modal-body').innerHTML = `
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:14px;">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          <span class="badge ${sb[0]}">${sb[1]}</span>
          <span class="badge ${r.payment?.status === 'confirmed' ? 'badge-emerald' : 'badge-warn'}">
            ${r.payment?.status === 'confirmed' ? `Payé (${r.payment.provider === 'wave' ? 'Wave' : 'OM'})` : 'Paiement non confirmé'}
          </span>
          <span class="badge ${r.ticket_used ? 'badge-slate' : 'badge-gold'}">
            ${r.ticket_used ? 'Ticket consommé (usage unique)' : 'Ticket non encore consommé'}
          </span>
        </div>
        <a href="/api/tickets/${encodeURIComponent(r.ticket_code)}/pdf" class="btn btn-outline btn-sm">📥 Ticket PDF</a>
      </div>

      <div class="ticket-grid" style="background:var(--surface-alt);border-radius:12px;padding:12px 14px;margin-bottom:14px;">
        <div class="ticket-field"><small>Client</small><strong>${esc(r.client_name)}</strong></div>
        <div class="ticket-field"><small>Téléphone client</small><strong><a href="tel:${esc(r.client_phone)}">${esc(r.client_phone)}</a></strong></div>
        <div class="ticket-field"><small>Localité</small><strong>${esc(r.client_location || 'Non renseignée')}</strong></div>
        <div class="ticket-field"><small>Espèce / Effectif</small><strong>${esc(r.species)} (${r.animal_count} sujet(s))</strong></div>
      </div>

      <div style="margin-bottom:14px;">
        <strong style="font-size:0.86rem;">Motif : ${esc(r.topic || '—')}</strong>
        <p style="margin:6px 0 0;font-size:0.9rem;color:var(--text);background:#fff;border:1px solid var(--border);border-radius:10px;padding:10px 12px;">${esc(r.description)}</p>
      </div>

      <div style="margin-bottom:16px;">
        <strong style="font-size:0.86rem;">Photos &amp; vidéos du client (${r.media.length})</strong>
        ${mediaHtml}
      </div>

      <!-- Gestion du statut et notes privées -->
      <form id="dossier-status-form" style="background:var(--emerald-50);border:1px solid #cce3d6;border-radius:12px;padding:12px 14px;margin-bottom:16px;">
        <div class="form-row-2">
          <div class="form-group" style="margin-bottom:8px;">
            <label for="d-status">Statut du dossier</label>
            <select id="d-status" class="form-control">
              <option value="paid_waiting" ${r.status === 'paid_waiting' ? 'selected' : ''}>Payé — En attente</option>
              <option value="in_progress" ${r.status === 'in_progress' ? 'selected' : ''}>En cours</option>
              <option value="closed" ${r.status === 'closed' ? 'selected' : ''}>Clôturée</option>
              <option value="cancelled" ${r.status === 'cancelled' ? 'selected' : ''}>Annulée</option>
            </select>
          </div>
          <div class="form-group" style="margin-bottom:8px;justify-content:flex-end;">
            <label style="display:flex;align-items:center;gap:8px;cursor:pointer;margin-top:20px;">
              <input id="d-used" type="checkbox" ${r.ticket_used ? 'checked disabled' : ''} />
              <span>Marquer le ticket comme utilisé (usage unique)</span>
            </label>
          </div>
        </div>
        <div class="form-group" style="margin-bottom:8px;">
          <label for="d-notes">Notes cliniques internes (privées)</label>
          <textarea id="d-notes" class="form-control" style="min-height:68px;">${esc(r.vet_notes || '')}</textarea>
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Enregistrer le suivi</button>
      </form>

      <!-- Fil de messagerie vétérinaire -> client -->
      <div class="chat-panel" style="margin-bottom:16px;">
        <div class="chat-header">💬 Échanges avec le client</div>
        <div class="chat-messages" id="adm-chat-box">
          ${r.messages.map(m => `
            <div class="chat-bubble ${esc(m.sender_role)}">
              <div>${esc(m.body)}</div>
              <div class="chat-meta">${esc(m.sender_name)} • ${esc(fmtDate(m.created_at))}</div>
            </div>
          `).join('')}
        </div>
        <form id="adm-chat-form" class="chat-compose">
          <input id="adm-chat-input" class="form-control" type="text" placeholder="Répondre au client (marque automatiquement le ticket utilisé)…" required />
          <button type="submit" class="btn btn-primary btn-sm">Envoyer</button>
        </form>
      </div>

      <!-- Ordonnances -->
      <div style="border:1px solid var(--border);border-radius:12px;padding:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="font-size:0.9rem;">📄 Ordonnances numériques</strong>
          <button type="button" id="toggle-presc-form-btn" class="btn btn-gold btn-sm">+ Nouvelle ordonnance</button>
        </div>
        ${prescHtml}
        <form id="presc-form" hidden style="margin-top:12px;padding-top:12px;border-top:1px dashed var(--border-strong);">
          <div class="form-group">
            <label for="p-animal">Animal / Lot concerné</label>
            <input id="p-animal" class="form-control" type="text" value="${esc(`${r.species} (${r.animal_count} sujet(s))`)}" required />
          </div>
          <div class="form-group">
            <label for="p-diag">Orientation diagnostique / Indication *</label>
            <input id="p-diag" class="form-control" type="text" placeholder="Ex : Suspicion de coccidiose aviaire / Prophylaxie pré-hivernage" required />
          </div>
          <div id="presc-items-wrap">
            <div class="presc-item-row" style="display:grid;grid-template-columns:1.2fr 1fr 0.7fr;gap:8px;margin-bottom:8px;">
              <input class="form-control p-drug" placeholder="Médicament / Produit *" required />
              <input class="form-control p-dose" placeholder="Posologie" />
              <input class="form-control p-dur" placeholder="Durée" />
            </div>
          </div>
          <button type="button" id="add-presc-row-btn" class="btn btn-outline btn-sm" style="margin-bottom:10px;">+ Ajouter une ligne</button>
          <div class="form-group">
            <label for="p-rec">Recommandations &amp; mesures sanitaires</label>
            <textarea id="p-rec" class="form-control" style="min-height:68px;" placeholder="Isolement, hygiène, délai d’attente, contrôle en clinique si aggravation…"></textarea>
          </div>
          <button type="submit" class="btn btn-gold btn-sm">Générer l’ordonnance PDF</button>
        </form>
      </div>
    `;

    $('#dossier-modal').hidden = false;
    document.body.style.overflow = 'hidden';

    const chatBox = $('#adm-chat-box');
    if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;

    $('#dossier-status-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api(`/api/admin/requests/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            status: $('#d-status').value,
            vet_notes: $('#d-notes').value,
            ticket_used: $('#d-used').checked
          })
        });
        toast('Dossier mis à jour.');
        await openDossier(id);
        refreshActiveTabQuiet();
      } catch (err) { toast(err.message, 'error'); }
    });

    $('#adm-chat-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = $('#adm-chat-input');
      const body = input.value.trim();
      if (!body) return;
      try {
        await api(`/api/admin/requests/${id}/messages`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ body })
        });
        input.value = '';
        await openDossier(id);
        refreshActiveTabQuiet();
      } catch (err) { toast(err.message, 'error'); }
    });

    $('#toggle-presc-form-btn').addEventListener('click', () => {
      const f = $('#presc-form');
      f.hidden = !f.hidden;
    });

    $('#add-presc-row-btn').addEventListener('click', () => {
      const row = document.createElement('div');
      row.className = 'presc-item-row';
      row.style.cssText = 'display:grid;grid-template-columns:1.2fr 1fr 0.7fr;gap:8px;margin-bottom:8px;';
      row.innerHTML = `
        <input class="form-control p-drug" placeholder="Médicament / Produit" />
        <input class="form-control p-dose" placeholder="Posologie" />
        <input class="form-control p-dur" placeholder="Durée" />
      `;
      $('#presc-items-wrap').appendChild(row);
    });

    $('#presc-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const items = $$('.presc-item-row').map(row => ({
        drug: $('.p-drug', row).value.trim(),
        dosage: $('.p-dose', row).value.trim(),
        duration: $('.p-dur', row).value.trim()
      })).filter(it => it.drug);
      try {
        const res = await api(`/api/admin/requests/${id}/prescriptions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            animal_info: $('#p-animal').value.trim(),
            diagnosis: $('#p-diag').value.trim(),
            items,
            recommendations: $('#p-rec').value.trim()
          })
        });
        toast(`Ordonnance ${res.prescription_code} créée et mise à disposition du client.`);
        await openDossier(id);
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  function refreshActiveTabQuiet() {
    if (state.activeTab === 'overview') renderOverview().catch(() => {});
    else if (state.activeTab === 'requests') renderRequests().catch(() => {});
    else if (state.activeTab === 'urgences') renderUrgences().catch(() => {});
  }

  async function renderPayments() {
    const data = await api('/api/admin/payments');
    const panel = $('[data-panel="payments"]');
    panel.innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>Transactions Mobile Money &amp; Tickets (${data.payments.length})</h2></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Réf. Transaction</th><th>Ticket</th><th>Client</th><th>Prestataire</th><th>Montant</th><th>Statut</th><th>Webhook</th><th></th></tr></thead>
            <tbody>
              ${data.payments.map(p => `
                <tr>
                  <td><strong>${esc(p.provider_ref)}</strong><div style="font-size:0.73rem;color:var(--text-muted);">${esc(fmtDate(p.created_at))}</div></td>
                  <td><strong>${esc(p.ticket_code)}</strong></td>
                  <td>${esc(p.client_name)}<div style="font-size:0.74rem;color:var(--text-muted);">${esc(p.payer_phone)}</div></td>
                  <td><span class="badge ${p.provider === 'wave' ? 'badge-wave' : 'badge-om'}">${p.provider === 'wave' ? 'Wave' : 'Orange Money'}</span></td>
                  <td><strong>${esc(fcfa(p.amount_fcfa))}</strong></td>
                  <td><span class="badge ${p.status === 'confirmed' ? 'badge-emerald' : p.status === 'pending' ? 'badge-gold' : 'badge-danger'}">${esc(p.status === 'confirmed' ? 'Confirmé' : p.status === 'pending' ? 'En attente' : p.status === 'cancelled' ? 'Annulé' : 'Échoué')}</span></td>
                  <td>${p.webhook_verified ? '✅ HMAC' : '—'}</td>
                  <td><a href="/api/tickets/${encodeURIComponent(p.ticket_code)}/pdf" class="btn btn-outline btn-sm">PDF</a></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h3>Journal technique des webhooks de paiement</h3></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th>Prestataire</th><th>Réf.</th><th>Signature</th><th>HTTP</th></tr></thead>
            <tbody>
              ${data.webhooks.map(w => `
                <tr>
                  <td>${esc(fmtDate(w.received_at))}</td>
                  <td>${esc(w.provider)}</td>
                  <td>${esc(w.provider_ref || '—')}</td>
                  <td>${w.signature_valid ? '<span class="badge badge-emerald">Valide</span>' : '<span class="badge badge-danger">Invalide</span>'}</td>
                  <td>${esc(w.http_status)}</td>
                </tr>
              `).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);">Aucun webhook reçu pour le moment.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function renderPrescriptions() {
    const data = await api('/api/admin/prescriptions');
    const panel = $('[data-panel="prescriptions"]');
    panel.innerHTML = `
      <div class="panel">
        <div class="panel-head"><h2>Ordonnances numériques émises (${data.prescriptions.length})</h2></div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Code</th><th>Ticket</th><th>Client</th><th>Animal / Lot</th><th>Diagnostic</th><th>Date</th><th></th></tr></thead>
            <tbody>
              ${data.prescriptions.map(p => `
                <tr>
                  <td><strong>${esc(p.prescription_code)}</strong></td>
                  <td>${esc(p.ticket_code)}</td>
                  <td>${esc(p.client_name)}</td>
                  <td>${esc(p.animal_info)}</td>
                  <td>${esc(p.diagnosis)}</td>
                  <td>${esc(fmtDate(p.issued_at))}</td>
                  <td><a href="/api/prescriptions/${encodeURIComponent(p.prescription_code)}/pdf" class="btn btn-gold btn-sm">Télécharger PDF</a></td>
                </tr>
              `).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);">Aucune ordonnance émise.</td></tr>'}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function renderServices() {
    const data = await api('/api/admin/services');
    state.services = data.services;
    const panel = $('[data-panel="services"]');
    panel.innerHTML = `
      <div class="panel">
        <div class="panel-head">
          <h2>Prestations &amp; Tarifs</h2>
          <button type="button" id="new-svc-btn" class="btn btn-primary btn-sm">+ Ajouter une prestation</button>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Prestation</th><th>Catégorie</th><th>Tarif</th><th>Bouton</th><th>Statut</th><th>Actions</th></tr></thead>
            <tbody>
              ${data.services.map(s => {
                const cb = CAT_BADGE[s.category] || ['badge-slate', s.category];
                return `
                  <tr>
                    <td><strong>${esc(s.title)}</strong><div style="font-size:0.76rem;color:var(--text-muted);">${esc(s.subtitle)}</div></td>
                    <td><span class="badge ${cb[0]}">${cb[1]}</span></td>
                    <td><strong>${esc(fcfa(s.price_fcfa))}</strong></td>
                    <td><small>${esc(s.cta_label)}</small></td>
                    <td>${s.is_active ? '<span class="badge badge-emerald">Active</span>' : '<span class="badge badge-slate">Masquée</span>'}</td>
                    <td style="white-space:nowrap;">
                      <button type="button" class="btn btn-outline btn-sm" data-edit-svc="${s.id}">Modifier</button>
                      <button type="button" class="btn btn-ghost btn-sm" style="color:#b91c1c;" data-del-svc="${s.id}">Supprimer</button>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;

    $('#new-svc-btn').addEventListener('click', () => openServiceModal(null));
    $$('[data-edit-svc]', panel).forEach(b => b.addEventListener('click', () => {
      const svc = state.services.find(x => x.id === Number(b.dataset.editSvc));
      if (svc) openServiceModal(svc);
    }));
    $$('[data-del-svc]', panel).forEach(b => b.addEventListener('click', async () => {
      if (!confirm('Supprimer cette prestation ?')) return;
      try {
        await api(`/api/admin/services/${b.dataset.delSvc}`, { method: 'DELETE' });
        toast('Prestation supprimée.');
        renderServices();
      } catch (err) { toast(err.message, 'error'); }
    }));
  }

  function openServiceModal(svc) {
    $('#service-modal-title').textContent = svc ? 'Modifier la prestation' : 'Nouvelle prestation';
    $('#svc-id').value = svc ? svc.id : '';
    $('#svc-category').value = svc ? svc.category : 'consultation';
    $('#svc-price').value = svc ? svc.price_fcfa : 5000;
    $('#svc-title').value = svc ? svc.title : '';
    $('#svc-subtitle').value = svc ? svc.subtitle : '';
    $('#svc-cta').value = svc ? svc.cta_label : 'CONSULTER UN VÉTÉRINAIRE';
    $('#svc-badge').value = svc ? svc.badge : '';
    $('#svc-sla').value = svc ? svc.response_sla : '';
    $('#svc-active').value = svc && !svc.is_active ? '0' : '1';
    $('#svc-features').value = svc ? (svc.features || []).join('\n') : '';
    $('#service-modal').hidden = false;
  }

  async function renderSettings() {
    const data = await api('/api/admin/settings');
    const s = data.settings;
    const panel = $('[data-panel="settings"]');
    panel.innerHTML = `
      <form id="settings-form" class="panel">
        <div class="panel-head">
          <h2>Identité du cabinet &amp; Coordonnées</h2>
          <button type="submit" class="btn btn-primary btn-sm">Enregistrer tout</button>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label for="st-clinic">Nom du cabinet</label>
            <input id="st-clinic" class="form-control" value="${esc(s.clinic_name)}" required />
          </div>
          <div class="form-group">
            <label for="st-tagline">Slogan</label>
            <input id="st-tagline" class="form-control" value="${esc(s.clinic_tagline)}" />
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label for="st-doctor">Nom du médecin vétérinaire</label>
            <input id="st-doctor" class="form-control" value="${esc(s.doctor_name)}" required />
          </div>
          <div class="form-group">
            <label for="st-title">Titre &amp; diplôme</label>
            <input id="st-title" class="form-control" value="${esc(s.doctor_title)}" />
          </div>
        </div>

        <div class="form-group">
          <label for="st-credentials">Numéro d’inscription / Agrément</label>
          <input id="st-credentials" class="form-control" value="${esc(s.doctor_credentials)}" />
        </div>

        <div class="form-group">
          <label for="st-bio">Présentation du médecin vétérinaire</label>
          <textarea id="st-bio" class="form-control">${esc(s.doctor_bio)}</textarea>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label for="st-location">Localisation du cabinet</label>
            <input id="st-location" class="form-control" value="${esc(s.location)}" />
          </div>
          <div class="form-group">
            <label for="st-email">E-mail administratif public</label>
            <input id="st-email" class="form-control" type="email" value="${esc(s.public_email)}" />
          </div>
        </div>

        <div class="form-group">
          <label for="st-hours">Horaires &amp; disponibilités</label>
          <input id="st-hours" class="form-control" value="${esc(s.opening_hours)}" />
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label for="st-tiktok-url">Lien TikTok professionnel</label>
            <input id="st-tiktok-url" class="form-control" type="url" value="${esc(s.tiktok_url)}" />
          </div>
          <div class="form-group">
            <label for="st-tiktok-handle">Identifiant TikTok</label>
            <input id="st-tiktok-handle" class="form-control" value="${esc(s.tiktok_handle)}" />
          </div>
        </div>

        <div style="background:var(--emerald-50);border:1.5px solid #9bd1b3;border-radius:12px;padding:14px 16px;margin:14px 0;">
          <strong style="display:block;color:var(--emerald-950);margin-bottom:4px;">🔒 Coordonnées protégées (débloquées UNIQUEMENT après paiement)</strong>
          <p style="margin:0 0 10px;font-size:0.8rem;color:var(--text-muted);">Ces numéros ne sont jamais affichés publiquement sur le site ni dans les API publiques.</p>
          <div class="form-row-2">
            <div class="form-group" style="margin-bottom:0;">
              <label for="st-phone">Téléphone direct du vétérinaire</label>
              <input id="st-phone" class="form-control" value="${esc(s.protected_phone)}" required />
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label for="st-wa">Numéro WhatsApp (format international, sans +)</label>
              <input id="st-wa" class="form-control" value="${esc(s.protected_whatsapp)}" placeholder="221774128890" required />
            </div>
          </div>
        </div>

        <div class="form-row-2">
          <div class="form-group">
            <label for="st-activities">Activités &amp; compétences (1 par ligne)</label>
            <textarea id="st-activities" class="form-control">${esc((s.activities || []).join('\n'))}</textarea>
          </div>
          <div class="form-group">
            <label for="st-species">Espèces affichées (séparées par virgule)</label>
            <input id="st-species" class="form-control" value="${esc((s.specialties || []).join(', '))}" />
          </div>
        </div>

        <button type="submit" class="btn btn-primary">Enregistrer les paramètres</button>
      </form>

      <div class="panel">
        <div class="panel-head"><h3>Images officielles du cabinet</h3></div>
        <div class="services-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <div>
            <strong style="display:block;font-size:0.85rem;margin-bottom:6px;">Logo du cabinet</strong>
            <img id="prev-logo" src="${esc(s.logo_url)}" style="width:110px;height:110px;object-fit:cover;border-radius:14px;border:1px solid var(--border);margin-bottom:8px;" />
            <input type="file" accept="image/*" data-upload-slot="logo_url" class="form-control" style="font-size:0.78rem;" />
          </div>
          <div>
            <strong style="display:block;font-size:0.85rem;margin-bottom:6px;">Photo du médecin vétérinaire</strong>
            <img id="prev-doctor" src="${esc(s.doctor_photo_url)}" style="width:110px;height:140px;object-fit:cover;border-radius:14px;border:1px solid var(--border);margin-bottom:8px;" />
            <input type="file" accept="image/*" data-upload-slot="doctor_photo_url" class="form-control" style="font-size:0.78rem;" />
          </div>
          <div>
            <strong style="display:block;font-size:0.85rem;margin-bottom:6px;">Photo du cabinet</strong>
            <img id="prev-clinic" src="${esc(s.clinic_photo_url)}" style="width:180px;height:115px;object-fit:cover;border-radius:14px;border:1px solid var(--border);margin-bottom:8px;" />
            <input type="file" accept="image/*" data-upload-slot="clinic_photo_url" class="form-control" style="font-size:0.78rem;" />
          </div>
        </div>
      </div>
    `;

    $('#settings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const newClinic = $('#st-clinic').value.trim();
        const newDoctor = $('#st-doctor').value.trim();
        await api('/api/admin/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clinic_name: newClinic,
            clinic_tagline: $('#st-tagline').value.trim(),
            doctor_name: newDoctor,
            doctor_title: $('#st-title').value.trim(),
            doctor_credentials: $('#st-credentials').value.trim(),
            doctor_bio: $('#st-bio').value.trim(),
            location: $('#st-location').value.trim(),
            public_email: $('#st-email').value.trim(),
            opening_hours: $('#st-hours').value.trim(),
            tiktok_url: $('#st-tiktok-url').value.trim(),
            tiktok_handle: $('#st-tiktok-handle').value.trim(),
            protected_phone: $('#st-phone').value.trim(),
            protected_whatsapp: $('#st-wa').value.trim(),
            activities: $('#st-activities').value.split('\n').map(x => x.trim()).filter(Boolean),
            specialties: $('#st-species').value.split(',').map(x => x.trim()).filter(Boolean)
          })
        });
        if (newClinic) $('#adm-brand-name').textContent = newClinic;
        if (newDoctor) $('#adm-user-name').textContent = newDoctor;
        try { localStorage.setItem('tvt_settings_updated', String(Date.now())); } catch {}
        toast('Profil mis à jour et appliqué en direct sur le site.');
      } catch (err) { toast(err.message, 'error'); }
    });

    $$('[data-upload-slot]', panel).forEach(input => {
      input.addEventListener('change', async () => {
        const file = input.files[0];
        if (!file) return;
        const fd = new FormData();
        fd.append('slot', input.dataset.uploadSlot);
        fd.append('image', file, file.name);
        try {
          const res = await api('/api/admin/settings/upload', { method: 'POST', body: fd });
          const bustUrl = `${res.url}${res.url.includes('?') ? '&' : '?'}t=${Date.now()}`;
          toast('Image mise à jour et appliquée sur le site.');
          if (res.slot === 'logo_url') {
            $('#prev-logo').src = bustUrl;
            $('#adm-brand-logo').src = bustUrl;
          } else if (res.slot === 'doctor_photo_url') $('#prev-doctor').src = bustUrl;
          else if (res.slot === 'clinic_photo_url') $('#prev-clinic').src = bustUrl;
          try { localStorage.setItem('tvt_settings_updated', String(Date.now())); } catch {}
        } catch (err) { toast(err.message, 'error'); }
      });
    });
  }

  function bindGlobalEvents() {
    $('#admin-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const alert = $('#login-alert');
      alert.hidden = true;
      try {
        await api('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: $('#login-email').value.trim(),
            password: $('#login-password').value
          })
        });
        await checkAuth();
      } catch (err) {
        alert.textContent = err.message;
        alert.hidden = false;
      }
    });

    $('#adm-logout-btn').addEventListener('click', async () => {
      await fetch('/api/admin/logout', { method: 'POST' });
      showLogin();
    });

    $('#adm-refresh-btn').addEventListener('click', () => switchTab(state.activeTab));

    $$('.admin-nav button').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    $('#filter-apply-btn').addEventListener('click', renderRequests);
    $('#filter-q').addEventListener('keydown', (e) => { if (e.key === 'Enter') renderRequests(); });

    const closeDossier = () => {
      $('#dossier-modal').hidden = true;
      document.body.style.overflow = '';
    };
    $('#dossier-close-btn').addEventListener('click', closeDossier);
    $('#dossier-modal').addEventListener('click', (e) => { if (e.target === $('#dossier-modal')) closeDossier(); });

    const closeSvc = () => { $('#service-modal').hidden = true; };
    $('#service-close-btn').addEventListener('click', closeSvc);
    $('#svc-cancel-btn').addEventListener('click', closeSvc);
    $('#service-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#svc-id').value;
      const payload = {
        category: $('#svc-category').value,
        price_fcfa: Number($('#svc-price').value),
        title: $('#svc-title').value.trim(),
        subtitle: $('#svc-subtitle').value.trim(),
        cta_label: $('#svc-cta').value.trim(),
        badge: $('#svc-badge').value.trim(),
        response_sla: $('#svc-sla').value.trim(),
        is_active: $('#svc-active').value === '1',
        features: $('#svc-features').value.split('\n').map(x => x.trim()).filter(Boolean)
      };
      try {
        if (id) {
          await api(`/api/admin/services/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          toast('Prestation mise à jour.');
        } else {
          await api('/api/admin/services', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          toast('Nouvelle prestation ajoutée.');
        }
        closeSvc();
        renderServices();
      } catch (err) { toast(err.message, 'error'); }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindGlobalEvents();
    checkAuth();
  });
})();
