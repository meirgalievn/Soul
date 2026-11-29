CREATE TABLE event_registrations (
  listing_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (listing_id, user_id)
);
