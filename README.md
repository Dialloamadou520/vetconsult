# Teranga Vet — Plateforme Numérique de Consultation Vétérinaire en Ligne

Plateforme web professionnelle mobile-first permettant aux éleveurs et propriétaires d'animaux au Sénégal de :
1. Découvrir le médecin vétérinaire, le cabinet, le logo officiel et le compte TikTok professionnel.
2. Choisir une prestation (**Consultation : 5 000 FCFA**, **Conseils zootechniques : 3 000 FCFA**, **Urgence vétérinaire : 5 000 FCFA**).
3. Décrire le problème et joindre des **photos et vidéos** en toute confidentialité.
4. Payer par **Wave Sénégal** ou **Orange Money Sénégal** avec confirmation automatique via **webhook signé HMAC-SHA256**.
5. Recevoir automatiquement un **ticket électronique unique** (téléchargeable en **PDF** avec code-barres Code-39 et partageable sur **WhatsApp**).
6. **Débloquer le contact direct du vétérinaire uniquement après confirmation du paiement** (usage unique garanti côté serveur).
7. Échanger avec le vétérinaire dans l'espace de consultation sécurisé et télécharger ses **ordonnances numériques PDF**.

## Démarrage rapide (Version de démonstration)

Prérequis : Node.js >= 22.5 (testé avec Node 24 — aucune installation `npm install` requise).

```bash
cd vetconsult
node server.js
```

Puis ouvrez :
- **Plateforme client** : `http://localhost:3080`
- **Espace administrateur vétérinaire** : `http://localhost:3080/admin`

### Identifiants démo (Espace administrateur)
- **E-mail** : `veto@terangavet.sn`
- **Mot de passe** : `TerangaVet2026!`

(Modifiables via les variables d'environnement `ADMIN_EMAIL` et `ADMIN_PASSWORD` avant la première initialisation de la base.)

## Passage en production (Wave & Orange Money réels)

Copiez `.env.example` vers `.env` et renseignez :
- `PAYMENT_MODE=live`
- `WAVE_API_KEY`, `WAVE_WEBHOOK_SECRET`
- `OM_CLIENT_ID`, `OM_CLIENT_SECRET`, `OM_MERCHANT_CODE`, `OM_WEBHOOK_SECRET`

Endpoints webhook à déclarer chez les prestataires :
- Wave Sénégal : `POST /api/webhooks/wave`
- Orange Money Sénégal : `POST /api/webhooks/orange-money`

## Garanties de sécurité implémentées
- **Zéro fuite publique** : le numéro de téléphone direct et le WhatsApp du vétérinaire ne sont jamais inclus dans le HTML/JS public ni dans `/api/public/bootstrap`.
- **Déblocage conditionnel** : vérifié côté serveur sur la transaction `confirmed` + jeton cryptographique aléatoire (`access_token`).
- **Usage unique atomique** : transaction SQLite `UPDATE ... WHERE ticket_used = 0` empêchant toute double activation/réutilisation du ticket.
- **Médias confidentiels** : photos et vidéos clients stockées hors de `public/` (`data/uploads/`) et servies uniquement au propriétaire du ticket ou au vétérinaire connecté.
- **Idempotence webhook** : vérification HMAC-SHA256 + contrôle du montant + journal d'audit `webhook_logs`.
- **Sessions admin** : mots de passe hachés (`scrypt` + sel aléatoire), cookies `HttpOnly`, `SameSite=Lax`.
