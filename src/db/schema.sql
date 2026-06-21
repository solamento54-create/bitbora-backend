-- ============================================================
-- BitBora — Schema completo
-- Execute: psql -d bitbora -f src/db/schema.sql
-- ============================================================

-- Limpa tudo (dev only)
DROP TABLE IF EXISTS block              CASCADE;
DROP TABLE IF EXISTS report             CASCADE;
DROP TABLE IF EXISTS refresh_token     CASCADE;
DROP TABLE IF EXISTS notification      CASCADE;
DROP TABLE IF EXISTS conversation_participant CASCADE;
DROP TABLE IF EXISTS message           CASCADE;
DROP TABLE IF EXISTS conversation      CASCADE;
DROP TABLE IF EXISTS group_member      CASCADE;
DROP TABLE IF EXISTS "group"           CASCADE;
DROP TABLE IF EXISTS ad                CASCADE;
DROP TABLE IF EXISTS follow            CASCADE;
DROP TABLE IF EXISTS "like"            CASCADE;
DROP TABLE IF EXISTS comment           CASCADE;
DROP TABLE IF EXISTS post              CASCADE;
DROP TABLE IF EXISTS "user"            CASCADE;

-- ── Extensões ──
CREATE EXTENSION IF NOT EXISTS "pgcrypto";   -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS "pg_trgm";    -- busca fuzzy (futuro)

-- ── USERS ──
CREATE TABLE "user" (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(120)  NOT NULL,
  handle      VARCHAR(40)   NOT NULL UNIQUE,
  email       VARCHAR(255)  NOT NULL UNIQUE,
  cpf         VARCHAR(11)   DEFAULT '' UNIQUE,
  birth_date  DATE          DEFAULT NULL,
  password    VARCHAR(255)  DEFAULT '',
  role        VARCHAR(10)   NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
  bio         TEXT          DEFAULT '',
  avatar_url  TEXT          DEFAULT '',
  seed        INT           DEFAULT 0,
  banned      BOOLEAN       DEFAULT FALSE,
  verified    BOOLEAN       DEFAULT FALSE,
  -- OAuth
  oauth_provider VARCHAR(20)  DEFAULT NULL,
  oauth_id       VARCHAR(255) DEFAULT NULL,
  -- Recuperação de senha
  reset_token    VARCHAR(255) DEFAULT NULL,
  reset_expires  TIMESTAMPTZ  DEFAULT NULL,
  created_at  TIMESTAMPTZ   DEFAULT now(),
  updated_at  TIMESTAMPTZ   DEFAULT now()
);

CREATE INDEX idx_user_handle ON "user" (handle);
CREATE INDEX idx_user_email  ON "user" (email);
CREATE UNIQUE INDEX idx_user_oauth ON "user" (oauth_provider, oauth_id) WHERE oauth_provider IS NOT NULL;

-- ── REFRESH TOKENS ──
CREATE TABLE refresh_token (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  token      VARCHAR(512) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_refresh_token ON refresh_token (token);
CREATE INDEX idx_refresh_user  ON refresh_token (user_id);

-- ── POSTS ──
CREATE TABLE post (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  text          TEXT NOT NULL DEFAULT '',
  image_url     TEXT DEFAULT '',
  code          JSONB DEFAULT '[]',
  tags          JSONB DEFAULT '[]',
  announcement  BOOLEAN DEFAULT FALSE,
  likes_count   INT DEFAULT 0,
  comments_count INT DEFAULT 0,
  shares_count  INT DEFAULT 0,
  created_at    TIMESTAMPTZ DEFAULT now(),
  updated_at    TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_post_user    ON post (user_id);
CREATE INDEX idx_post_created ON post (created_at DESC);

-- ── COMMENTS ──
CREATE TABLE comment (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id    UUID NOT NULL REFERENCES post(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  parent_id  UUID REFERENCES comment(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_comment_post ON comment (post_id, created_at);

-- ── LIKES ──
CREATE TABLE "like" (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id    UUID NOT NULL REFERENCES post(id) ON DELETE CASCADE,
  user_id    UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (post_id, user_id)
);

-- ── FOLLOWS ──
CREATE TABLE follow (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id  UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  following_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at   TIMESTAMPTZ DEFAULT now(),
  UNIQUE (follower_id, following_id),
  CHECK (follower_id <> following_id)
);

CREATE INDEX idx_follow_follower  ON follow (follower_id);
CREATE INDEX idx_follow_following ON follow (following_id);

-- ── GROUPS ──
CREATE TABLE "group" (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(120) NOT NULL,
  description TEXT DEFAULT '',
  created_by  UUID REFERENCES "user"(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE group_member (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id  UUID NOT NULL REFERENCES "group"(id) ON DELETE CASCADE,
  user_id   UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  role      VARCHAR(10) DEFAULT 'member' CHECK (role IN ('admin','moderator','member')),
  joined_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (group_id, user_id)
);

-- ── ADS ──
CREATE TABLE ad (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title      VARCHAR(200) NOT NULL,
  body       TEXT DEFAULT '',
  image_url  TEXT DEFAULT '',
  active     BOOLEAN DEFAULT TRUE,
  created_by UUID REFERENCES "user"(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

-- ── CONVERSATIONS & MESSAGES ──
CREATE TABLE conversation (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE conversation_participant (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  user_id         UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  UNIQUE (conversation_id, user_id)
);

CREATE TABLE message (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversation(id) ON DELETE CASCADE,
  sender_id       UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  text            TEXT NOT NULL,
  created_at      TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_message_conv ON message (conversation_id, created_at);

-- ── NOTIFICATIONS ──
CREATE TABLE notification (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  actor_id    UUID REFERENCES "user"(id) ON DELETE CASCADE,
  type        VARCHAR(30) NOT NULL CHECK (type IN ('like','comment','follow','mention','announcement')),
  target_type VARCHAR(20) DEFAULT '',
  target_id   UUID,
  read        BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_notif_user ON notification (user_id, read, created_at DESC);

-- ── REPORTS (denúncias) ──
CREATE TABLE report (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  target_type VARCHAR(20) NOT NULL CHECK (target_type IN ('post','comment','user')),
  target_id   UUID NOT NULL,
  reason      VARCHAR(50) NOT NULL CHECK (reason IN ('spam','harassment','hate_speech','nudity','misinformation','other')),
  details     TEXT DEFAULT '',
  status      VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending','reviewed','dismissed','actioned')),
  reviewed_by UUID REFERENCES "user"(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX idx_report_status ON report (status, created_at DESC);

-- ── BLOCKS ──
CREATE TABLE block (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

CREATE INDEX idx_block_blocker ON block (blocker_id);

-- ── Função p/ atualizar updated_at automaticamente ──
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_user_updated BEFORE UPDATE ON "user"
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_post_updated BEFORE UPDATE ON post
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_conv_updated BEFORE UPDATE ON conversation
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Triggers p/ contadores de likes e comments ──
CREATE OR REPLACE FUNCTION update_post_likes()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE post SET likes_count = likes_count + 1 WHERE id = NEW.post_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE post SET likes_count = likes_count - 1 WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_like_count
  AFTER INSERT OR DELETE ON "like"
  FOR EACH ROW EXECUTE FUNCTION update_post_likes();

CREATE OR REPLACE FUNCTION update_post_comments()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE post SET comments_count = comments_count + 1 WHERE id = NEW.post_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE post SET comments_count = comments_count - 1 WHERE id = OLD.post_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_comment_count
  AFTER INSERT OR DELETE ON comment
  FOR EACH ROW EXECUTE FUNCTION update_post_comments();
