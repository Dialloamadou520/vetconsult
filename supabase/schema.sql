-- Schéma officiel SEN Urgences Véto pour Supabase (PostgreSQL)
-- À exécuter une seule fois dans : Supabase → SQL Editor → New query → Run

CREATE TABLE IF NOT EXISTS public.settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'vet_admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.services (
  id INTEGER PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  features_json TEXT NOT NULL DEFAULT '[]',
  price_fcfa INTEGER NOT NULL,
  cta_label TEXT NOT NULL DEFAULT 'Réserver',
  badge TEXT NOT NULL DEFAULT '',
  response_sla TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.requests (
  id INTEGER PRIMARY KEY,
  ticket_code TEXT NOT NULL UNIQUE,
  access_token_hash TEXT NOT NULL,
  service_id INTEGER REFERENCES public.services(id) ON DELETE SET NULL,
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
  status TEXT NOT NULL DEFAULT 'pending_payment',
  ticket_used INTEGER NOT NULL DEFAULT 0,
  ticket_used_at TIMESTAMPTZ,
  vet_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.request_media (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL,
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.payments (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  ticket_code TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_ref TEXT NOT NULL UNIQUE,
  payer_phone TEXT NOT NULL,
  amount_fcfa INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'XOF',
  status TEXT NOT NULL DEFAULT 'initiated',
  mode TEXT NOT NULL DEFAULT 'live',
  checkout_url TEXT NOT NULL DEFAULT '',
  webhook_verified INTEGER NOT NULL DEFAULT 0,
  raw_payload TEXT NOT NULL DEFAULT '{}',
  confirmed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.messages (
  id INTEGER PRIMARY KEY,
  request_id INTEGER NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL,
  sender_name TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.prescriptions (
  id INTEGER PRIMARY KEY,
  prescription_code TEXT NOT NULL UNIQUE,
  request_id INTEGER NOT NULL REFERENCES public.requests(id) ON DELETE CASCADE,
  ticket_code TEXT NOT NULL,
  animal_info TEXT NOT NULL DEFAULT '',
  diagnosis TEXT NOT NULL,
  items_json TEXT NOT NULL DEFAULT '[]',
  recommendations TEXT NOT NULL DEFAULT '',
  vet_name TEXT NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Bucket public pour le logo et les photos du cabinet / praticien
INSERT INTO storage.buckets (id, name, public)
VALUES ('vetconsult-media', 'vetconsult-media', true)
ON CONFLICT (id) DO NOTHING;
