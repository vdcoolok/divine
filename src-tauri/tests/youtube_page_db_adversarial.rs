use divine_core::db::Database;
use divine_core::models::{Playlist, Track, TrackSource};
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

fn temp_db(name: &str) -> (Database, PathBuf) {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let path = std::env::temp_dir().join(format!(
        "divine-ytpage-{name}-{}-{stamp}.sqlite",
        std::process::id()
    ));
    (Database::open_at(path.clone()).expect("open db"), path)
}

fn cleanup(path: &PathBuf) {
    let _ = std::fs::remove_file(path);
    for suffix in ["-wal", "-shm"] {
        let mut extra = path.as_os_str().to_os_string();
        extra.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(extra));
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

fn playlist(id: &str) -> Playlist {
    Playlist {
        id: id.to_string(),
        name: "YouTube Playlist".to_string(),
        description: None,
        thumbnail: None,
        track_count: 0,
        source: TrackSource::YouTube,
        owner: "YouTube".to_string(),
    }
}

fn ids(tracks: &[Track]) -> Vec<&str> {
    tracks.iter().map(|t| t.id.as_str()).collect()
}

#[test]
fn append_dedupes_duplicate_provider_ids_and_is_idempotent() {
    let (db, path) = temp_db("append-dedupe");
    let pid = "youtube:PLdedupe";
    db.insert_playlist(&playlist(pid)).expect("insert playlist");

    let first = vec![yt_track("youtube:aaa", "A"), yt_track("youtube:bbb", "B")];
    let added = db.append_playlist_tracks(pid, &first).expect("append first");
    assert_eq!(added, vec!["youtube:aaa", "youtube:bbb"]);
    assert_eq!(db.playlist_track_count(pid).expect("count"), 2);
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 2);

    let replay = db.append_playlist_tracks(pid, &first).expect("append replay");
    assert!(replay.is_empty());
    assert_eq!(db.playlist_track_count(pid).expect("count"), 2);
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 2);

    let batch = vec![
        yt_track("youtube:ccc", "C"),
        yt_track("youtube:ccc", "C duplicate"),
        yt_track("youtube:aaa", "A replay"),
    ];
    let added = db.append_playlist_tracks(pid, &batch).expect("append batch");
    assert_eq!(added, vec!["youtube:ccc"]);
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 3);

    let mut local = local_track("local:track-1", "Local");
    local.source = TrackSource::Local;
    let added = db.append_playlist_tracks(pid, &[local]).expect("append local");
    assert_eq!(added, vec!["local:track-1"]);
    assert_eq!(db.playlist_track_count(pid).expect("count"), 4);
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 3);

    cleanup(&path);
}

#[test]
fn append_dedupes_by_id_only_not_title_and_artist() {
    let (db, path) = temp_db("append-title");
    let pid = "youtube:PLtitles";
    db.insert_playlist(&playlist(pid)).expect("insert playlist");

    let tracks = vec![
        yt_track("youtube:one", "Same Song"),
        yt_track("youtube:two", "Same Song"),
    ];
    let added = db.append_playlist_tracks(pid, &tracks).expect("append");
    assert_eq!(added, vec!["youtube:one", "youtube:two"]);
    assert_eq!(db.playlist_track_count(pid).expect("count"), 2);

    cleanup(&path);
}

#[test]
fn clear_provider_tracks_preserves_local_and_sort_orders_provider_first() {
    let (db, path) = temp_db("clear-sort");
    let pid = "youtube:PLclear";
    db.insert_playlist(&playlist(pid)).expect("insert playlist");

    db.append_playlist_tracks(
        pid,
        &[yt_track("youtube:p1", "P1"), yt_track("youtube:p2", "P2")],
    )
    .expect("append provider");
    db.append_playlist_tracks(pid, &[local_track("local:l1", "L1")])
        .expect("append local");

    db.clear_playlist_provider_tracks(pid).expect("clear provider");
    assert_eq!(ids(&db.get_playlist_tracks(pid).expect("tracks")), vec!["local:l1"]);
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 0);
    assert_eq!(db.playlist_track_count(pid).expect("count"), 1);

    db.append_playlist_tracks(
        pid,
        &[yt_track("youtube:p3", "P3"), yt_track("youtube:p4", "P4")],
    )
    .expect("append provider again");
    let raw_tracks = db.get_playlist_tracks(pid).expect("tracks");
    assert_eq!(
        ids(&raw_tracks),
        vec!["local:l1", "youtube:p3", "youtube:p4"]
    );

    db.sort_playlist_provider_before_local(pid).expect("sort");
    let sorted_tracks = db.get_playlist_tracks(pid).expect("tracks");
    assert_eq!(
        ids(&sorted_tracks),
        vec!["youtube:p3", "youtube:p4", "local:l1"]
    );

    db.sort_playlist_provider_before_local(pid).expect("sort idempotent");
    let resorted_tracks = db.get_playlist_tracks(pid).expect("tracks");
    assert_eq!(
        ids(&resorted_tracks),
        vec!["youtube:p3", "youtube:p4", "local:l1"]
    );

    cleanup(&path);
}

#[test]
fn range_queries_handle_empty_offsets_and_large_boundaries() {
    let (db, path) = temp_db("range");
    let pid = "youtube:PLrange";
    db.insert_playlist(&playlist(pid)).expect("insert playlist");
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
        ids(&db.get_playlist_tracks_range(pid, 0, 2).expect("range")),
        vec!["youtube:r1", "youtube:r2"]
    );
    assert_eq!(
        ids(&db.get_playlist_tracks_range(pid, 1, 300).expect("range")),
        vec!["youtube:r2", "youtube:r3"]
    );
    assert!(db.get_playlist_tracks_range(pid, 3, 10).expect("range").is_empty());
    assert!(db.get_playlist_tracks_range(pid, 0, 0).expect("range").is_empty());
    assert!(
        db.get_playlist_tracks_range(pid, u32::MAX, 1)
            .expect("large offset")
            .is_empty()
    );

    cleanup(&path);
}

#[test]
fn video_playlist_key_survives_repeated_append_and_refresh_cycle() {
    let (db, path) = temp_db("video-refresh");
    let pid = "youtube:video:abc123";
    db.insert_playlist(&playlist(pid)).expect("insert playlist");

    let track = yt_track("youtube:abc123", "Video Title");
    let added = db.append_playlist_tracks(pid, &[track.clone()]).expect("first");
    assert_eq!(added, vec!["youtube:abc123"]);
    let added = db.append_playlist_tracks(pid, &[track.clone()]).expect("repeat offset0");
    assert!(added.is_empty());
    assert_eq!(db.playlist_track_count(pid).expect("count"), 1);
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 1);

    db.clear_playlist_provider_tracks(pid).expect("refresh clear");
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 0);
    assert_eq!(db.playlist_track_count(pid).expect("count"), 0);

    let added = db.append_playlist_tracks(pid, &[track]).expect("refetch");
    assert_eq!(added, vec!["youtube:abc123"]);
    assert_eq!(db.playlist_provider_track_count(pid).expect("provider count"), 1);

    cleanup(&path);
}
