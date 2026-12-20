use crate::read_notices;
use windows::core::HSTRING;
use windows::Data::Xml::Dom::XmlDocument;
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

pub fn run(app_user_model_id: &str) -> Result<(), String> {
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(app_user_model_id))
        .map_err(|error| error.to_string())?;
    for notice in read_notices() {
        let launch = notice.url.as_deref().map(|url| format!(" activationType=\"protocol\" launch=\"{}\"", escape(url))).unwrap_or_default();
        let xml = format!(
            "<toast{launch}><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual></toast>",
            escape(&notice.title),
            escape(&notice.body),
        );
        let document = XmlDocument::new().map_err(|error| error.to_string())?;
        document.LoadXml(&HSTRING::from(xml)).map_err(|error| error.to_string())?;
        let toast = ToastNotification::CreateToastNotification(&document).map_err(|error| error.to_string())?;
        if let Some(tag) = notice.tag.as_deref() {
            let short: String = tag.chars().take(64).collect();
            let _ = toast.SetTag(&HSTRING::from(short));
        }
        notifier.Show(&toast).map_err(|error| error.to_string())?;
    }
    Ok(())
}
