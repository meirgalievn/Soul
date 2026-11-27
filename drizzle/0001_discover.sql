CREATE TABLE listings (
  public_id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  UNIQUE(user_id, event_id)
);
