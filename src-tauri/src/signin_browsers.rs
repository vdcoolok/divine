use serde::Serialize;
#[cfg(any(target_os = "linux", target_os = "windows"))]
use std::path::{Path, PathBuf};
#[cfg(any(target_os = "linux", target_os = "windows"))]
use std::process::{Command, Stdio};

#[derive(Clone, Debug, Serialize)]
pub struct SignInBrowser {
    pub id: String,
    pub name: String,
    pub family: String,
    pub recommended: bool,
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
#[allow(dead_code)]
struct Candidate {
    id: &'static str,
    name: &'static str,
    family: &'static str,
    linux_commands: &'static [&'static str],
    windows_paths: &'static [&'static str],
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
const CANDIDATES: &[Candidate] = &[
    Candidate {
        id: "firefox",
        name: "Firefox",
        family: "firefox",
        linux_commands: &["firefox", "firefox-esr", "org.mozilla.firefox"],
        windows_paths: &["Mozilla Firefox/firefox.exe"],
    },
    Candidate {
        id: "librewolf",
        name: "LibreWolf",
        family: "firefox",
        linux_commands: &["librewolf", "io.gitlab.librewolf-community"],
        windows_paths: &["LibreWolf/librewolf.exe"],
    },
    Candidate {
        id: "waterfox",
        name: "Waterfox",
        family: "firefox",
        linux_commands: &[
            "waterfox",
            "waterfox-bin",
            "waterfox-g4",
            "waterfox-g5",
            "waterfox-g6",
            "org.waterfoxproject.waterfox",
        ],
        windows_paths: &[
            "Waterfox/waterfox.exe",
            "Waterfox Ltd/Waterfox/waterfox.exe",
        ],
    },
    Candidate {
        id: "zen",
        name: "Zen Browser",
        family: "firefox",
        linux_commands: &["zen", "zen-browser", "zen-twilight", "app.zen_browser.zen"],
        windows_paths: &["Zen Browser/zen.exe"],
    },
    Candidate {
        id: "floorp",
        name: "Floorp",
        family: "firefox",
        linux_commands: &["floorp", "one.ablaze.floorp"],
        windows_paths: &["Floorp/floorp.exe"],
    },
    Candidate {
        id: "mullvad",
        name: "Mullvad Browser",
        family: "firefox",
        linux_commands: &["mullvad-browser", "mullvad-browser-bin", "net.mullvad.MullvadBrowser"],
        windows_paths: &["Mullvad/Mullvad Browser/firefox.exe"],
    },
    Candidate {
        id: "chrome",
        name: "Google Chrome",
        family: "chromium",
        linux_commands: &["google-chrome", "google-chrome-stable"],
        windows_paths: &[
            "Google/Chrome/Application/chrome.exe",
            "Google/Chrome Beta/Application/chrome.exe",
        ],
    },
    Candidate {
        id: "chromium",
        name: "Chromium",
        family: "chromium",
        linux_commands: &["chromium", "chromium-browser"],
        windows_paths: &["Chromium/Application/chrome.exe"],
    },
    Candidate {
        id: "brave",
        name: "Brave",
        family: "chromium",
        linux_commands: &["brave-browser", "brave"],
        windows_paths: &["BraveSoftware/Brave-Browser/Application/brave.exe"],
    },
    Candidate {
        id: "edge",
        name: "Microsoft Edge",
        family: "chromium",
        linux_commands: &["microsoft-edge", "microsoft-edge-stable"],
        windows_paths: &["Microsoft/Edge/Application/msedge.exe"],
    },
    Candidate {
        id: "vivaldi",
        name: "Vivaldi",
        family: "chromium",
        linux_commands: &["vivaldi", "vivaldi-stable"],
        windows_paths: &["Vivaldi/Application/vivaldi.exe"],
    },
    Candidate {
        id: "opera",
        name: "Opera",
        family: "chromium",
        linux_commands: &["opera"],
        windows_paths: &[
            "Programs/Opera/launcher.exe",
            "Programs/Opera/opera.exe",
        ],
    },
];

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn resolve(candidate: &Candidate) -> Option<PathBuf> {
    #[cfg(target_os = "linux")]
    {
        let mut dirs = Vec::new();
        if let Some(path) = std::env::var_os("PATH") {
            dirs.extend(std::env::split_paths(&path));
        }
        if let Some(home) = dirs::home_dir() {
            dirs.push(home.join(".local/share/flatpak/exports/bin"));
            dirs.push(home.join(".local/bin"));
        }
        dirs.push(PathBuf::from("/var/lib/flatpak/exports/bin"));
        dirs.push(PathBuf::from("/snap/bin"));
        for command in candidate.linux_commands {
            for dir in &dirs {
                let path = dir.join(command);
                if path.is_file() {
                    return Some(path);
                }
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        let mut roots = Vec::new();
        for variable in ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "LocalAppData"] {
            if let Some(value) = std::env::var_os(variable) {
                roots.push(PathBuf::from(value));
            }
        }
        for relative in candidate.windows_paths {
            for root in &roots {
                let path = root.join(relative);
                if path.is_file() {
                    return Some(path);
                }
            }
        }
    }
    None
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn installed() -> Vec<(SignInBrowser, PathBuf)> {
    let mut out = Vec::new();
    for candidate in CANDIDATES {
        if let Some(path) = resolve(candidate) {
            out.push((
                SignInBrowser {
                    id: candidate.id.to_string(),
                    name: candidate.name.to_string(),
                    family: candidate.family.to_string(),
                    recommended: candidate.family == "firefox",
                },
                path,
            ));
        }
    }
    out
}

pub fn list_installed() -> Vec<SignInBrowser> {
    #[cfg(any(target_os = "linux", target_os = "windows"))]
    {
        return installed().into_iter().map(|(browser, _)| browser).collect();
    }
    #[cfg(not(any(target_os = "linux", target_os = "windows")))]
    {
        Vec::new()
    }
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
fn spawn_browser(path: &Path, url: &str) -> std::io::Result<()> {
    let mut child = Command::new(path)
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
pub fn open_preferred(url: &str) -> Result<String, String> {
    let browsers = installed();
    if let Some((browser, path)) = browsers
        .iter()
        .find(|(browser, _)| browser.family == "firefox")
    {
        spawn_browser(path, url).map_err(|e| format!("Could not open {}: {e}", browser.name))?;
        return Ok(browser.name.clone());
    }
    open::that_detached(url).map_err(|e| format!("Could not open your browser: {e}"))?;
    Ok("default browser".to_string())
}

#[cfg(any(target_os = "linux", target_os = "windows"))]
pub fn open_browser(id: &str, url: &str) -> Result<String, String> {
    if id == "default" {
        open::that_detached(url).map_err(|e| format!("Could not open your browser: {e}"))?;
        return Ok("default browser".to_string());
    }
    let Some((browser, path)) = installed().into_iter().find(|(browser, _)| browser.id == id) else {
        return Err("That browser is no longer installed. Choose another browser.".to_string());
    };
    spawn_browser(&path, url).map_err(|e| format!("Could not open {}: {e}", browser.name))?;
    Ok(browser.name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(any(target_os = "linux", target_os = "windows"))]
    #[test]
    fn firefox_based_browsers_are_recommended_first() {
        let mut seen_firefox = false;
        for candidate in CANDIDATES {
            if candidate.family == "firefox" {
                seen_firefox = true;
            } else {
                assert!(seen_firefox);
            }
        }
        let mut ids = std::collections::HashSet::new();
        for candidate in CANDIDATES {
            assert!(ids.insert(candidate.id));
        }
    }
}
