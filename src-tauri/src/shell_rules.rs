//! shell_rules — pure navigation rules for the Tauri shell.
//!
//! Port of `electron/shell-rules.js`. No Tauri import, no fs.
//! `src/main.rs` supplies only the Tauri calls; this module only decides
//! what a URL is.

pub const APP_PORT: u16 = 4600;

/// The app's own URL for a port.
pub fn app_url(port: u16) -> String {
    format!("http://127.0.0.1:{port}/")
}

/// True only for http://127.0.0.1:<port>/... — the app's own origin.
pub fn is_app_url(url: &str, port: u16) -> bool {
    let Ok(parsed) = url::Url::parse(url) else {
        return false;
    };
    parsed.scheme() == "http"
        && parsed.host_str() == Some("127.0.0.1")
        && parsed.port() == Some(port)
}

/// What the shell does with a URL: allow it, open it in the default
/// browser, or deny it.
#[derive(Debug, PartialEq, Eq)]
pub enum NavigationAction {
    Allow,
    External,
    Deny,
}

/// 'allow' for the app origin and its blob: URLs, 'external' for other http/https URLs,
/// 'deny' for everything else.
pub fn navigation_action(url: &str, port: u16) -> NavigationAction {
    // Manuscript export downloads a blob: URL that the app page made. WebKitGTK
    // and WebView2 ask this rule before they start the download.
    if is_app_url(url.strip_prefix("blob:").unwrap_or(url), port) {
        return NavigationAction::Allow;
    }
    if url.is_empty() {
        return NavigationAction::Deny;
    }
    match url::Url::parse(url) {
        Ok(parsed) if parsed.scheme() == "http" || parsed.scheme() == "https" => {
            NavigationAction::External
        }
        _ => NavigationAction::Deny,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_rw_1_app_url_accepts_the_app_origin() {
        assert_eq!(APP_PORT, 4600);
        assert_eq!(app_url(APP_PORT), "http://127.0.0.1:4600/");
        assert!(is_app_url("http://127.0.0.1:4600/", APP_PORT));
        assert!(is_app_url("http://127.0.0.1:4600/api/version", APP_PORT));
    }

    #[test]
    fn a_rw_1_app_url_rejects_look_alikes_and_non_app_urls() {
        assert!(!is_app_url("http://localhost:4600/", APP_PORT));
        assert!(!is_app_url("http://127.0.0.1:4599/", APP_PORT));
        assert!(!is_app_url("https://127.0.0.1:4600/", APP_PORT));
        assert!(!is_app_url("http://127.0.0.1:4600.evil.test/", APP_PORT));
        assert!(!is_app_url("file:///etc/passwd", APP_PORT));
        assert!(!is_app_url("", APP_PORT));
    }

    #[test]
    fn a_rw_1_navigation_action_allows_externalizes_and_denies() {
        assert_eq!(
            navigation_action("http://127.0.0.1:4600/", APP_PORT),
            NavigationAction::Allow
        );
        assert_eq!(
            navigation_action("https://example.com/", APP_PORT),
            NavigationAction::External
        );
        assert_eq!(
            navigation_action("http://example.com/", APP_PORT),
            NavigationAction::External
        );
        assert_eq!(
            navigation_action("file:///etc/passwd", APP_PORT),
            NavigationAction::Deny
        );
        assert_eq!(
            navigation_action("javascript:alert(1)", APP_PORT),
            NavigationAction::Deny
        );
        assert_eq!(navigation_action("", APP_PORT), NavigationAction::Deny);
    }

    #[test]
    fn a_rw_1_navigation_action_allows_only_the_app_origin_blobs() {
        assert_eq!(
            navigation_action("blob:http://127.0.0.1:4600/3f2a", APP_PORT),
            NavigationAction::Allow
        );
        for url in [
            "blob:https://example.com/3f2a",
            "blob:http://127.0.0.1:4599/3f2a",
            "blob:null/3f2a",
            "blob:file:///etc/passwd",
        ] {
            assert_eq!(navigation_action(url, APP_PORT), NavigationAction::Deny);
        }
    }
}
