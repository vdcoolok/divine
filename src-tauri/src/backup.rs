//! Local backup export/import: settings without secrets plus listening stats.

use divine_core::db::Database;
use divine_core::settings::{Settings, SettingsState, BACKUP_FORMAT, BACKUP_VERSION};
use serde_json::{json, Value};
use tauri::State;

#[tauri::command]
pub fn export_backup(
    settings: State<'_, SettingsState>,
    db: State<'_, Database>,
) -> Result<Value, String> {
    let snapshot = settings.get();
    let stats = db
        .listening_stats()
        .ok()
        .and_then(|s| serde_json::to_value(s).ok())
        .unwrap_or(Value::Null);
    Ok(json!({
        "format": BACKUP_FORMAT,
        "version": BACKUP_VERSION,
        "app_version": env!("CARGO_PKG_VERSION"),
        "exported_at": divine_core::models::now().to_rfc3339(),
        "settings": snapshot.export_settings(),
        "stats": stats,
    }))
}

#[tauri::command]
pub fn import_backup(
    settings: State<'_, SettingsState>,
    payload: Value,
) -> Result<Settings, String> {
    let obj = payload
        .as_object()
        .ok_or_else(|| "backup must be a JSON object".to_string())?;
    let format = obj
        .get("format")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "backup is missing format".to_string())?;
    if format != BACKUP_FORMAT {
        return Err(format!("unsupported backup format: {format}"));
    }
    let version = obj
        .get("version")
        .and_then(|v| v.as_u64())
        .ok_or_else(|| "backup is missing version".to_string())?;
    if version == 0 || version > BACKUP_VERSION as u64 {
        return Err(format!("unsupported backup version: {version}"));
    }
    let settings_payload = obj
        .get("settings")
        .ok_or_else(|| "backup is missing settings".to_string())?;
    settings.import_into(settings_payload)
}

#[tauri::command]
pub fn export_settings_only(settings: State<'_, SettingsState>) -> Result<Value, String> {
    let snapshot = settings.get();
    Ok(json!({
        "format": BACKUP_FORMAT,
        "version": BACKUP_VERSION,
        "app_version": env!("CARGO_PKG_VERSION"),
        "exported_at": divine_core::models::now().to_rfc3339(),
        "settings": snapshot.export_settings(),
    }))
}

#[tauri::command]
pub fn import_settings_only(
    settings: State<'_, SettingsState>,
    payload: Value,
) -> Result<Settings, String> {
    let settings_payload = payload
        .get("settings")
        .cloned()
        .unwrap_or_else(|| payload.clone());
    settings.import_into(&settings_payload)
}
