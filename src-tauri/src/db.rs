use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

const MAX_MESSAGES_PER_CHANNEL: i64 = 5000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedMessage {
    pub id: String,
    #[serde(default)]
    pub user_id: String,
    pub channel_id: String,
    pub author_id: String,
    pub content: String,
    pub timestamp: i64,
    pub time_label: String,
    pub date_label: String,
    pub is_pinned: bool,
    pub is_edited: bool,
    pub has_mention: bool,
    pub reply_json: Option<String>,
    pub reactions_json: Option<String>,
    pub code_block_json: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CacheStats {
    pub message_count: i64,
    pub bookmark_count: i64,
    pub db_size_bytes: u64,
    pub db_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BookmarkRow {
    pub id: String,
    #[serde(default)]
    pub user_id: String,
    pub message_id: Option<String>,
    pub channel_id: Option<String>,
    pub note_text: String,
    pub snippet: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OutboxRow {
    pub idempotency_key: String,
    #[serde(default)]
    pub user_id: String,
    pub channel_id: String,
    pub content: String,
    pub created_at: i64,
    #[serde(default)]
    pub retry_count: i64,
}

pub struct LocalDb {
    conn: Mutex<Connection>,
    path: PathBuf,
}

fn ensure_column(conn: &Connection, table: &str, column: &str, definition: &str) -> Result<(), String> {
    let pragma = format!("PRAGMA table_info({table})");
    let mut stmt = conn
        .prepare(&pragma)
        .map_err(|e| format!("inspect {table} schema: {e}"))?;
    let mut rows = stmt
        .query([])
        .map_err(|e| format!("query {table} pragma: {e}"))?;
    while let Some(row) = rows
        .next()
        .map_err(|e| format!("read {table} pragma row: {e}"))?
    {
        let name: String = row.get(1).map_err(|e| format!("read col name: {e}"))?;
        if name == column {
            return Ok(());
        }
    }
    drop(rows);
    drop(stmt);

    let alter = format!("ALTER TABLE {table} ADD COLUMN {column} {definition}");
    conn.execute_batch(&alter)
        .map_err(|e| format!("alter {table} add {column}: {e}"))?;
    Ok(())
}

fn normalize_user_id(user_id: Option<&str>) -> &str {
    user_id.map(str::trim).unwrap_or("")
}

impl LocalDb {
    pub fn open(app_data_dir: PathBuf) -> Result<Self, String> {
        std::fs::create_dir_all(&app_data_dir).map_err(|e| format!("create app data dir: {e}"))?;
        let path = app_data_dir.join("cache.db");
        let conn = Connection::open(&path).map_err(|e| format!("open sqlite: {e}"))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA busy_timeout = 5000;
            PRAGMA temp_store = MEMORY;
            PRAGMA cache_size = -4000;

            CREATE TABLE IF NOT EXISTS messages (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT '',
                channel_id TEXT NOT NULL,
                author_id TEXT NOT NULL,
                content TEXT NOT NULL,
                timestamp INTEGER NOT NULL,
                time_label TEXT NOT NULL,
                date_label TEXT NOT NULL,
                is_pinned INTEGER NOT NULL DEFAULT 0,
                is_edited INTEGER NOT NULL DEFAULT 0,
                has_mention INTEGER NOT NULL DEFAULT 0,
                reply_json TEXT,
                reactions_json TEXT,
                code_block_json TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_messages_ch_ts ON messages (channel_id, timestamp DESC);
            CREATE INDEX IF NOT EXISTS idx_messages_pinned ON messages (channel_id, is_pinned) WHERE is_pinned = 1;

            CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
                id UNINDEXED,
                channel_id UNINDEXED,
                content,
                tokenize='unicode61'
            );

            CREATE TABLE IF NOT EXISTS sync_cursors (
                channel_id TEXT PRIMARY KEY,
                last_timestamp INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS bookmarks (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT '',
                message_id TEXT,
                channel_id TEXT,
                note_text TEXT NOT NULL DEFAULT '',
                snippet TEXT NOT NULL DEFAULT '',
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS read_states (
                channel_id TEXT PRIMARY KEY,
                last_read_at INTEGER NOT NULL,
                mention_count INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS cached_profiles (
                id TEXT PRIMARY KEY,
                json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS cached_channels (
                id TEXT PRIMARY KEY,
                server_id TEXT,
                json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS offline_outbox (
                idempotency_key TEXT PRIMARY KEY,
                user_id TEXT NOT NULL DEFAULT '',
                channel_id TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                retry_count INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_outbox_fifo ON offline_outbox (user_id, created_at ASC);
            ",
        )
        .map_err(|e| format!("init sqlite schema: {e}"))?;

        // Idempotent migrations for pre-isolation cache databases
        ensure_column(&conn, "messages", "user_id", "TEXT NOT NULL DEFAULT ''")?;
        ensure_column(&conn, "bookmarks", "user_id", "TEXT NOT NULL DEFAULT ''")?;

        conn.execute_batch(
            "
            CREATE INDEX IF NOT EXISTS idx_messages_user_ch_ts ON messages (user_id, channel_id, timestamp DESC);
            CREATE INDEX IF NOT EXISTS idx_bookmarks_user_ts ON bookmarks (user_id, created_at DESC);
            ",
        )
        .map_err(|e| format!("init isolation indexes: {e}"))?;

        Ok(Self {
            conn: Mutex::new(conn),
            path,
        })
    }

    pub fn upsert_messages(&self, items: Vec<CachedMessage>) -> Result<usize, String> {
        if items.is_empty() {
            return Ok(0);
        }
        let mut conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| format!("tx begin: {e}"))?;

        let mut touched_scopes = std::collections::HashSet::new();
        let mut written = 0usize;
        {
            let mut stmt = tx
                .prepare_cached(
                    "INSERT INTO messages (id, user_id, channel_id, author_id, content, timestamp, time_label, date_label, is_pinned, is_edited, has_mention, reply_json, reactions_json, code_block_json)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                     ON CONFLICT(id) DO UPDATE SET
                        user_id=excluded.user_id,
                        content=excluded.content,
                        is_pinned=excluded.is_pinned,
                        is_edited=excluded.is_edited,
                        reactions_json=excluded.reactions_json
                     WHERE messages.user_id = excluded.user_id OR messages.user_id = ''",
                )
                .map_err(|e| format!("prepare upsert: {e}"))?;

            let mut fts_del = tx
                .prepare_cached("DELETE FROM messages_fts WHERE id = ?1")
                .map_err(|e| format!("prepare fts del: {e}"))?;
            let mut fts_ins = tx
                .prepare_cached("INSERT INTO messages_fts (id, channel_id, content) VALUES (?1, ?2, ?3)")
                .map_err(|e| format!("prepare fts ins: {e}"))?;

            for m in &items {
                let uid = m.user_id.trim();
                let changed = stmt
                    .execute(params![
                        m.id,
                        uid,
                        m.channel_id,
                        m.author_id,
                        m.content,
                        m.timestamp,
                        m.time_label,
                        m.date_label,
                        m.is_pinned as i32,
                        m.is_edited as i32,
                        m.has_mention as i32,
                        m.reply_json,
                        m.reactions_json,
                        m.code_block_json,
                    ])
                    .map_err(|e| format!("exec upsert: {e}"))?;

                if changed > 0 {
                    let _ = fts_del.execute(params![m.id]);
                    let _ = fts_ins.execute(params![m.id, m.channel_id, m.content]);
                    touched_scopes.insert((uid.to_string(), m.channel_id.clone()));
                    written += 1;
                }
            }
        }

        // Keep cache bounded per (user, channel) (5,000 hot msgs/channel)
        for (uid, ch) in touched_scopes {
            let _ = tx.execute(
                "DELETE FROM messages WHERE user_id = ?1 AND channel_id = ?2 AND id NOT IN (
                    SELECT id FROM messages WHERE user_id = ?1 AND channel_id = ?2 ORDER BY timestamp DESC LIMIT ?3
                )",
                params![uid, ch, MAX_MESSAGES_PER_CHANNEL],
            );
        }

        tx.commit().map_err(|e| format!("tx commit: {e}"))?;
        Ok(written)
    }

    pub fn get_messages(
        &self,
        channel_id: &str,
        before_ts: Option<i64>,
        limit: i64,
        user_id: Option<&str>,
    ) -> Result<Vec<CachedMessage>, String> {
        let uid = normalize_user_id(user_id);
        let safe_limit = limit.clamp(1, 200);
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let mut out = Vec::new();

        let sql = if before_ts.is_some() {
            "SELECT id, user_id, channel_id, author_id, content, timestamp, time_label, date_label, is_pinned, is_edited, has_mention, reply_json, reactions_json, code_block_json
             FROM messages WHERE user_id = ?1 AND channel_id = ?2 AND timestamp < ?3 ORDER BY timestamp DESC LIMIT ?4"
        } else {
            "SELECT id, user_id, channel_id, author_id, content, timestamp, time_label, date_label, is_pinned, is_edited, has_mention, reply_json, reactions_json, code_block_json
             FROM messages WHERE user_id = ?1 AND channel_id = ?2 ORDER BY timestamp DESC LIMIT ?3"
        };

        let mut stmt = conn.prepare_cached(sql).map_err(|e| format!("prepare get: {e}"))?;
        let mapper = |row: &rusqlite::Row<'_>| {
            Ok(CachedMessage {
                id: row.get(0)?,
                user_id: row.get(1)?,
                channel_id: row.get(2)?,
                author_id: row.get(3)?,
                content: row.get(4)?,
                timestamp: row.get(5)?,
                time_label: row.get(6)?,
                date_label: row.get(7)?,
                is_pinned: row.get::<_, i32>(8)? != 0,
                is_edited: row.get::<_, i32>(9)? != 0,
                has_mention: row.get::<_, i32>(10)? != 0,
                reply_json: row.get(11)?,
                reactions_json: row.get(12)?,
                code_block_json: row.get(13)?,
            })
        };

        if let Some(ts) = before_ts {
            let rows = stmt
                .query_map(params![uid, channel_id, ts, safe_limit], mapper)
                .map_err(|e| format!("query get: {e}"))?;
            for r in rows {
                out.push(r.map_err(|e| format!("row: {e}"))?);
            }
        } else {
            let rows = stmt
                .query_map(params![uid, channel_id, safe_limit], mapper)
                .map_err(|e| format!("query get: {e}"))?;
            for r in rows {
                out.push(r.map_err(|e| format!("row: {e}"))?);
            }
        }
        out.reverse();
        Ok(out)
    }

    pub fn search_fts(
        &self,
        channel_id: Option<&str>,
        query: &str,
        limit: i64,
        user_id: Option<&str>,
    ) -> Result<Vec<CachedMessage>, String> {
        let cleaned: String = query
            .split_whitespace()
            .filter(|t| !t.is_empty())
            .map(|t| format!("\"{}\"*", t.replace('"', "")))
            .collect::<Vec<_>>()
            .join(" ");
        if cleaned.is_empty() {
            return Ok(vec![]);
        }
        let uid = normalize_user_id(user_id);
        let safe_limit = limit.clamp(1, 50);
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let mut out = Vec::new();

        let sql = if channel_id.is_some() {
            "SELECT m.id, m.user_id, m.channel_id, m.author_id, m.content, m.timestamp, m.time_label, m.date_label, m.is_pinned, m.is_edited, m.has_mention, m.reply_json, m.reactions_json, m.code_block_json
             FROM messages_fts f JOIN messages m ON m.id = f.id
             WHERE m.user_id = ?1 AND f.channel_id = ?2 AND messages_fts MATCH ?3
             ORDER BY m.timestamp DESC LIMIT ?4"
        } else {
            "SELECT m.id, m.user_id, m.channel_id, m.author_id, m.content, m.timestamp, m.time_label, m.date_label, m.is_pinned, m.is_edited, m.has_mention, m.reply_json, m.reactions_json, m.code_block_json
             FROM messages_fts f JOIN messages m ON m.id = f.id
             WHERE m.user_id = ?1 AND messages_fts MATCH ?2
             ORDER BY m.timestamp DESC LIMIT ?3"
        };

        let mut stmt = conn.prepare_cached(sql).map_err(|e| format!("prepare fts: {e}"))?;
        let mapper = |row: &rusqlite::Row<'_>| {
            Ok(CachedMessage {
                id: row.get(0)?,
                user_id: row.get(1)?,
                channel_id: row.get(2)?,
                author_id: row.get(3)?,
                content: row.get(4)?,
                timestamp: row.get(5)?,
                time_label: row.get(6)?,
                date_label: row.get(7)?,
                is_pinned: row.get::<_, i32>(8)? != 0,
                is_edited: row.get::<_, i32>(9)? != 0,
                has_mention: row.get::<_, i32>(10)? != 0,
                reply_json: row.get(11)?,
                reactions_json: row.get(12)?,
                code_block_json: row.get(13)?,
            })
        };

        if let Some(ch) = channel_id {
            let rows = stmt
                .query_map(params![uid, ch, cleaned, safe_limit], mapper)
                .map_err(|e| format!("query fts: {e}"))?;
            for r in rows {
                out.push(r.map_err(|e| format!("row: {e}"))?);
            }
        } else {
            let rows = stmt
                .query_map(params![uid, cleaned, safe_limit], mapper)
                .map_err(|e| format!("query fts: {e}"))?;
            for r in rows {
                out.push(r.map_err(|e| format!("row: {e}"))?);
            }
        }
        Ok(out)
    }

    pub fn delete_message(&self, id: &str, user_id: Option<&str>) -> Result<usize, String> {
        let mut conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let tx = conn.transaction().map_err(|e| format!("tx begin: {e}"))?;
        let deleted = if let Some(uid) = user_id.map(str::trim).filter(|s| !s.is_empty()) {
            tx.execute("DELETE FROM messages WHERE id = ?1 AND user_id = ?2", params![id, uid])
                .map_err(|e| format!("delete message: {e}"))?
        } else {
            tx.execute("DELETE FROM messages WHERE id = ?1", params![id])
                .map_err(|e| format!("delete message: {e}"))?
        };
        if deleted > 0 {
            tx.execute("DELETE FROM messages_fts WHERE id = ?1", params![id])
                .map_err(|e| format!("delete message fts: {e}"))?;
        }
        tx.commit().map_err(|e| format!("tx commit: {e}"))?;
        Ok(deleted)
    }

    pub fn stats(&self) -> Result<CacheStats, String> {
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM messages", [], |r| r.get(0))
            .unwrap_or(0);
        let bcount: i64 = conn
            .query_row("SELECT COUNT(*) FROM bookmarks", [], |r| r.get(0))
            .unwrap_or(0);
        let bytes = std::fs::metadata(&self.path).map(|m| m.len()).unwrap_or(0);
        Ok(CacheStats {
            message_count: count,
            bookmark_count: bcount,
            db_size_bytes: bytes,
            db_path: self.path.to_string_lossy().into_owned(),
        })
    }

    pub fn upsert_bookmark(&self, row: BookmarkRow) -> Result<(), String> {
        let uid = row.user_id.trim();
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        conn.execute(
            "INSERT INTO bookmarks (id, user_id, message_id, channel_id, note_text, snippet, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                user_id=excluded.user_id,
                note_text=excluded.note_text,
                snippet=excluded.snippet
             WHERE bookmarks.user_id = excluded.user_id OR bookmarks.user_id = ''",
            params![row.id, uid, row.message_id, row.channel_id, row.note_text, row.snippet, row.created_at],
        )
        .map_err(|e| format!("upsert bookmark: {e}"))?;
        Ok(())
    }

    pub fn list_bookmarks(&self, user_id: Option<&str>) -> Result<Vec<BookmarkRow>, String> {
        let uid = normalize_user_id(user_id);
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let mut stmt = conn
            .prepare_cached(
                "SELECT id, user_id, message_id, channel_id, note_text, snippet, created_at
                 FROM bookmarks WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 200",
            )
            .map_err(|e| format!("prepare bookmarks: {e}"))?;
        let rows = stmt
            .query_map(params![uid], |r| {
                Ok(BookmarkRow {
                    id: r.get(0)?,
                    user_id: r.get(1)?,
                    message_id: r.get(2)?,
                    channel_id: r.get(3)?,
                    note_text: r.get(4)?,
                    snippet: r.get(5)?,
                    created_at: r.get(6)?,
                })
            })
            .map_err(|e| format!("query bookmarks: {e}"))?;
        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| format!("bookmark row: {e}"))?);
        }
        Ok(out)
    }

    pub fn delete_bookmark(&self, id: &str, user_id: Option<&str>) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        if let Some(uid) = user_id.map(str::trim).filter(|s| !s.is_empty()) {
            conn.execute("DELETE FROM bookmarks WHERE id = ?1 AND user_id = ?2", params![id, uid])
                .map_err(|e| format!("delete bookmark: {e}"))?;
        } else {
            conn.execute("DELETE FROM bookmarks WHERE id = ?1", params![id])
                .map_err(|e| format!("delete bookmark: {e}"))?;
        }
        Ok(())
    }

    /// Clears message/channel caches while preserving bookmarks.
    #[allow(dead_code)]
    pub fn clear(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        conn.execute_batch(
            "DELETE FROM messages;
             DELETE FROM messages_fts;
             DELETE FROM sync_cursors;
             DELETE FROM read_states;
             DELETE FROM cached_profiles;
             DELETE FROM cached_channels;
             VACUUM;",
        )
        .map_err(|e| format!("clear cache: {e}"))?;
        Ok(())
    }

    // === Offline Smart Outbox (strictly parameterized SQL, FIFO + idempotency key) ===
    pub fn enqueue_outbox(&self, row: OutboxRow) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        conn.execute(
            "INSERT OR IGNORE INTO offline_outbox (idempotency_key, user_id, channel_id, content, created_at, retry_count)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                row.idempotency_key,
                normalize_user_id(Some(&row.user_id)),
                row.channel_id,
                row.content,
                row.created_at,
                row.retry_count
            ],
        )
        .map_err(|e| format!("enqueue outbox: {e}"))?;
        Ok(())
    }

    pub fn list_outbox(&self, user_id: Option<&str>) -> Result<Vec<OutboxRow>, String> {
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let uid = normalize_user_id(user_id);
        let mut stmt = conn
            .prepare(
                "SELECT idempotency_key, user_id, channel_id, content, created_at, retry_count
                 FROM offline_outbox
                 WHERE (?1 = '' OR user_id = ?1)
                 ORDER BY created_at ASC",
            )
            .map_err(|e| format!("prepare list_outbox: {e}"))?;
        let rows = stmt
            .query_map(params![uid], |r| {
                Ok(OutboxRow {
                    idempotency_key: r.get(0)?,
                    user_id: r.get(1)?,
                    channel_id: r.get(2)?,
                    content: r.get(3)?,
                    created_at: r.get(4)?,
                    retry_count: r.get(5)?,
                })
            })
            .map_err(|e| format!("query list_outbox: {e}"))?;
        let mut out = Vec::new();
        for item in rows {
            out.push(item.map_err(|e| format!("read outbox row: {e}"))?);
        }
        Ok(out)
    }

    pub fn update_outbox_content(&self, key: &str, content: &str, user_id: Option<&str>) -> Result<usize, String> {
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let uid = normalize_user_id(user_id);
        conn.execute(
            "UPDATE offline_outbox SET content = ?1 WHERE idempotency_key = ?2 AND (?3 = '' OR user_id = ?3)",
            params![content, key, uid],
        )
        .map_err(|e| format!("update outbox: {e}"))
    }

    pub fn remove_outbox(&self, key: &str, user_id: Option<&str>) -> Result<usize, String> {
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        let uid = normalize_user_id(user_id);
        conn.execute(
            "DELETE FROM offline_outbox WHERE idempotency_key = ?1 AND (?2 = '' OR user_id = ?2)",
            params![key, uid],
        )
        .map_err(|e| format!("remove outbox: {e}"))
    }

    /// Full wipe of all locally cached user rows (used safely on logout).
    pub fn clear_all(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "db lock poisoned".to_string())?;
        conn.execute_batch(
            "DELETE FROM messages;
             DELETE FROM messages_fts;
             DELETE FROM sync_cursors;
             DELETE FROM bookmarks;
             DELETE FROM read_states;
             DELETE FROM cached_profiles;
             DELETE FROM cached_channels;
             DELETE FROM offline_outbox;
             VACUUM;",
        )
        .map_err(|e| format!("clear all local caches: {e}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQ: AtomicU64 = AtomicU64::new(0);

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(label: &str) -> Self {
            let n = TEST_SEQ.fetch_add(1, Ordering::Relaxed);
            let dir = std::env::temp_dir().join(format!(
                "litecord_db_test_{}_{}_{}",
                label,
                std::process::id(),
                n
            ));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn msg(id: &str, user_id: &str, ch: &str, content: &str, ts: i64) -> CachedMessage {
        CachedMessage {
            id: id.to_string(),
            user_id: user_id.to_string(),
            channel_id: ch.to_string(),
            author_id: "u1".to_string(),
            content: content.to_string(),
            timestamp: ts,
            time_label: "12:00".to_string(),
            date_label: "Today".to_string(),
            is_pinned: false,
            is_edited: false,
            has_mention: false,
            reply_json: None,
            reactions_json: None,
            code_block_json: None,
        }
    }

    #[test]
    fn message_upsert_update_query_delete_and_clear() {
        let tmp = TempDir::new("msgs");
        let db = LocalDb::open(tmp.0.clone()).expect("open db");

        assert_eq!(db.upsert_messages(vec![]).unwrap(), 0);

        let inserted = db
            .upsert_messages(vec![
                msg("m1", "", "ch1", "hello world", 100),
                msg("m2", "", "ch1", "second message", 200),
                msg("m3", "", "ch1", "third message", 300),
                msg("m4", "", "ch2", "other channel", 400),
            ])
            .expect("upsert");
        assert_eq!(inserted, 4);

        // Update existing message via conflict clause
        let mut edited = msg("m2", "", "ch1", "second message edited", 200);
        edited.is_edited = true;
        edited.is_pinned = true;
        edited.reactions_json = Some(r#"[{"emoji":"🔥","count":1}]"#.to_string());
        db.upsert_messages(vec![edited]).expect("update m2");

        // Returns chronological order with pagination
        let latest = db.get_messages("ch1", None, 2, None).expect("get latest");
        assert_eq!(latest.len(), 2);
        assert_eq!(latest[0].id, "m2");
        assert_eq!(latest[0].content, "second message edited");
        assert!(latest[0].is_edited);
        assert!(latest[0].is_pinned);
        assert_eq!(latest[1].id, "m3");

        let older = db.get_messages("ch1", Some(200), 10, None).expect("get older");
        assert_eq!(older.len(), 1);
        assert_eq!(older[0].id, "m1");

        // delete_message removes from both messages and FTS
        assert_eq!(db.delete_message("m1", None).expect("delete m1"), 1);
        assert!(db.get_messages("ch1", Some(200), 10, None).unwrap().is_empty());
        assert!(db.search_fts(None, "hello", 10, None).unwrap().is_empty());

        let stats_before = db.stats().expect("stats");
        assert_eq!(stats_before.message_count, 3);
        assert!(stats_before.db_size_bytes > 0);

        db.clear().expect("clear");
        let stats_after = db.stats().expect("stats after clear");
        assert_eq!(stats_after.message_count, 0);
        assert!(db.get_messages("ch1", None, 50, None).unwrap().is_empty());
        assert!(db.search_fts(None, "second", 10, None).unwrap().is_empty());
    }

    #[test]
    fn fts_search_scopes_channels_updates_and_handles_special_queries() {
        let tmp = TempDir::new("fts");
        let db = LocalDb::open(tmp.0.clone()).expect("open db");

        db.upsert_messages(vec![
            msg("m1", "alice", "ch1", "Deploying LiteCord release build", 10),
            msg("m2", "alice", "ch2", "Deploying staging cluster", 20),
            msg("m3", "alice", "ch1", "Quiet evening chat", 30),
        ])
        .expect("upsert");

        // Empty / quote-only queries return empty without SQL error
        assert!(db.search_fts(None, "   ", 10, Some("alice")).unwrap().is_empty());
        assert!(db.search_fts(None, "\"\"\"", 10, Some("alice")).unwrap().is_empty());

        // Scoped search hits only matching channel for that user
        let ch1_hits = db.search_fts(Some("ch1"), "deploy", 10, Some("alice")).expect("fts ch1");
        assert_eq!(ch1_hits.len(), 1);
        assert_eq!(ch1_hits[0].id, "m1");

        // Global search returns newest first
        let all_hits = db.search_fts(None, "deploy", 10, Some("alice")).expect("fts all");
        assert_eq!(all_hits.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), vec!["m2", "m1"]);

        // Re-upserting m1 replaces FTS token without leaving stale matches
        db.upsert_messages(vec![msg("m1", "alice", "ch1", "Shipped LiteCord v1", 10)]).unwrap();
        assert!(db.search_fts(Some("ch1"), "deploy", 10, Some("alice")).unwrap().is_empty());
        let shipped = db.search_fts(Some("ch1"), "shipped", 10, Some("alice")).unwrap();
        assert_eq!(shipped.len(), 1);
        assert_eq!(shipped[0].id, "m1");
    }

    #[test]
    fn multi_user_isolation_and_clear_all_on_logout() {
        let tmp = TempDir::new("isolation");
        let db = LocalDb::open(tmp.0.clone()).expect("open db");

        db.upsert_messages(vec![
            msg("ma1", "alice", "shared-ch", "alice secret plan", 100),
            msg("mb1", "bob", "shared-ch", "bob secret note", 200),
        ])
        .expect("upsert multi user");

        // Cross-user overwrite attempt must NOT clobber alice's message
        let clobbered = db
            .upsert_messages(vec![msg("ma1", "bob", "shared-ch", "hijacked", 100)])
            .expect("attempted overwrite");
        assert_eq!(clobbered, 0);

        let alice_msgs = db.get_messages("shared-ch", None, 20, Some("alice")).unwrap();
        assert_eq!(alice_msgs.len(), 1);
        assert_eq!(alice_msgs[0].content, "alice secret plan");

        let bob_msgs = db.get_messages("shared-ch", None, 20, Some("bob")).unwrap();
        assert_eq!(bob_msgs.len(), 1);
        assert_eq!(bob_msgs[0].content, "bob secret note");

        // Legacy/empty user_id caller never sees authenticated users' rows
        assert!(db.get_messages("shared-ch", None, 20, None).unwrap().is_empty());
        assert!(db.search_fts(None, "secret", 20, None).unwrap().is_empty());

        // FTS search is strictly isolated per user
        assert_eq!(db.search_fts(None, "secret", 20, Some("alice")).unwrap().len(), 1);
        assert!(db.search_fts(None, "bob", 20, Some("alice")).unwrap().is_empty());

        // Wrong user cannot delete another user's message
        assert_eq!(db.delete_message("ma1", Some("bob")).unwrap(), 0);
        assert_eq!(db.get_messages("shared-ch", None, 20, Some("alice")).unwrap().len(), 1);

        // Bookmarks isolated per user
        db.upsert_bookmark(BookmarkRow {
            id: "ba1".to_string(),
            user_id: "alice".to_string(),
            message_id: Some("ma1".to_string()),
            channel_id: Some("shared-ch".to_string()),
            note_text: "alice private".to_string(),
            snippet: "alice secret".to_string(),
            created_at: 100,
        })
        .unwrap();
        db.upsert_bookmark(BookmarkRow {
            id: "bb1".to_string(),
            user_id: "bob".to_string(),
            message_id: Some("mb1".to_string()),
            channel_id: Some("shared-ch".to_string()),
            note_text: "bob private".to_string(),
            snippet: "bob secret".to_string(),
            created_at: 200,
        })
        .unwrap();
        // Cross-user bookmark delete ignored
        db.delete_bookmark("ba1", Some("bob")).unwrap();
        assert_eq!(db.list_bookmarks(Some("alice")).unwrap().len(), 1);
        assert_eq!(db.list_bookmarks(Some("bob")).unwrap().len(), 1);
        assert!(db.list_bookmarks(None).unwrap().is_empty());

        // clear_all wipes ALL cached tables safely on logout
        db.clear_all().expect("clear_all");
        let stats = db.stats().unwrap();
        assert_eq!(stats.message_count, 0);
        assert_eq!(stats.bookmark_count, 0);
        assert!(db.list_bookmarks(Some("alice")).unwrap().is_empty());
        assert!(db.search_fts(None, "secret", 20, Some("alice")).unwrap().is_empty());
    }

    #[test]
    fn migrates_legacy_db_without_user_id_columns_idempotently() {
        let tmp = TempDir::new("legacy");
        let path = tmp.0.join("cache.db");
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "CREATE TABLE messages (
                    id TEXT PRIMARY KEY,
                    channel_id TEXT NOT NULL,
                    author_id TEXT NOT NULL,
                    content TEXT NOT NULL,
                    timestamp INTEGER NOT NULL,
                    time_label TEXT NOT NULL,
                    date_label TEXT NOT NULL,
                    is_pinned INTEGER NOT NULL DEFAULT 0,
                    is_edited INTEGER NOT NULL DEFAULT 0,
                    has_mention INTEGER NOT NULL DEFAULT 0,
                    reply_json TEXT,
                    reactions_json TEXT,
                    code_block_json TEXT
                );
                CREATE TABLE bookmarks (
                    id TEXT PRIMARY KEY,
                    message_id TEXT,
                    channel_id TEXT,
                    note_text TEXT NOT NULL DEFAULT '',
                    snippet TEXT NOT NULL DEFAULT '',
                    created_at INTEGER NOT NULL
                );
                INSERT INTO messages (id, channel_id, author_id, content, timestamp, time_label, date_label)
                VALUES ('old1', 'ch1', 'u1', 'legacy msg', 1, '10:00', 'Today');
                INSERT INTO bookmarks (id, message_id, channel_id, note_text, snippet, created_at)
                VALUES ('oldb1', 'old1', 'ch1', 'legacy note', 'legacy msg', 1);",
            )
            .unwrap();
        }

        // Open twice to verify ALTER TABLE guard is idempotent
        let db1 = LocalDb::open(tmp.0.clone()).expect("first open");
        assert_eq!(db1.get_messages("ch1", None, 10, None).unwrap().len(), 1);
        assert_eq!(db1.get_messages("ch1", None, 10, Some("alice")).unwrap().len(), 0);
        assert_eq!(db1.list_bookmarks(None).unwrap().len(), 1);
        drop(db1);

        let db2 = LocalDb::open(tmp.0.clone()).expect("second open");
        assert_eq!(db2.get_messages("ch1", None, 10, None).unwrap().len(), 1);
    }

    #[test]
    fn bookmark_crud_and_clear_preserves_bookmarks() {
        let tmp = TempDir::new("bookmarks");
        let db = LocalDb::open(tmp.0.clone()).expect("open db");

        db.upsert_bookmark(BookmarkRow {
            id: "b1".to_string(),
            user_id: String::new(),
            message_id: Some("m1".to_string()),
            channel_id: Some("ch1".to_string()),
            note_text: "initial note".to_string(),
            snippet: "hello".to_string(),
            created_at: 100,
        })
        .expect("insert b1");
        db.upsert_bookmark(BookmarkRow {
            id: "b2".to_string(),
            user_id: String::new(),
            message_id: None,
            channel_id: None,
            note_text: "standalone".to_string(),
            snippet: "later".to_string(),
            created_at: 200,
        })
        .expect("insert b2");

        // Conflict update changes note_text and snippet
        db.upsert_bookmark(BookmarkRow {
            id: "b1".to_string(),
            user_id: String::new(),
            message_id: Some("m1".to_string()),
            channel_id: Some("ch1".to_string()),
            note_text: "updated note".to_string(),
            snippet: "hello updated".to_string(),
            created_at: 100,
        })
        .expect("update b1");

        let list = db.list_bookmarks(None).expect("list");
        assert_eq!(list.len(), 2);
        assert_eq!(list[0].id, "b2");
        assert_eq!(list[1].id, "b1");
        assert_eq!(list[1].note_text, "updated note");
        assert_eq!(list[1].snippet, "hello updated");
        assert_eq!(db.stats().unwrap().bookmark_count, 2);

        // Clearing message cache preserves user bookmarks
        db.clear().expect("clear");
        assert_eq!(db.stats().unwrap().bookmark_count, 2);

        db.delete_bookmark("b1", None).expect("delete b1");
        let after_del = db.list_bookmarks(None).unwrap();
        assert_eq!(after_del.len(), 1);
        assert_eq!(after_del[0].id, "b2");
    }

    #[test]
    fn offline_outbox_fifo_and_idempotency() {
        let tmp = TempDir::new("outbox");
        let db = LocalDb::open(tmp.0.clone()).expect("open db");

        db.enqueue_outbox(OutboxRow {
            idempotency_key: "k1".to_string(),
            user_id: "u1".to_string(),
            channel_id: "c1".to_string(),
            content: "first".to_string(),
            created_at: 100,
            retry_count: 0,
        })
        .unwrap();
        // Duplicate idempotency key must be ignored
        db.enqueue_outbox(OutboxRow {
            idempotency_key: "k1".to_string(),
            user_id: "u1".to_string(),
            channel_id: "c1".to_string(),
            content: "duplicate".to_string(),
            created_at: 101,
            retry_count: 0,
        })
        .unwrap();
        db.enqueue_outbox(OutboxRow {
            idempotency_key: "k2".to_string(),
            user_id: "u1".to_string(),
            channel_id: "c1".to_string(),
            content: "second".to_string(),
            created_at: 200,
            retry_count: 0,
        })
        .unwrap();

        let items = db.list_outbox(Some("u1")).unwrap();
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].content, "first");
        assert_eq!(items[1].content, "second");

        assert_eq!(db.update_outbox_content("k1", "first edited", Some("u1")).unwrap(), 1);
        assert_eq!(db.list_outbox(Some("u1")).unwrap()[0].content, "first edited");
        assert_eq!(db.list_outbox(Some("u2")).unwrap().len(), 0);
        assert_eq!(db.remove_outbox("k1", Some("u1")).unwrap(), 1);
        assert_eq!(db.list_outbox(Some("u1")).unwrap().len(), 1);
    }
}
