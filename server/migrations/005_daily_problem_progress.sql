CREATE TABLE IF NOT EXISTS daily_problem_progress(
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  puzzle_date DATE NOT NULL,
  attempts INT NOT NULL DEFAULT 1 CHECK(attempts>=1),
  solved_count INT NOT NULL DEFAULT 0 CHECK(solved_count>=0),
  best_score INT NOT NULL DEFAULT 0 CHECK(best_score>=0),
  current_score INT NOT NULL DEFAULT 0 CHECK(current_score>=0),
  moves JSONB NOT NULL DEFAULT '[]'::JSONB,
  completed_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id,puzzle_date)
);
CREATE INDEX IF NOT EXISTS daily_problem_progress_date_idx ON daily_problem_progress(puzzle_date DESC,user_id);
