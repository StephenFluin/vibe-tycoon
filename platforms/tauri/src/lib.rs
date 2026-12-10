// The Tauri shell: one window around the built web game. The OS webview does the rendering,
// so the whole app is a few megabytes instead of a bundled browser.
use tauri::webview::{PermissionKind, PermissionResponse};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Mouse-look asks for pointer lock. WebKitGTK (Linux) passes the request to the shell, and
        // it is the game's own canvas asking, so say yes. Everything else keeps its default.
        // (WebView2 on Windows grants it by itself; WKWebView on macOS has no such request, which
        // is what the soft lock in src/app/platform/cursor.ts is for.)
        .on_permission_request(|_, kind| match kind {
            PermissionKind::PointerLock => PermissionResponse::Allow,
            _ => PermissionResponse::Default,
        })
        .run(tauri::generate_context!())
        .expect("error while running Vibe Tycoon");
}
