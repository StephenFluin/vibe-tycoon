// The Tauri shell: one window around the built web game. The OS webview does the rendering,
// so the whole app is a few megabytes instead of a bundled browser.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Vibe Tycoon");
}
