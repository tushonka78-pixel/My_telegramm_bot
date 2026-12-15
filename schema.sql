CREATE TABLE IF NOT EXISTS users (
  telegram_id TEXT PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  wins INTEGER NOT NULL DEFAULT 0,
  losses INTEGER NOT NULL DEFAULT 0,
  draws INTEGER NOT NULL DEFAULT 0,
  rating INTEGER NOT NULL DEFAULT 1000,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  invite_code TEXT UNIQUE NOT NULL,
  p1_id TEXT NOT NULL,
  p1_chat TEXT NOT NULL,
  p1_name TEXT NOT NULL,
  p2_id TEXT,
  p2_chat TEXT,
  p2_name TEXT,
  status TEXT NOT NULL,
  round INTEGER NOT NULL DEFAULT 0,
  deadline INTEGER,
  score1 INTEGER NOT NULL DEFAULT 0,
  score2 INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rounds (
  match_id TEXT NOT NULL,
  round_no INTEGER NOT NULL,
  question_key TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  settled INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (match_id, round_no)
);
CREATE TABLE IF NOT EXISTS answers (
  match_id TEXT NOT NULL,
  round_no INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  choice INTEGER NOT NULL,
  answered_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, round_no, user_id)
);
CREATE INDEX IF NOT EXISTS idx_matches_status_deadline ON matches(status, deadline);

-- FARMORIA tables. Legacy DUELIX tables above are intentionally preserved.
CREATE TABLE IF NOT EXISTS farm_players (
  telegram_id TEXT PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  cash INTEGER NOT NULL DEFAULT 5,
  xp INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS farm_plots (
  telegram_id TEXT NOT NULL,
  plot_no INTEGER NOT NULL,
  crop_key TEXT,
  planted_at INTEGER,
  ready_at INTEGER,
  PRIMARY KEY (telegram_id, plot_no)
);
CREATE TABLE IF NOT EXISTS farm_inventory (
  telegram_id TEXT NOT NULL,
  item_key TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (telegram_id, item_key)
);
CREATE INDEX IF NOT EXISTS idx_farm_players_cash ON farm_players(cash DESC);
