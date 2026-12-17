use divine_providers::{Provider, youtube_music::YouTubeMusic};
use divine_core::auth::AuthStore;
use std::sync::Arc;

fn main() {
    let auth = Arc::new(AuthStore::open(std::env::temp_dir().join("divine-probe-auth.json")));
    let yt = YouTubeMusic::new(auth);
    let home = yt.home_page();
    match &home {
        Ok(t) => println!("home ok: {} tracks; first={:?}", t.len(), t.first().map(|x| (&x.title, &x.artist, &x.id, x.duration_ms))),
        Err(e) => println!("home err: {e}"),
    }
    match yt.search("veridis quo daft punk", 5) {
        Ok(t) => { println!("search ok: {} tracks", t.len()); for x in &t { println!("  {} - {} | {} | {}ms | {}", x.title, x.artist, x.album, x.duration_ms, x.id); } }
        Err(e) => println!("search err: {e}"),
    }
    match yt.home_playlists() {
        Ok(p) => { println!("playlists ok: {}", p.len()); for x in p.iter().take(3) { println!("  {} | {} | {} tracks | {}", x.name, x.owner, x.track_count, x.id); } }
        Err(e) => println!("playlists err: {e}"),
    }
    if let Ok(tracks) = &home {
        if let Some(t) = tracks.first() {
            match yt.get_track_url(&t.id) {
                Ok(u) => println!("stream ok: {} -> {}", t.id, &u.chars().take(80).collect::<String>()),
                Err(e) => println!("stream err: {e}"),
            }
        }
    }
}
