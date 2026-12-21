
use serde::Deserialize;
use std::io::BufRead;

#[cfg(target_os = "linux")]
mod linux;
#[cfg(windows)]
mod windows_toast;

#[derive(Deserialize, Debug, Clone)]
pub struct Notice {
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub url: Option<String>,
    #[serde(default)]
    pub tag: Option<String>,
}

pub fn read_notices() -> impl Iterator<Item = Notice> {
    std::io::stdin()
        .lock()
        .lines()
        .map_while(Result::ok)
        .filter(|line| !line.trim().is_empty())
        .filter_map(|line| serde_json::from_str::<Notice>(&line).ok())
}

fn main() {
    let app_id = std::env::args().nth(1).unwrap_or_else(|| "OpenChamber".to_string());
    #[cfg(target_os = "linux")]
    let result = linux::run(&app_id, std::env::args().any(|argument| argument == "--report-clicks"));
    #[cfg(windows)]
    let result = windows_toast::run(&app_id);
    #[cfg(not(any(target_os = "linux", windows)))]
    let result: Result<(), String> = Err("this platform has its own notifier".to_string());
    if let Err(error) = result {
        eprintln!("openchamber-notifier: {error}");
        std::process::exit(1);
    }
}
