-- The published stations, for /v1/search. Filled from the files of the site by
-- the cron of the Worker: nothing here is worth a backup.
CREATE TABLE stations (
  n INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  shard INTEGER NOT NULL,
  sort TEXT NOT NULL,
  name TEXT NOT NULL,
  genres TEXT NOT NULL,
  languages TEXT NOT NULL,
  text TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX stations_sort ON stations (sort);
CREATE INDEX stations_shard ON stations (shard);

CREATE VIRTUAL TABLE stations_text USING fts5 (text, tokenize = 'unicode61 remove_diacritics 2');
CREATE TRIGGER stations_added AFTER INSERT ON stations BEGIN
  INSERT INTO stations_text (rowid, text) VALUES (new.n, new.text);
END;
CREATE TRIGGER stations_changed AFTER UPDATE OF text ON stations WHEN old.text <> new.text BEGIN
  UPDATE stations_text SET text = new.text WHERE rowid = new.n;
END;
CREATE TRIGGER stations_removed AFTER DELETE ON stations BEGIN
  DELETE FROM stations_text WHERE rowid = old.n;
END;

-- What each part of the catalogue was filled from.
CREATE TABLE shards (shard INTEGER PRIMARY KEY, hash TEXT NOT NULL);
