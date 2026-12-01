CREATE INDEX IF NOT EXISTS verification_codes_lookup_idx ON verification_codes(user_id,purpose,id DESC) WHERE used_at IS NULL;
CREATE INDEX IF NOT EXISTS game_players_user_id_idx ON game_players(user_id,game_id);
CREATE INDEX IF NOT EXISTS friendships_friend_id_idx ON friendships(friend_id,user_id);
CREATE INDEX IF NOT EXISTS games_updated_at_idx ON games(updated_at DESC);
