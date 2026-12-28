use divine_core::db::{Database, PlaylistEdit};
use divine_core::models::{Playlist, Track, TrackSource};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

struct TempDb {
    db: Database,
    path: PathBuf,
}

impl TempDb {
    fn new(name: &str) -> Self {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let path = std::env::temp_dir().join(format!(
            "divine-ytrefresh-{name}-{}-{stamp}.sqlite",
            std::process::id()
        ));
        let db = Database::open_at(path.clone()).expect("open db");
        Self { db, path }
    }
}

impl Drop for TempDb {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
        for suffix in ["-wal", "-shm"] {
            let mut extra = self.path.as_os_str().to_os_string();
            extra.push(suffix);
            let _ = std::fs::remove_file(PathBuf::from(extra));
        }
    }
}

fn yt_track(id: &str, title: &str) -> Track {
    Track {
        id: id.to_string(),
        title: title.to_string(),
        artist: "Channel".to_string(),
        album: String::new(),
        duration_ms: 120_000,
        thumbnail: None,
        color: None,
        source: TrackSource::YouTube,
        stream_url: None,
    }
}

fn local_track(id: &str, title: &str) -> Track {
    Track {
        id: id.to_string(),
        title: title.to_string(),
        artist: "Local Artist".to_string(),
        album: "Local Album".to_string(),
        duration_ms: 90_000,
        thumbnail: None,
        color: None,
        source: TrackSource::Local,
        stream_url: None,
    }
}

fn playlist(id: &str, name: &str, count: u32) -> Playlist {
    Playlist {
        id: id.to_string(),
        name: name.to_string(),
        description: None,
        thumbnail: None,
        track_count: count,
        source: TrackSource::YouTube,
        owner: "YouTube".to_string(),
    }
}

fn ids(tracks: &[Track]) -> Vec<&str> {
    tracks.iter().map(|t| t.id.as_str()).collect()
}

#[test]
fn refresh_clear_then_append_replaces_stale_tail_and_preserves_local_and_edits() {
    let t = TempDb::new("replace-tail");
    let db = &t.db;
    let pid = "youtube:PLrefresh";
    db.insert_playlist(&playlist(pid, "Provider Old", 4))
        .expect("insert playlist");
    db.upsert_playlist_edit(
        pid,
        &PlaylistEdit {
            name: Some("User Edited".to_string()),
            description: Some("User description".to_string()),
            thumbnail: None,
            archived: false,
            deleted: false,
        },
    )
    .expect("upsert edit");

    db.append_playlist_tracks(
        pid,
        &[
            yt_track("youtube:old1", "Old 1"),
            yt_track("youtube:old2", "Old 2"),
            yt_track("youtube:old3", "Old 3"),
            yt_track("youtube:old4", "Old 4"),
        ],
    )
    .expect("old provider rows");
    db.append_playlist_tracks(pid, &[local_track("local:l1", "Local 1")])
        .expect("local row");
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 4);
    assert_eq!(db.playlist_track_count(pid).expect("track count"), 5);

    db.insert_playlist(&playlist(pid, "Provider Fresh", 2))
        .expect("persist fresh metadata");
    db.clear_playlist_provider_tracks(pid)
        .expect("refresh clear");
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 0);
    assert_eq!(
        ids(&db.get_playlist_tracks(pid).expect("after clear")),
        vec!["local:l1"]
    );

    let added = db
        .append_playlist_tracks(
            pid,
            &[
                yt_track("youtube:new1", "New 1"),
                yt_track("youtube:new2", "New 2"),
            ],
        )
        .expect("fresh page");
    assert_eq!(added, vec!["youtube:new1", "youtube:new2"]);
    db.sort_playlist_provider_before_local(pid).expect("sort");

    assert_eq!(
        ids(&db.get_playlist_tracks(pid).expect("rows")),
        vec!["youtube:new1", "youtube:new2", "local:l1"]
    );
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 2);
    assert_eq!(db.playlist_track_count(pid).expect("track count"), 3);
    assert!(db
        .get_playlist_tracks_range(pid, 2, 10)
        .expect("range")
        .iter()
        .all(|track| !track.id.starts_with("youtube:old")));

    let mut got = db.get_playlist(pid).expect("get playlist").expect("exists");
    db.apply_playlist_edit(&mut got).expect("apply edit");
    assert_eq!(got.name, "User Edited");
    assert_eq!(got.description, Some("User description".to_string()));
}

#[test]
fn refresh_with_empty_fresh_page_leaves_local_only_and_zero_provider_rows() {
    let t = TempDb::new("empty-fresh");
    let db = &t.db;
    let pid = "youtube:PLemptyfresh";
    db.insert_playlist(&playlist(pid, "Claimed 7", 7))
        .expect("insert playlist");
    db.append_playlist_tracks(
        pid,
        &[yt_track("youtube:p1", "P1"), yt_track("youtube:p2", "P2")],
    )
    .expect("provider rows");
    db.append_playlist_tracks(pid, &[local_track("local:l1", "L1")])
        .expect("local row");

    db.clear_playlist_provider_tracks(pid)
        .expect("refresh clear");
    let added = db
        .append_playlist_tracks(pid, &[])
        .expect("empty fresh page");
    assert!(added.is_empty());
    db.sort_playlist_provider_before_local(pid).expect("sort");

    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 0);
    assert_eq!(db.playlist_track_count(pid).expect("track count"), 1);
    assert_eq!(
        ids(&db.get_playlist_tracks(pid).expect("rows")),
        vec!["local:l1"]
    );
    assert!(db
        .get_playlist_tracks_range(pid, 1, 300)
        .expect("offset past local")
        .is_empty());
    assert_eq!(
        db.get_playlist(pid).expect("get playlist").expect("exists").track_count,
        7
    );
}

#[test]
fn range_binding_handles_u32_max_offsets_and_limit_300() {
    let t = TempDb::new("range-max");
    let db = &t.db;
    let pid = "youtube:PLrangemax";
    db.insert_playlist(&playlist(pid, "Range", 3))
        .expect("insert playlist");
    db.append_playlist_tracks(
        pid,
        &[
            yt_track("youtube:r1", "R1"),
            yt_track("youtube:r2", "R2"),
            yt_track("youtube:r3", "R3"),
        ],
    )
    .expect("append");

    assert_eq!(
        ids(&db.get_playlist_tracks_range(pid, u32::MAX - 1, 300).expect("max-1")),
        Vec::<&str>::new()
    );
    assert_eq!(
        ids(&db.get_playlist_tracks_range(pid, u32::MAX, 300).expect("max")),
        Vec::<&str>::new()
    );
    assert_eq!(
        ids(&db.get_playlist_tracks_range(pid, 0, 300).expect("limit 300")),
        vec!["youtube:r1", "youtube:r2", "youtube:r3"]
    );
}
