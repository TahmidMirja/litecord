use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::time::SystemTime;

pub const MAX_CACHE_BYTES: u64 = 200 * 1024 * 1024; // 200 MB bounded LRU cap

pub struct MediaCache {
    dir: PathBuf,
}

impl MediaCache {
    pub fn open(app_data_dir: PathBuf) -> Result<Self, String> {
        let dir = app_data_dir.join("media_cache");
        std::fs::create_dir_all(&dir).map_err(|e| format!("create media cache: {e}"))?;
        Ok(Self { dir })
    }

    fn key_path(&self, key: &str) -> PathBuf {
        let mut h = Sha256::new();
        h.update(key.as_bytes());
        let hex = format!("{:x}", h.finalize());
        self.dir.join(&hex[..32])
    }

    pub fn put(&self, key: &str, bytes: &[u8]) -> Result<String, String> {
        let p = self.key_path(key);
        std::fs::write(&p, bytes).map_err(|e| format!("write media cache: {e}"))?;
        self.evict_if_over_cap();
        Ok(p.to_string_lossy().into_owned())
    }

    pub fn get(&self, key: &str) -> Result<Option<Vec<u8>>, String> {
        let p = self.key_path(key);
        if !p.exists() {
            return Ok(None);
        }
        std::fs::read(&p).map(Some).map_err(|e| format!("read media cache: {e}"))
    }

    pub fn has(&self, key: &str) -> bool {
        self.key_path(key).exists()
    }

    pub fn remove(&self, key: &str) -> Result<bool, String> {
        let p = self.key_path(key);
        if !p.exists() {
            return Ok(false);
        }
        std::fs::remove_file(&p).map_err(|e| format!("remove media cache: {e}"))?;
        Ok(true)
    }

    pub fn size_bytes(&self) -> u64 {
        std::fs::read_dir(&self.dir)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| e.metadata().ok().map(|m| m.len()))
            .sum()
    }

    pub fn clear(&self) -> Result<u64, String> {
        let before = self.size_bytes();
        if let Ok(entries) = std::fs::read_dir(&self.dir) {
            for e in entries.flatten() {
                let _ = std::fs::remove_file(e.path());
            }
        }
        Ok(before)
    }

    fn evict_if_over_cap(&self) {
        let mut files: Vec<(PathBuf, u64, SystemTime)> = std::fs::read_dir(&self.dir)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let m = e.metadata().ok()?;
                if !m.is_file() {
                    return None;
                }
                Some((e.path(), m.len(), m.modified().unwrap_or(SystemTime::UNIX_EPOCH)))
            })
            .collect();

        let mut total: u64 = files.iter().map(|(_, s, _)| *s).sum();
        if total <= MAX_CACHE_BYTES {
            return;
        }
        files.sort_by_key(|(_, _, t)| *t);
        for (path, size, _) in files {
            if total <= (MAX_CACHE_BYTES * 8) / 10 {
                break;
            }
            if std::fs::remove_file(&path).is_ok() {
                total = total.saturating_sub(size);
            }
        }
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
                "litecord_media_cache_test_{}_{}_{}",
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

    #[test]
    fn put_size_overwrite_and_clear() {
        let tmp = TempDir::new("lifecycle");
        let cache = MediaCache::open(tmp.0.clone()).expect("open cache");
        assert_eq!(cache.size_bytes(), 0);

        let p1 = cache.put("avatar:u1", &[1u8; 128]).expect("put 1");
        let p2 = cache.put("banner:u2", &[2u8; 256]).expect("put 2");
        assert_ne!(p1, p2);
        assert_eq!(cache.size_bytes(), 384);
        assert!(cache.has("avatar:u1"));
        assert!(!cache.has("missing:key"));
        assert_eq!(cache.get("avatar:u1").unwrap().unwrap().len(), 128);
        assert!(cache.get("missing:key").unwrap().is_none());

        // Overwriting an existing key replaces bytes instead of duplicating
        cache.put("avatar:u1", &[3u8; 64]).expect("overwrite");
        assert_eq!(cache.size_bytes(), 320);
        assert_eq!(cache.get("avatar:u1").unwrap().unwrap()[0], 3);

        assert!(cache.remove("banner:u2").unwrap());
        assert!(!cache.has("banner:u2"));
        assert!(!cache.remove("banner:u2").unwrap());
        assert_eq!(cache.size_bytes(), 64);

        let freed = cache.clear().expect("clear");
        assert_eq!(freed, 64);
        assert_eq!(cache.size_bytes(), 0);
    }

    #[test]
    fn path_traversal_keys_stay_strictly_inside_cache_dir() {
        let tmp = TempDir::new("traversal");
        let cache = MediaCache::open(tmp.0.clone()).expect("open cache");
        let cache_dir = cache.dir.canonicalize().unwrap();

        let hostile_keys = [
            "../../../etc/passwd",
            "..\\..\\Windows\\System32\\drivers\\etc\\hosts",
            "/abs/unix/path",
            "C:\\Windows\\Temp\\evil.exe",
            "nested/dir/file.png",
            "key\0with-null",
            ".",
            "..",
            "",
        ];

        for key in hostile_keys {
            let stored = cache.put(key, b"safe").expect("put hostile key");
            let stored_path = PathBuf::from(&stored).canonicalize().unwrap();
            assert_eq!(
                stored_path.parent(),
                Some(cache_dir.as_path()),
                "key {key:?} escaped cache dir: {stored_path:?}"
            );
            let name = stored_path.file_name().unwrap().to_string_lossy();
            assert_eq!(name.len(), 32, "expected 32-char SHA-256 hex filename");
            assert!(
                name.bytes().all(|b| b.is_ascii_hexdigit()),
                "non-hex filename {name:?}"
            );
        }
        assert_eq!(cache.size_bytes(), (hostile_keys.len() as u64) * 4);
    }
}
