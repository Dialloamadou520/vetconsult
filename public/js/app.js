(() => {
  'use strict';

  const DEFAULT_SETTINGS = {
    clinic_name: 'SEN Urgences Véto',
    clinic_tagline: 'Médecine vétérinaire rurale & urbaine • Télémédecine 24h/24',
    doctor_name: 'Dr. Fallou Thiam',
    doctor_title: 'Médecin Vétérinaire — Docteur en Médecine Vétérinaire (EISMV Dakar)',
    doctor_bio: 'Fort de plus de 10 ans d’expérience en élevage sahélien et médecine des animaux de compagnie, j’accompagne les éleveurs, fermes agricoles et familles au Sénégal pour des diagnostics rapides, des conseils zootechniques fiables et des interventions d’urgence à distance.',
    doctor_credentials: 'Inscrit à l’Ordre National des Vétérinaires du Sénégal',
    activities: [
      'Consultations vétérinaires à distance et orientation diagnostique',
      'Médecine préventive, vaccination et plans de prophylaxie',
      'Conseils en alimentation animale, reproduction et gestion de troupeau',
      'Prise en charge prioritaire des urgences d’élevage et de compagnie'
    ],
    specialties: ['Bovins', 'Ovins', 'Caprins', 'Volailles', 'Chiens', 'Chats'],
    location: 'Saint-Louis, Sénégal',
    address_detail: 'Cabinet vétérinaire basé à Saint-Louis — Intervention à distance partout au Sénégal',
    opening_hours: 'Demandes en ligne 24h/24 • Prise en charge directe 7j/7 (07h30 – 22h00, urgences prioritaires)',
    tiktok_url: 'https://www.tiktok.com/@terangavet.sn',
    tiktok_handle: '@terangavet.sn',
    public_email: 'contact@terangavet.sn',
    logo_url: '/assets/vet-logo.jpg?v=suv2',
    doctor_photo_url: '/assets/vet-doctor.jpg',
    clinic_photo_url: '/assets/cabinet-hero.jpg',
    payment_mode: 'live',
    demo_notice: ''
  };

  const DEFAULT_SERVICES = [
    {
      id: 1,
      slug: 'consultation-en-ligne',
      category: 'consultation',
      title: 'Consultation vétérinaire en ligne',
      subtitle: 'Évaluation personnalisée des symptômes & orientation diagnostique',
      description: 'Échangez directement avec le médecin vétérinaire après validation du paiement. Transmettez vos photos et vidéos pour obtenir une évaluation fiable et des recommandations adaptées.',
      features: [
        'Consultation personnalisée avec le médecin vétérinaire',
        'Échange détaillé sur les symptômes et la santé de l’animal',
        'Envoi de photos et de vidéos haute lisibilité',
        'Orientation diagnostique, recommandations & ordonnance PDF si besoin'
      ],
      price_fcfa: 5000,
      cta_label: 'CONSULTER UN VÉTÉRINAIRE',
      badge: 'Le plus demandé',
      response_sla: 'Réponse prioritaire sous 30 à 60 min'
    },
    {
      id: 2,
      slug: 'conseils-veterinaires-zootechniques',
      category: 'conseil',
      title: 'Conseils vétérinaires et zootechniques',
      subtitle: 'Accompagnement technique pour améliorer la santé & la rentabilité',
      description: 'Obtenez l’avis d’un vétérinaire pour optimiser votre élevage : alimentation, reproduction, vaccination, prévention des maladies et conduite quotidienne de vos animaux.',
      features: [
        'Alimentation animale & rationnement équilibré',
        'Suivi de la reproduction et productivité',
        'Prophylaxie, déparasitage et calendrier de vaccination',
        'Gestion sanitaire des élevages & prévention des maladies'
      ],
      price_fcfa: 3000,
      cta_label: 'DEMANDER UN CONSEIL',
      badge: 'Idéal éleveurs',
      response_sla: 'Réponse détaillée sous 1 à 2 h'
    },
    {
      id: 3,
      slug: 'urgence-veterinaire',
      category: 'urgence',
      title: 'Urgence vétérinaire en ligne',
      subtitle: 'Signalement immédiat & prise en charge prioritaire en direct',
      description: 'Situation critique (mise bas difficile, intoxication, blessure grave, mortalité subite dans le troupeau) ? Décrivez l’urgence, joignez des photos/vidéos et accédez immédiatement au vétérinaire après paiement.',
      features: [
        'Signalement prioritaire en tête de file chez le vétérinaire',
        'Transmission immédiate de photos et vidéos de la situation',
        'Déblocage instantané du contact direct après paiement confirmé',
        'Instructions de premiers secours en attendant l’intervention'
      ],
      price_fcfa: 5000,
      cta_label: 'URGENCE VÉTÉRINAIRE',
      badge: 'Priorité 24h/24',
      response_sla: 'Traitement immédiat en priorité absolue'
    }
  ];

  const state = {
    settings: { ...DEFAULT_SETTINGS },
    services: DEFAULT_SERVICES.slice(),
    selectedService: null,
    selectedFiles: [],
    currentTicketCode: null,
    currentAccessToken: null,
    currentPayment: null,
    selectedProvider: 'wave',
    pollTimer: null
  };

  const ICONS = {
    steth: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1"/><path d="M8 15v1a6 6 0 0 0 6 6v0a6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/></svg>',
    clipboard: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="m9 14 2 2 4-4"/></svg>',
    shieldAlert: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>',
    check: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5L20 7"/></svg>',
    clock: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    lock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
    unlock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/></svg>',
    download: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
    message: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/></svg>',
    phone: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92Z"/></svg>',
    file: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/></svg>',
    paw: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="4" r="2"/><circle cx="18" cy="8" r="2"/><circle cx="20" cy="16" r="2"/><path d="M9 10a5 5 0 0 1 5 5v3.5a3.5 3.5 0 0 1-6.84 1.045Q6.52 17.48 4.46 16.84A3.5 3.5 0 0 1 5.5 10Z"/></svg>',
    printer: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>'
  };

  const SPECIES_META = {
    Bovins: { sub: 'Élevage lait & viande', code: 'BV', photo: '/assets/species/bovins.jpg' },
    Ovins: { sub: 'Moutons & agneaux', code: 'OV', photo: '/assets/species/ovins.jpg' },
    Caprins: { sub: 'Chèvres & boucs', code: 'CP', photo: '/assets/species/caprins.jpg' },
    Volailles: { sub: 'Chair & ponte', code: 'VL', photo: '/assets/species/volailles.jpg' },
    Chiens: { sub: 'Animaux compagnie', code: 'CH', photo: '/assets/species/chiens.jpg' },
    Chats: { sub: 'Félins domestiques', code: 'CT', photo: '/assets/species/chats.jpg' }
  };

  const SPECIES_SVG = {
    Bovins: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5c-1.5 1-2 3-1 5"/><path d="M18 5c1.5 1 2 3 1 5"/><rect x="6" y="8" width="12" height="10" rx="4"/><path d="M8 18v2"/><path d="M16 18v2"/><circle cx="10" cy="13" r=".8" fill="currentColor"/><circle cx="14" cy="13" r=".8" fill="currentColor"/></svg>',
    Ovins: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10a4 4 0 0 1 5-3.5A4 4 0 0 1 17 10a3.5 3.5 0 0 1 1 6.8V18H6v-1.2A3.5 3.5 0 0 1 7 10Z"/><path d="M9 18v2"/><path d="M15 18v2"/></svg>',
    Caprins: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 7c-.5-2 0-3.5 1-4"/><path d="M16 7c.5-2 0-3.5-1-4"/><path d="M7 9h10l-1.5 8.5a3.5 3.5 0 0 1-7 0Z"/><path d="M12 17.5V21"/></svg>',
    Volailles: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 7c2 0 4 1 4 4 0 4-3 7-8 7H6l2-3c0-3 2-8 6-8"/><path d="M14 7V4.5a1.5 1.5 0 0 1 3 0"/><path d="M10 18v3"/><path d="M14 18v3"/></svg>',
    Chiens: ICONS.paw,
    Chats: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10V4l4 3h6l4-3v6a7 7 0 0 1-14 0Z"/><circle cx="9.5" cy="12" r=".8" fill="currentColor"/><circle cx="14.5" cy="12" r=".8" fill="currentColor"/><path d="M11 15h2"/></svg>'
  };

  const TOPICS_BY_CATEGORY = {
    consultation: [
      'Symptômes & maladie',
      'Baisse d’appétit / abattement',
      'Diarrhée / troubles digestifs',
      'Toux / troubles respiratoires',
      'Boiterie / blessure / peau',
      'Suivi post-traitement',
      'Autre motif de consultation'
    ],
    conseil: [
      'Alimentation animale & rationnement',
      'Reproduction & fécondité',
      'Prophylaxie et vaccination',
      'Gestion technique d’élevage',
      'Prévention des maladies',
      'Démarrage de ferme / accompagnement'
    ],
    urgence: [
      'Mise bas difficile (dystocie)',
      'Intoxication / empoisonnement',
      'Blessure grave / hémorragie',
      'Mortalité subite dans le troupeau',
      'Détresse respiratoire / gonflement aigu',
      'Autre urgence critique'
    ]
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
    const n = Math.round(Number(val) || 0);
    return `${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} FCFA`;
  }

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('fr-FR', {
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function setAlert(el, msg, type = 'error') {
    if (!el) return;
    if (!msg) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.className = `alert alert-${type}`;
    el.textContent = msg;
    el.hidden = false;
    try { el.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch {}
  }

  function setFlowStep(stepNum) {
    $$('.flow-step').forEach(el => {
      const n = Number(el.dataset.step);
      el.classList.toggle('active', n === stepNum);
      el.classList.toggle('done', n < stepNum);
    });
  }

  function saveTicketToLocal(code, token) {
    try {
      const list = JSON.parse(localStorage.getItem('tvt_recent_tickets') || '[]');
      const filtered = list.filter(x => x.code !== code);
      filtered.unshift({ code, token, savedAt: Date.now() });
      localStorage.setItem('tvt_recent_tickets', JSON.stringify(filtered.slice(0, 8)));
    } catch {}
  }

  async function loadBootstrap() {
    const resp = await fetch(`/api/public/bootstrap?_t=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (data.settings) state.settings = data.settings;
    if (Array.isArray(data.services) && data.services.length > 0) {
      state.services = data.services;
    }
    renderBranding();
    renderServices();
  }

  // Synchronisation en direct si l'admin modifie le profil dans un autre onglet
  window.addEventListener('storage', (e) => {
    if (e.key === 'tvt_settings_updated') {
      loadBootstrap().catch(() => {});
    }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      loadBootstrap().catch(() => {});
    }
  });

  function renderBranding() {
    const s = state.settings;
    if (!s) return;

    document.title = `${s.clinic_name} — Consultation Vétérinaire en Ligne`;
    const favicon = document.querySelector('link[rel="icon"]');
    if (favicon && s.logo_url) favicon.href = s.logo_url;
    $('#header-logo').src = s.logo_url;
    if ($('#drawer-logo')) $('#drawer-logo').src = s.logo_url;
    $('#footer-logo').src = s.logo_url;
    $('#header-clinic-name').textContent = s.clinic_name;
    if ($('#drawer-clinic-name')) $('#drawer-clinic-name').textContent = s.clinic_name;
    $('#header-clinic-sub').textContent = s.clinic_tagline || 'Consultation vétérinaire en ligne';
    if ($('#drawer-tiktok-link')) $('#drawer-tiktok-link').href = s.tiktok_url || 'https://www.tiktok.com';
    const heroKicker = document.querySelector('.hero-cabinet-kicker');
    if (heroKicker) {
      const city = (s.location || 'Saint-Louis').split(',')[0].trim();
      heroKicker.textContent = `${s.clinic_name} • ${city}`;
    }
    const heroEl = document.querySelector('.hero');
    if (heroEl && s.clinic_photo_url) {
      heroEl.style.backgroundImage = `url('${s.clinic_photo_url}')`;
    }
    $('#hero-doctor-photo').src = s.doctor_photo_url;
    $('#hero-doctor-name').textContent = s.doctor_name;
    $('#hero-doctor-title').textContent = s.doctor_title;
    $('#clinic-photo').src = s.clinic_photo_url;
    $('#clinic-photo-loc').textContent = s.location || 'Saint-Louis, Sénégal';
    $('#clinic-section-title').textContent = s.clinic_name;
    $('#doc-credentials').textContent = s.doctor_credentials || 'Cabinet vétérinaire agréé';
    $('#doc-name-full').textContent = s.doctor_name;
    $('#doc-title-full').textContent = s.doctor_title;
    $('#doc-bio').textContent = s.doctor_bio;
    $('#clinic-location').textContent = s.location;
    $('#clinic-address-detail').textContent = s.address_detail || '';
    $('#clinic-hours').textContent = s.opening_hours;
    $('#clinic-email').textContent = s.public_email || '—';

    $('#tiktok-handle').textContent = s.tiktok_handle || '@terangavet';
    $('#tiktok-link').href = s.tiktok_url || 'https://www.tiktok.com';
    $('#footer-tiktok').href = s.tiktok_url || 'https://www.tiktok.com';
    $('#footer-clinic-name').textContent = s.clinic_name;
    $('#footer-tagline').textContent = s.clinic_tagline || '';
    $('#footer-location').textContent = s.location;
    $('#footer-email').textContent = s.public_email || '';
    $('#footer-copy-name').textContent = s.clinic_name;
    $('#footer-year').textContent = new Date().getFullYear();

    $('#doc-activities').innerHTML = (s.activities || []).map(a =>
      `<li><span class="info-bullet">${ICONS.check}</span><span>${esc(a)}</span></li>`
    ).join('');

    const speciesList = (Array.isArray(s.specialties) && s.specialties.length)
      ? s.specialties.slice(0, 6)
      : ['Bovins', 'Ovins', 'Caprins', 'Volailles', 'Chiens', 'Chats'];
    $('#species-strip').innerHTML = speciesList.map(sp => {
      const meta = SPECIES_META[sp];
      const mediaHtml = meta?.photo
        ? `<div class="species-photo-wrap"><img class="species-photo" src="${esc(meta.photo)}" alt="${esc(sp)}" loading="lazy" /></div>`
        : `<div class="species-icon-wrap" aria-hidden="true">${SPECIES_SVG[sp] || ICONS.paw}</div>`;
      return `
      <button type="button" class="species-chip${meta?.photo ? ' has-photo' : ''}" data-pick-species="${esc(sp)}">
        ${mediaHtml}
        <div class="species-body">
          <div class="species-label">${esc(sp)}</div>
          <div class="species-sub">${esc(meta?.sub || 'Consultation')}</div>
        </div>
      </button>
    `;
    }).join('');

    $$('[data-pick-species]').forEach(btn => {
      btn.addEventListener('click', () => {
        const svc = state.services.find(x => x.category === 'consultation') || state.services[0];
        if (!svc) return;
        openRequestModal(svc);
        selectFormSpecies(btn.dataset.pickSpecies);
      });
    });

    renderFormSpeciesPicker(speciesList);

    if (s.payment_mode === 'demo' && $('#demo-banner')) {
      $('#demo-banner').hidden = false;
      if (s.demo_notice && $('#demo-banner-text')) $('#demo-banner-text').textContent = s.demo_notice;
    }

    const firstConsult = state.services.find(x => x.category === 'consultation');
    const firstConseil = state.services.find(x => x.category === 'conseil');
    const firstUrgence = state.services.find(x => x.category === 'urgence');
    if (firstConsult) $('#hero-price-consultation').textContent = fcfa(firstConsult.price_fcfa);
    if (firstConseil) $('#hero-price-conseil').textContent = fcfa(firstConseil.price_fcfa);
    if (firstUrgence) {
      $('#hero-price-urgence').textContent = fcfa(firstUrgence.price_fcfa);
      if ($('#spotlight-urgence-price')) $('#spotlight-urgence-price').textContent = fcfa(firstUrgence.price_fcfa);
    }
  }

  function renderServices() {
    const grid = $('#services-grid');
    if (!state.services.length) {
      grid.innerHTML = '<p style="text-align:center;color:var(--text-muted);grid-column:1/-1;">Aucune prestation disponible pour le moment.</p>';
      return;
    }

    const icons = { consultation: ICONS.steth, conseil: ICONS.clipboard, urgence: ICONS.shieldAlert };
    const badgeClasses = { consultation: 'badge-emerald', conseil: 'badge-gold', urgence: 'badge-danger' };
    const btnClasses = { consultation: 'btn-primary', conseil: 'btn-gold', urgence: 'btn-danger' };

    grid.innerHTML = state.services.map(svc => `
      <article class="service-card category-${esc(svc.category)}">
        <div class="service-card-top">
          <div class="service-icon-box" aria-hidden="true">${icons[svc.category] || ICONS.steth}</div>
          ${svc.badge ? `<span class="badge ${badgeClasses[svc.category] || 'badge-emerald'}">${esc(svc.badge)}</span>` : ''}
        </div>
        <h3 class="service-title">${esc(svc.title)}</h3>
        <p class="service-subtitle">${esc(svc.subtitle || svc.description)}</p>
        <div class="service-price">
          <strong>${esc(fcfa(svc.price_fcfa))}</strong>
          <span>Tarif fixe</span>
        </div>
        <ul class="service-features">
          ${(svc.features || []).map(f => `<li><span class="feat-check" aria-hidden="true">${ICONS.check}</span><span>${esc(f)}</span></li>`).join('')}
        </ul>
        ${svc.response_sla ? `<div class="service-sla">${ICONS.clock}<span>${esc(svc.response_sla)}</span></div>` : ''}
        <button type="button" class="btn ${btnClasses[svc.category] || 'btn-primary'} btn-lg btn-block" data-open-service-id="${svc.id}">
          ${esc(svc.cta_label || 'CHOISIR')}
        </button>
      </article>
    `).join('');

    $$('[data-open-service-id]', grid).forEach(btn => {
      btn.addEventListener('click', () => {
        const svc = state.services.find(x => x.id === Number(btn.dataset.openServiceId));
        if (svc) openRequestModal(svc);
      });
    });
  }

  function openModal() {
    $('#flow-modal').hidden = false;
    document.body.style.overflow = 'hidden';
  }

  function closeModal() {
    if (state.pollTimer) {
      clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
    $('#flow-modal').hidden = true;
    document.body.style.overflow = '';
  }

  function selectFormSpecies(value) {
    const sel = $('#req-species');
    if (sel) sel.value = value || '';
    $$('#req-species-picker .form-species-opt').forEach(btn => {
      const active = btn.dataset.formSpecies === value;
      btn.classList.toggle('is-selected', active);
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  }

  function renderFormSpeciesPicker(speciesList) {
    const picker = $('#req-species-picker');
    if (!picker) return;
    const list = (Array.isArray(speciesList) && speciesList.length)
      ? speciesList.slice(0, 6)
      : ['Bovins', 'Ovins', 'Caprins', 'Volailles', 'Chiens', 'Chats'];
    const current = $('#req-species')?.value || '';
    picker.innerHTML = list.map(sp => {
      const meta = SPECIES_META[sp];
      const active = sp === current;
      const thumb = meta?.photo
        ? `<img src="${esc(meta.photo)}" alt="${esc(sp)}" loading="lazy" />`
        : `<span class="form-species-fallback">${SPECIES_SVG[sp] || ICONS.paw}</span>`;
      return `
        <button type="button" class="form-species-opt${active ? ' is-selected' : ''}" role="radio" aria-checked="${active ? 'true' : 'false'}" data-form-species="${esc(sp)}">
          <span class="form-species-thumb">${thumb}<span class="form-species-check" aria-hidden="true">${ICONS.check}</span></span>
          <span class="form-species-name">${esc(sp)}</span>
        </button>
      `;
    }).join('');
    $$('.form-species-opt', picker).forEach(btn => {
      btn.addEventListener('click', () => {
        selectFormSpecies(btn.dataset.formSpecies);
      });
    });
  }

  function openRequestModal(service) {
    state.selectedService = service;
    state.selectedFiles = [];
    state.currentTicketCode = null;
    state.currentAccessToken = null;
    state.currentPayment = null;

    const isUrgence = service.category === 'urgence';
    $('#flow-modal-header').classList.toggle('urgence', isUrgence);
    $('#selected-service-summary').classList.toggle('urgence', isUrgence);
    $('#flow-modal-title').innerHTML = isUrgence ? `${ICONS.shieldAlert} URGENCE VÉTÉRINAIRE` : esc(service.title);
    $('#flow-modal-subtitle').textContent = `${fcfa(service.price_fcfa)} • Accès débloqué automatiquement après paiement`;

    $('#req-svc-title').textContent = service.title;
    $('#req-svc-sla').textContent = service.response_sla || service.subtitle || '';
    $('#req-svc-price').textContent = fcfa(service.price_fcfa);

    const submitBtn = $('#req-submit-btn');
    submitBtn.className = `btn btn-lg btn-block ${isUrgence ? 'btn-danger' : service.category === 'conseil' ? 'btn-gold' : 'btn-primary'}`;
    submitBtn.textContent = `Continuer vers le paiement (${fcfa(service.price_fcfa)}) →`;

    const topics = TOPICS_BY_CATEGORY[service.category] || TOPICS_BY_CATEGORY.consultation;
    $('#req-topic').innerHTML = topics.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');

    $('#urgency-level-group').hidden = !isUrgence;
    selectFormSpecies($('#req-species')?.value || '');
    renderFilePreviews();
    setAlert($('#flow-alert'), '');
    setFlowStep(1);

    $('#request-form').hidden = false;
    $('#payment-step').hidden = true;
    $('#ticket-step').hidden = true;
    openModal();
  }

  function renderFilePreviews() {
    const list = $('#upload-preview-list');
    list.innerHTML = state.selectedFiles.map((file, idx) => {
      const url = URL.createObjectURL(file);
      const isVideo = file.type.startsWith('video/');
      return `
        <div class="upload-preview-item" title="${esc(file.name)}">
          ${isVideo ? `<video src="${url}" muted></video>` : `<img src="${url}" alt="${esc(file.name)}" />`}
          <button type="button" class="upload-remove-btn" data-remove-file="${idx}" aria-label="Retirer">×</button>
        </div>
      `;
    }).join('');
    $$('[data-remove-file]', list).forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        state.selectedFiles.splice(Number(btn.dataset.removeFile), 1);
        renderFilePreviews();
      });
    });
  }

  function addSelectedFiles(fileList) {
    setAlert($('#flow-alert'), '');
    for (const file of Array.from(fileList)) {
      if (state.selectedFiles.length >= 5) {
        setAlert($('#flow-alert'), 'Maximum 5 fichiers (photos ou vidéos) par demande.', 'warn');
        break;
      }
      if (file.size > 25 * 1024 * 1024) {
        setAlert($('#flow-alert'), `« ${file.name} » dépasse la limite de 25 Mo.`, 'error');
        continue;
      }
      if (!file.type.startsWith('image/') && !file.type.startsWith('video/')) {
        setAlert($('#flow-alert'), `Format non supporté pour « ${file.name} ».`, 'error');
        continue;
      }
      state.selectedFiles.push(file);
    }
    renderFilePreviews();
  }

  async function submitRequestForm(e) {
    e.preventDefault();
    if (!state.selectedService) return;
    setAlert($('#flow-alert'), '');
    if (!($('#req-species')?.value || '').trim()) {
      setAlert($('#flow-alert'), 'Veuillez sélectionner votre espèce animale en cliquant sur une image.', 'error');
      $('#req-species-picker')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const btn = $('#req-submit-btn');
    const origText = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Enregistrement en cours…';

    try {
      const payload = {
        service_id: state.selectedService.id,
        client_name: $('#req-name').value.trim(),
        client_phone: $('#req-phone').value.trim(),
        client_location: $('#req-location').value.trim(),
        species: $('#req-species').value,
        animal_count: $('#req-count').value || '1',
        topic: $('#req-topic').value,
        urgency_level: state.selectedService.category === 'urgence' ? $('#req-urgency').value : 'normale',
        description: $('#req-description').value.trim()
      };

      let resp;
      if (state.selectedFiles.length > 0) {
        const fd = new FormData();
        Object.entries(payload).forEach(([k, v]) => fd.append(k, String(v)));
        state.selectedFiles.forEach(file => fd.append('media', file, file.name));
        resp = await fetch('/api/requests', { method: 'POST', body: fd });
      } else {
        resp = await fetch('/api/requests', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      }

      const rawText = await resp.text();
      let data = {};
      try { data = rawText ? JSON.parse(rawText) : {}; } catch {}
      if (!resp.ok) throw new Error(data.error || `Erreur serveur (${resp.status}) lors de la création de la demande.`);

      state.currentTicketCode = data.ticket_code;
      state.currentAccessToken = data.access_token;
      saveTicketToLocal(data.ticket_code, data.access_token);

      $('#pay-ticket-code').textContent = data.ticket_code;
      $('#pay-amount').textContent = fcfa(data.amount_fcfa);
      $('#pay-phone').value = $('#req-phone').value.trim();

      $('#request-form').hidden = true;
      $('#payment-step').hidden = false;
      $('#pay-choose-panel').hidden = false;
      $('#pay-checkout-panel').hidden = true;
      $('#ticket-step').hidden = true;
      setFlowStep(2);
    } catch (err) {
      setAlert($('#flow-alert'), err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  async function initiateMobilePayment() {
    setAlert($('#flow-alert'), '');
    const btn = $('#pay-initiate-btn');
    btn.disabled = true;
    btn.textContent = 'Connexion au prestataire…';
    try {
      const resp = await fetch('/api/payments/initiate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticket_code: state.currentTicketCode,
          access_token: state.currentAccessToken,
          provider: state.selectedProvider,
          payer_phone: $('#pay-phone').value.trim()
        })
      });
      const rawText = await resp.text();
      let data = {};
      try { data = rawText ? JSON.parse(rawText) : {}; } catch {}
      if (!resp.ok) throw new Error(data.error || `Erreur serveur (${resp.status}) : impossible d’initier le paiement.`);

      const p = data.payment;
      state.currentPayment = p;

      const box = $('#checkout-sim-box');
      box.className = `checkout-sim-box ${p.provider}`;
      $('#checkout-provider-label').textContent = p.provider === 'wave' ? 'Wave Sénégal' : 'Orange Money Sénégal';
      $('#checkout-amount').textContent = fcfa(p.amount_fcfa);
      $('#checkout-merchant').textContent = p.merchant_name || state.settings.clinic_name;
      $('#checkout-phone').textContent = p.payer_phone;
      $('#checkout-ref').textContent = p.provider_ref;

      const isDemo = p.mode === 'demo';
      $('#checkout-mode-badge').textContent = 'PAIEMENT SÉCURISÉ';
      $('#checkout-demo-controls').hidden = !isDemo;
      $('#checkout-live-controls').hidden = isDemo;

      if (!isDemo) {
        if (p.checkout_url) {
          $('#checkout-live-link').href = p.checkout_url;
          $('#checkout-live-link').hidden = false;
        } else {
          $('#checkout-live-link').hidden = true;
        }
        startLivePolling();
      }

      $('#pay-choose-panel').hidden = true;
      $('#pay-checkout-panel').hidden = false;
    } catch (err) {
      setAlert($('#flow-alert'), err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Payer maintenant';
    }
  }

  function startLivePolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    state.pollTimer = setInterval(async () => {
      try {
        const resp = await fetch(`/api/tickets/${encodeURIComponent(state.currentTicketCode)}?token=${encodeURIComponent(state.currentAccessToken)}`);
        if (!resp.ok) return;
        const data = await resp.json();
        if (data.ticket?.payment?.status === 'confirmed') {
          clearInterval(state.pollTimer);
          state.pollTimer = null;
          renderTicketView(data.ticket);
        }
      } catch {}
    }, 3000);
  }

  async function triggerDemoPayment(outcome) {
    if (!state.currentPayment) return;
    setAlert($('#flow-alert'), '');
    const btn = $('#sim-confirm-btn');
    btn.disabled = true;
    try {
      const resp = await fetch('/api/payments/demo-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticket_code: state.currentTicketCode,
          access_token: state.currentAccessToken,
          provider_ref: state.currentPayment.provider_ref,
          outcome
        })
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Erreur de confirmation.');

      if (outcome === 'confirmed') {
        renderTicketView(data.ticket);
      } else if (outcome === 'failed') {
        setAlert($('#flow-alert'), 'Le paiement a été refusé (simulation). Vous pouvez réessayer avec Wave ou Orange Money.', 'error');
        $('#pay-choose-panel').hidden = false;
        $('#pay-checkout-panel').hidden = true;
      } else {
        setAlert($('#flow-alert'), 'Paiement annulé. Aucune somme n’a été débitée.', 'warn');
        $('#pay-choose-panel').hidden = false;
        $('#pay-checkout-panel').hidden = true;
      }
    } catch (err) {
      setAlert($('#flow-alert'), err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  }

  function renderTicketView(ticket) {
    $('#request-form').hidden = true;
    $('#payment-step').hidden = true;
    $('#ticket-step').hidden = false;

    const isPaid = ticket.payment?.status === 'confirmed';
    const isUrgence = ticket.category === 'urgence';
    setFlowStep(ticket.ticket_used ? 4 : (isPaid ? 3 : 2));

    $('#flow-modal-header').classList.toggle('urgence', isUrgence);
    $('#flow-modal-title').textContent = isPaid ? `Ticket ${ticket.ticket_code}` : 'Dossier en attente de paiement';
    $('#flow-modal-subtitle').textContent = ticket.service_title;

    const providerLabel = ticket.payment
      ? (ticket.payment.provider === 'wave' ? 'Wave Sénégal' : 'Orange Money Sénégal')
      : 'Non payé';

    const shareText = [
      `TICKET VÉTÉRINAIRE — ${ticket.clinic.clinic_name}`,
      `Référence : ${ticket.ticket_code}`,
      `Prestation : ${ticket.service_title}`,
      `Client : ${ticket.client_name}`,
      `Espèce : ${ticket.species} (${ticket.animal_count} sujet(s))`,
      `Montant payé : ${fcfa(ticket.amount_fcfa)} (${providerLabel})`,
      `Date : ${fmtDate(ticket.payment?.confirmed_at || ticket.created_at)}`,
      `Statut : ${isPaid ? 'PAYÉ — CONFIRMÉ' : 'EN ATTENTE'}`
    ].join('\n');

    const shareWhatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;

    const mediaHtml = (ticket.media || []).length
      ? `
        <div style="margin-top:16px;">
          <strong style="font-size:0.83rem;color:var(--emerald-950);">Pièces jointes envoyées (${ticket.media.length})</strong>
          <div class="media-gallery">
            ${ticket.media.map(m => m.media_type === 'video'
              ? `<div class="media-item"><video src="${esc(m.url)}" controls preload="metadata"></video></div>`
              : `<div class="media-item"><a href="${esc(m.url)}" target="_blank" rel="noopener"><img src="${esc(m.url)}" alt="${esc(m.original_name)}" /></a></div>`
            ).join('')}
          </div>
        </div>
      `
      : '';

    const prescHtml = (ticket.prescriptions || []).length
      ? `
        <div style="margin-top:16px;background:var(--gold-50);border:1px solid #f4d378;border-radius:13px;padding:13px 15px;">
          <strong style="display:flex;align-items:center;gap:7px;font-size:0.86rem;color:#78350f;margin-bottom:8px;">${ICONS.file} Ordonnance(s) prescrite(s) par le vétérinaire</strong>
          ${ticket.prescriptions.map(p => `
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-top:1px dashed #eab308;">
              <div>
                <strong class="tabular" style="font-size:0.86rem;color:var(--text);">${esc(p.prescription_code)}</strong>
                <span style="font-size:0.78rem;color:#713f12;"> • ${esc(fmtDate(p.issued_at))}</span>
                <div style="font-size:0.8rem;color:#451a03;">${esc(p.diagnosis)}</div>
              </div>
              <a href="${esc(p.pdf_url)}" class="btn btn-gold btn-sm">${ICONS.download} PDF</a>
            </div>
          `).join('')}
        </div>
      `
      : '';

    const unlockHtml = isPaid && ticket.vet_contact
      ? `
        <div class="ticket-unlock-box">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;">
            <span style="display:inline-flex;align-items:center;gap:6px;font-size:0.75rem;font-weight:800;text-transform:uppercase;letter-spacing:0.04em;color:var(--emerald-800);">
              ${ICONS.unlock} Contact direct du vétérinaire débloqué
            </span>
            <span class="badge ${ticket.ticket_used ? 'badge-slate' : 'badge-emerald'}">
              ${ticket.ticket_used ? 'Usage unique consommé' : 'Prêt à activer'}
            </span>
          </div>
          <div class="ticket-unlock-phone">${esc(ticket.vet_contact.phone)}</div>
          ${!ticket.ticket_used ? `
            <p style="margin:0 0 12px;font-size:0.81rem;color:var(--text-secondary);line-height:1.5;">
              Activez votre ticket à <strong>usage unique</strong> pour ouvrir le contact direct.
              Ce ticket ne pourra pas être réutilisé pour une seconde consultation.
            </p>
            <button type="button" id="activate-ticket-btn" class="btn btn-primary btn-block">
              Activer mon ticket &amp; accéder au vétérinaire
            </button>
          ` : `
            <div style="display:flex;flex-wrap:wrap;gap:9px;">
              <a href="${esc(ticket.vet_contact.whatsapp_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp">
                ${ICONS.message} Contacter sur WhatsApp
              </a>
              <a href="${esc(ticket.vet_contact.tel_url)}" class="btn btn-primary">
                ${ICONS.phone} Appeler le vétérinaire
              </a>
            </div>
          `}
        </div>
      `
      : `
        <div class="alert alert-warn" style="margin-top:14px;">
          Le paiement n’est pas encore confirmé. Le numéro direct du vétérinaire reste verrouillé jusqu’à validation.
          ${ticket.status === 'awaiting_payment' ? `<br/><button type="button" id="resume-payment-btn" class="btn btn-primary btn-sm" style="margin-top:9px;">Finaliser le paiement →</button>` : ''}
        </div>
      `;

    const statusLabels = {
      awaiting_payment: 'En attente de paiement',
      paid_waiting: 'Payé — En attente du vétérinaire',
      in_progress: 'Consultation en cours',
      closed: 'Consultation clôturée',
      cancelled: 'Annulée'
    };

    const chatHtml = isPaid ? `
      <div class="chat-panel no-print">
        <div class="chat-header">
          <span style="display:inline-flex;align-items:center;gap:7px;">${ICONS.message} Espace de consultation sécurisé</span>
          <span class="badge badge-emerald">${esc(statusLabels[ticket.status] || ticket.status)}</span>
        </div>
        <div id="client-chat-messages" class="chat-messages">
          ${(ticket.messages || []).map(m => `
            <div class="chat-bubble ${esc(m.sender_role)}">
              <div>${esc(m.body)}</div>
              <div class="chat-meta">${esc(m.sender_name)} • ${esc(fmtDate(m.created_at))}</div>
            </div>
          `).join('') || '<div class="chat-bubble system">Votre dossier est ouvert. Le vétérinaire vous répondra ici très rapidement.</div>'}
        </div>
        ${ticket.status !== 'closed' && ticket.status !== 'cancelled' ? `
          <form id="client-chat-form" class="chat-compose">
            <input id="client-chat-input" class="form-control" type="text" placeholder="Écrire un complément au vétérinaire…" required />
            <button type="submit" class="btn btn-primary btn-sm">Envoyer</button>
          </form>
        ` : `<div style="padding:11px 14px;font-size:0.82rem;color:var(--text-muted);text-align:center;background:#f8faf8;">Ce dossier est clôturé. Pour une nouvelle demande, sélectionnez une prestation depuis l’accueil.</div>`}
      </div>
    ` : '';

    $('#printable-ticket-area').innerHTML = `
      <div class="ticket-card ${isUrgence ? 'urgence' : ''}">
        <div class="ticket-header">
          <div class="ticket-brand">
            <img src="${esc(ticket.clinic.logo_url)}" alt="Logo" />
            <div>
              <strong style="display:block;font-size:1rem;">${esc(ticket.clinic.clinic_name)}</strong>
              <span style="font-size:0.79rem;opacity:0.9;">${esc(ticket.clinic.doctor_name)} • ${esc(ticket.clinic.location)}</span>
            </div>
          </div>
          <div class="ticket-code-box">
            <small>${isUrgence ? 'TICKET URGENCE' : 'TICKET OFFICIEL'}</small>
            <strong>${esc(ticket.ticket_code)}</strong>
          </div>
        </div>
        <div class="ticket-body">
          <div class="ticket-status-bar ${isPaid ? '' : 'pending'}">
            <span>${isPaid ? 'PAIEMENT CONFIRMÉ' : 'PAIEMENT EN ATTENTE'}</span>
            <span class="tabular">${esc(fcfa(ticket.amount_fcfa))} • ${esc(providerLabel)}</span>
          </div>

          <div class="ticket-grid">
            <div class="ticket-field"><small>Client / Éleveur</small><strong>${esc(ticket.client_name)}</strong></div>
            <div class="ticket-field"><small>Date &amp; heure</small><strong class="tabular">${esc(fmtDate(ticket.payment?.confirmed_at || ticket.created_at))}</strong></div>
            <div class="ticket-field"><small>Prestation</small><strong>${esc(ticket.service_title)}</strong></div>
            <div class="ticket-field"><small>Espèce animale</small><strong>${esc(ticket.species)} (${esc(ticket.animal_count)} sujet(s))</strong></div>
            <div class="ticket-field"><small>Réf. transaction</small><strong class="tabular">${esc(ticket.payment?.provider_ref || '—')}</strong></div>
            <div class="ticket-field"><small>Validité du ticket</small><strong>${ticket.ticket_used ? 'Activé (usage unique)' : 'Actif — 1 seule consultation'}</strong></div>
          </div>

          <div style="background:var(--surface-alt);border:1px solid var(--border);border-radius:11px;padding:11px 13px;font-size:0.86rem;">
            <strong style="color:var(--emerald-950);">${esc(ticket.topic || 'Motif de la demande')}</strong>
            <div style="color:var(--text-secondary);margin-top:3px;line-height:1.5;">${esc(ticket.description)}</div>
          </div>

          ${mediaHtml}
          ${unlockHtml}
          ${prescHtml}

          ${isPaid ? `
            <div class="ticket-actions no-print">
              <a href="${esc(ticket.pdf_url)}" class="btn btn-primary btn-sm">${ICONS.download} Télécharger PDF</a>
              <a href="${esc(shareWhatsappUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-whatsapp btn-sm">${ICONS.message} Partager sur WhatsApp</a>
              <button type="button" onclick="window.print()" class="btn btn-outline btn-sm">${ICONS.printer} Imprimer</button>
            </div>
          ` : ''}
        </div>
      </div>
      ${chatHtml}
    `;

    const activateBtn = $('#activate-ticket-btn');
    if (activateBtn) {
      activateBtn.addEventListener('click', async () => {
        activateBtn.disabled = true;
        activateBtn.textContent = 'Activation en cours…';
        try {
          const resp = await fetch(`/api/tickets/${encodeURIComponent(ticket.ticket_code)}/activate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ access_token: state.currentAccessToken })
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || 'Erreur activation');
          setAlert($('#flow-alert'), data.message, 'success');
          renderTicketView(data.ticket);
        } catch (err) {
          setAlert($('#flow-alert'), err.message, 'error');
          activateBtn.disabled = false;
        }
      });
    }

    const resumeBtn = $('#resume-payment-btn');
    if (resumeBtn) {
      resumeBtn.addEventListener('click', () => {
        state.currentTicketCode = ticket.ticket_code;
        $('#pay-ticket-code').textContent = ticket.ticket_code;
        $('#pay-amount').textContent = fcfa(ticket.amount_fcfa);
        $('#pay-phone').value = ticket.client_phone || '';
        $('#ticket-step').hidden = true;
        $('#payment-step').hidden = false;
        $('#pay-choose-panel').hidden = false;
        $('#pay-checkout-panel').hidden = true;
        setFlowStep(2);
      });
    }

    const chatForm = $('#client-chat-form');
    if (chatForm) {
      chatForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const input = $('#client-chat-input');
        const msg = input.value.trim();
        if (!msg) return;
        input.disabled = true;
        try {
          const resp = await fetch(`/api/tickets/${encodeURIComponent(ticket.ticket_code)}/messages`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ access_token: state.currentAccessToken, body: msg })
          });
          const data = await resp.json();
          if (!resp.ok) throw new Error(data.error || 'Impossible d’envoyer le message.');
          renderTicketView(data.ticket);
        } catch (err) {
          setAlert($('#flow-alert'), err.message, 'error');
          input.disabled = false;
        }
      });
    }
    const chatBox = $('#client-chat-messages');
    if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;
  }

  async function handleRecoverSubmit(e) {
    e.preventDefault();
    setAlert($('#recover-alert'), '');
    const code = $('#recover-code').value.trim().toUpperCase();
    const phone = $('#recover-phone').value.trim();
    try {
      const resp = await fetch('/api/tickets/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket_code: code, client_phone: phone })
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Ticket introuvable.');
      state.currentTicketCode = data.ticket.ticket_code;
      state.currentAccessToken = data.access_token;
      saveTicketToLocal(data.ticket.ticket_code, data.access_token);
      setAlert($('#flow-alert'), '');
      openModal();
      renderTicketView(data.ticket);
    } catch (err) {
      setAlert($('#recover-alert'), err.message, 'error');
    }
  }

  function setDrawerOpen(open) {
    const drawer = $('#mobile-drawer');
    const backdrop = $('#mobile-drawer-backdrop');
    const toggle = $('#nav-toggle');
    if (!drawer || !backdrop || !toggle) return;
    drawer.hidden = !open;
    backdrop.hidden = !open;
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    toggle.setAttribute('aria-label', open ? 'Fermer le menu' : 'Ouvrir le menu');
    if (open) {
      document.body.style.overflow = 'hidden';
    } else if ($('#flow-modal').hidden) {
      document.body.style.overflow = '';
    }
  }

  function updateScrollUi() {
    const h = $('#site-header');
    if (h) h.classList.toggle('scrolled', window.scrollY > 10);

    const progress = $('#scroll-progress');
    if (progress) {
      const scrollable = document.documentElement.scrollHeight - window.innerHeight;
      const pct = scrollable > 0 ? Math.min(100, Math.max(0, (window.scrollY / scrollable) * 100)) : 0;
      progress.style.width = `${pct.toFixed(1)}%`;
    }

    // Scrollspy section active
    const sections = ['prestations', 'urgence', 'parcours', 'cabinet'];
    let activeId = '';
    const offset = window.scrollY + 140;
    for (const id of sections) {
      const sec = document.getElementById(id);
      if (sec && sec.offsetTop <= offset) activeId = id;
    }
    $$('[data-nav-section]').forEach(link => {
      link.classList.toggle('active', link.dataset.navSection === activeId);
    });
  }

  function bindEvents() {
    window.addEventListener('scroll', updateScrollUi, { passive: true });
    window.addEventListener('resize', () => {
      if (window.innerWidth >= 1024) setDrawerOpen(false);
    });
    updateScrollUi();

    const navToggle = $('#nav-toggle');
    if (navToggle) {
      navToggle.addEventListener('click', () => {
        const isOpen = navToggle.getAttribute('aria-expanded') === 'true';
        setDrawerOpen(!isOpen);
      });
    }
    $('#mobile-drawer-close')?.addEventListener('click', () => setDrawerOpen(false));
    $('#mobile-drawer-backdrop')?.addEventListener('click', () => setDrawerOpen(false));
    $$('[data-drawer-link]').forEach(a => a.addEventListener('click', () => setDrawerOpen(false)));
    $$('[data-close-drawer]').forEach(b => b.addEventListener('click', () => setDrawerOpen(false)));

    $$('[data-open-category]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cat = btn.dataset.openCategory;
        const svc = state.services.find(s => s.category === cat) || state.services[0];
        if (svc) openRequestModal(svc);
      });
    });

    $('#flow-modal-close').addEventListener('click', closeModal);
    $('#flow-modal').addEventListener('click', (e) => {
      if (e.target === $('#flow-modal')) closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (!$('#flow-modal').hidden) closeModal();
        else setDrawerOpen(false);
      }
    });

    const uploadZone = $('#upload-zone');
    const fileInput = $('#req-files');
    uploadZone.addEventListener('click', () => fileInput.click());
    uploadZone.addEventListener('dragover', (e) => { e.preventDefault(); uploadZone.classList.add('dragover'); });
    uploadZone.addEventListener('dragleave', () => uploadZone.classList.remove('dragover'));
    uploadZone.addEventListener('drop', (e) => {
      e.preventDefault();
      uploadZone.classList.remove('dragover');
      addSelectedFiles(e.dataTransfer.files);
    });
    fileInput.addEventListener('change', () => {
      addSelectedFiles(fileInput.files);
      fileInput.value = '';
    });

    $('#request-form').addEventListener('submit', submitRequestForm);

    $$('.provider-card').forEach(card => {
      card.addEventListener('click', () => {
        state.selectedProvider = card.dataset.provider;
        $$('.provider-card').forEach(c => c.classList.toggle('selected', c === card));
      });
    });

    $('#pay-initiate-btn').addEventListener('click', initiateMobilePayment);
    $('#pay-back-btn').addEventListener('click', () => {
      $('#payment-step').hidden = true;
      $('#request-form').hidden = false;
      setFlowStep(1);
    });
    $('#pay-change-provider-btn').addEventListener('click', () => {
      $('#pay-checkout-panel').hidden = true;
      $('#pay-choose-panel').hidden = false;
    });

    $('#sim-confirm-btn').addEventListener('click', () => triggerDemoPayment('confirmed'));
    $('#sim-fail-btn').addEventListener('click', () => triggerDemoPayment('failed'));
    $('#sim-cancel-btn').addEventListener('click', () => triggerDemoPayment('cancelled'));

    $('#recover-form').addEventListener('submit', handleRecoverSubmit);
  }

  function initScrollReveal() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
    const targets = $$('.section-head, .species-chip, .service-card, .urgency-spotlight, .step-card, .clinic-photo-frame, .tiktok-card, .clinic-details-box, .recover-card');
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting || entry.boundingClientRect.top < window.innerHeight) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.01, rootMargin: '0px 0px 80px 0px' });

    targets.forEach((el, idx) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.98) return;
      el.classList.add('reveal-on-scroll');
      el.style.transitionDelay = `${(idx % 3) * 35}ms`;
      observer.observe(el);
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    bindEvents();
    renderBranding();
    renderServices();
    try {
      await loadBootstrap();
    } catch (err) {
      console.error('Erreur chargement initial:', err);
    }
    initScrollReveal();

    const params = new URLSearchParams(window.location.search);
    const ticketParam = params.get('ticket');
    if (ticketParam) {
      try {
        const list = JSON.parse(localStorage.getItem('tvt_recent_tickets') || '[]');
        const found = list.find(x => x.code === ticketParam.toUpperCase());
        if (found) {
          const resp = await fetch(`/api/tickets/${encodeURIComponent(found.code)}?token=${encodeURIComponent(found.token)}`);
          if (resp.ok) {
            const data = await resp.json();
            state.currentTicketCode = found.code;
            state.currentAccessToken = found.token;
            openModal();
            renderTicketView(data.ticket);
          }
        }
      } catch {}
    }
  });
})();
