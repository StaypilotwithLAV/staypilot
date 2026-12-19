-- StayPilot Stage 1: PostgreSQL multi-workspace schema with row-level security.
-- All workspace-owned tables carry workspace_id and are protected by RLS policies
-- that compare workspace_id to the per-transaction setting app.workspace_id.

CREATE OR REPLACE FUNCTION app_current_workspace() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.workspace_id', true), '')
$$;

CREATE OR REPLACE FUNCTION app_current_user() RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')
$$;

CREATE OR REPLACE FUNCTION app_auth_phase() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.auth_phase', true), '') = 'auth'
$$;

CREATE OR REPLACE FUNCTION set_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TABLE users (
  id text PRIMARY KEY,
  email text NOT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'manager', 'staff')),
  password_hash text NOT NULL,
  email_verified_at timestamptz,
  mfa_enabled boolean NOT NULL DEFAULT false,
  mfa_secret_encrypted text,
  mfa_pending_secret_encrypted text,
  last_login_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_uidx ON users (lower(email));
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_touch_updated_at();

CREATE TABLE workspaces (
  id text PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL,
  is_demo boolean NOT NULL DEFAULT false,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX workspaces_slug_uidx ON workspaces (lower(slug));
CREATE TRIGGER workspaces_touch BEFORE UPDATE ON workspaces FOR EACH ROW EXECUTE FUNCTION set_touch_updated_at();

CREATE TABLE memberships (
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'manager', 'staff')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);
CREATE INDEX memberships_user_idx ON memberships (user_id);

CREATE TABLE sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  csrf_token_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  ip_hash text,
  user_agent text
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_workspace_idx ON sessions (workspace_id);

CREATE TABLE auth_tokens (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_tokens_user_purpose_idx ON auth_tokens (user_id, purpose);

CREATE TABLE rate_limits (
  bucket_key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  hit_count integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id text REFERENCES users(id) ON DELETE SET NULL,
  actor_name text NOT NULL DEFAULT '',
  actor_email text NOT NULL DEFAULT '',
  action text NOT NULL,
  target_type text,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_hash text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_workspace_created_idx ON audit_logs (workspace_id, created_at DESC);

CREATE TABLE staff (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  role text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX staff_workspace_idx ON staff (workspace_id);

CREATE TABLE properties (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text NOT NULL,
  type text NOT NULL CHECK (type IN ('apartment', 'house', 'villa', 'chalet', 'studio', 'loft')),
  status text NOT NULL CHECK (status IN ('active', 'setup', 'inactive')),
  address text NOT NULL DEFAULT '',
  city text NOT NULL,
  country text NOT NULL,
  bedrooms integer NOT NULL CHECK (bedrooms >= 0),
  bathrooms numeric(6, 2) NOT NULL CHECK (bathrooms >= 0),
  max_guests integer NOT NULL CHECK (max_guests >= 1),
  nightly_rate numeric(12, 2) NOT NULL CHECK (nightly_rate >= 0),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id)
);
CREATE UNIQUE INDEX properties_workspace_code_lower_uidx ON properties (workspace_id, lower(code));
CREATE INDEX properties_workspace_idx ON properties (workspace_id);

CREATE TABLE bookings (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  property_id text NOT NULL,
  guest_name text NOT NULL,
  guest_email text NOT NULL DEFAULT '',
  check_in date NOT NULL,
  check_out date NOT NULL,
  guests integer NOT NULL CHECK (guests >= 1),
  source text NOT NULL CHECK (source IN ('direct', 'airbnb', 'booking_com', 'vrbo', 'other')),
  status text NOT NULL CHECK (status IN ('confirmed', 'pending', 'checked_in', 'checked_out', 'cancelled')),
  total_amount numeric(12, 2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, id),
  CONSTRAINT bookings_property_fk FOREIGN KEY (workspace_id, property_id) REFERENCES properties (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX bookings_workspace_checkin_idx ON bookings (workspace_id, check_in);
CREATE INDEX bookings_property_idx ON bookings (workspace_id, property_id);

CREATE TABLE cleaning_tasks (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  property_id text NOT NULL,
  booking_id text,
  type text NOT NULL CHECK (type IN ('turnover', 'deep_clean', 'mid_stay', 'inspection')),
  scheduled_for timestamptz NOT NULL,
  assignee text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('todo', 'in_progress', 'blocked', 'done')),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cleaning_property_fk FOREIGN KEY (workspace_id, property_id) REFERENCES properties (workspace_id, id) ON DELETE CASCADE,
  CONSTRAINT cleaning_booking_fk FOREIGN KEY (workspace_id, booking_id) REFERENCES bookings (workspace_id, id) ON DELETE SET NULL (booking_id)
);
CREATE INDEX cleaning_workspace_scheduled_idx ON cleaning_tasks (workspace_id, scheduled_for);
CREATE INDEX cleaning_property_idx ON cleaning_tasks (workspace_id, property_id);

CREATE TABLE maintenance_tickets (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  property_id text NOT NULL,
  title text NOT NULL,
  category text NOT NULL CHECK (category IN ('plumbing', 'electrical', 'hvac', 'appliance', 'structural', 'other')),
  priority text NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status text NOT NULL CHECK (status IN ('open', 'scheduled', 'in_progress', 'resolved')),
  assignee text NOT NULL DEFAULT '',
  estimated_cost numeric(12, 2) NOT NULL DEFAULT 0 CHECK (estimated_cost >= 0),
  reported_at timestamptz NOT NULL DEFAULT now(),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT maintenance_property_fk FOREIGN KEY (workspace_id, property_id) REFERENCES properties (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX maintenance_workspace_idx ON maintenance_tickets (workspace_id, priority);

CREATE TABLE inventory_items (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  property_id text,
  name text NOT NULL,
  category text NOT NULL CHECK (category IN ('linens', 'toiletries', 'kitchen', 'cleaning', 'safety', 'electronics', 'other')),
  quantity integer NOT NULL CHECK (quantity >= 0),
  unit text NOT NULL,
  par_level integer NOT NULL DEFAULT 0 CHECK (par_level >= 0),
  unit_cost numeric(12, 2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  supplier text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT inventory_property_fk FOREIGN KEY (workspace_id, property_id) REFERENCES properties (workspace_id, id) ON DELETE SET NULL (property_id)
);
CREATE INDEX inventory_workspace_idx ON inventory_items (workspace_id);
CREATE TRIGGER inventory_touch BEFORE UPDATE ON inventory_items FOR EACH ROW EXECUTE FUNCTION set_touch_updated_at();

CREATE TABLE activity_entries (
  id text PRIMARY KEY,
  workspace_id text NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  type text NOT NULL,
  message text NOT NULL,
  actor text NOT NULL DEFAULT '',
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_workspace_at_idx ON activity_entries (workspace_id, at DESC);

-- Row-level security
ALTER TABLE workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE workspaces FORCE ROW LEVEL SECURITY;
CREATE POLICY workspaces_tenant ON workspaces
  USING (id = app_current_workspace()) WITH CHECK (id = app_current_workspace());

ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY memberships_tenant ON memberships
  USING (app_auth_phase() OR workspace_id = app_current_workspace())
  WITH CHECK (app_auth_phase() OR workspace_id = app_current_workspace());

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY users_tenant ON users
  USING (
    app_auth_phase()
    OR id = app_current_user()
    OR EXISTS (
      SELECT 1 FROM memberships m
      WHERE m.user_id = users.id AND m.workspace_id = app_current_workspace()
    )
  )
  WITH CHECK (app_auth_phase() OR id = app_current_user());

ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY sessions_tenant ON sessions
  USING (app_auth_phase() OR workspace_id = app_current_workspace())
  WITH CHECK (app_auth_phase() OR workspace_id = app_current_workspace());

ALTER TABLE auth_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_tokens FORCE ROW LEVEL SECURITY;
CREATE POLICY auth_tokens_tenant ON auth_tokens
  USING (app_auth_phase()) WITH CHECK (app_auth_phase());

ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_logs_tenant ON audit_logs
  USING (workspace_id = app_current_workspace()) WITH CHECK (workspace_id = app_current_workspace());

ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_tenant ON staff
  USING (workspace_id = app_current_workspace()) WITH CHECK (workspace_id = app_current_workspace());

ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE properties FORCE ROW LEVEL SECURITY;
CREATE POLICY properties_tenant ON properties
  USING (workspace_id = app_current_workspace()) WITH CHECK (workspace_id = app_current_workspace());

ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY bookings_tenant ON bookings
  USING (workspace_id = app_current_workspace()) WITH CHECK (workspace_id = app_current_workspace());

ALTER TABLE cleaning_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE cleaning_tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY cleaning_tasks_tenant ON cleaning_tasks
  USING (workspace_id = app_current_workspace()) WITH CHECK (workspace_id = app_current_workspace());

ALTER TABLE maintenance_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE maintenance_tickets FORCE ROW LEVEL SECURITY;
CREATE POLICY maintenance_tickets_tenant ON maintenance_tickets
  USING (workspace_id = app_current_workspace()) WITH CHECK (workspace_id = app_current_workspace());

ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items FORCE ROW LEVEL SECURITY;
CREATE POLICY inventory_items_tenant ON inventory_items
  USING (workspace_id = app_current_workspace()) WITH CHECK (workspace_id = app_current_workspace());

ALTER TABLE activity_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY activity_entries_tenant ON activity_entries
  USING (workspace_id = app_current_workspace()) WITH CHECK (workspace_id = app_current_workspace());

-- Least-privilege runtime role. Admin/backup roles bypass RLS as table owners/superusers.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'staypilot_app') THEN
    CREATE ROLE staypilot_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;
GRANT USAGE ON SCHEMA public TO staypilot_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO staypilot_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO staypilot_app;
