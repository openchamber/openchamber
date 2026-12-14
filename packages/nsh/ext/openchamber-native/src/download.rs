use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::Arc;

use nsh_core::prelude::*;

/// One save dialog's destination. Dropping an unfinished download removes
/// its temporary file and leaves any previous destination intact.
#[class]
pub struct DesktopDownload {
    pending: Option<PendingDownload>,
}

struct PendingDownload {
    destination: PathBuf,
    temporary: PathBuf,
    file: Option<Arc<File>>,
    published: bool,
}

impl PendingDownload {
    fn publish(mut self) -> std::io::Result<()> {
        drop(self.file.take());
        fs::rename(&self.temporary, &self.destination)?;
        self.published = true;
        Ok(())
    }
}

impl Drop for PendingDownload {
    fn drop(&mut self) {
        drop(self.file.take());
        if !self.published {
            let _ = fs::remove_file(&self.temporary);
        }
    }
}

impl DesktopDownload {
    #[cfg(not(target_arch = "wasm32"))]
    pub(crate) fn begin(destination: PathBuf) -> Result<Self, String> {
        use ring::rand::{SecureRandom, SystemRandom};

        let mut nonce = [0; 16];
        SystemRandom::new()
            .fill(&mut nonce)
            .map_err(|_| "Could not create a download file name")?;
        let parent = destination
            .parent()
            .filter(|_| destination.is_absolute())
            .ok_or("The Save dialog did not return a local destination")?;
        let temporary = parent.join(format!(
            ".openchamber-{:032x}.download",
            u128::from_le_bytes(nonce)
        ));
        let mut options = File::options();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let file = options
            .open(&temporary)
            .map_err(|error| format!("Could not start saving: {error}"))?;
        Ok(Self {
            pending: Some(PendingDownload {
                destination,
                temporary,
                file: Some(Arc::new(file)),
                published: false,
            }),
        })
    }

    #[cfg(target_arch = "wasm32")]
    pub(crate) fn begin(_destination: PathBuf) -> Result<Self, String> {
        Err("Native download saving is not available".into())
    }

    fn file(&self) -> Result<Arc<File>, String> {
        self.pending
            .as_ref()
            .and_then(|pending| pending.file.clone())
            .ok_or_else(|| "The download is closed".into())
    }
}

#[class]
impl DesktopDownload {
    pub async fn append(this: Instance<Self>, bytes: Vec<u8>) -> Result<(), String> {
        let file = this.with(Self::file)?;
        crate::sync::off_thread(move || (&*file).write_all(&bytes))
            .await?
            .map_err(|error| format!("Could not write the download: {error}"))
    }

    /// Flushes the contents off the engine thread. The app checks runtime
    /// and window cancellation again before the synchronous publish.
    pub async fn sync(this: Instance<Self>) -> Result<(), String> {
        let file = this.with(Self::file)?;
        crate::sync::off_thread(move || file.sync_all())
            .await?
            .map_err(|error| format!("Could not sync the download: {error}"))
    }

    pub fn commit(&mut self) -> Result<(), String> {
        self.pending
            .take()
            .ok_or("The download is closed")?
            .publish()
            .map_err(|error| format!("Could not finish saving: {error}"))
    }

    pub fn cancel(&mut self) {
        drop(self.pending.take());
    }
}

#[cfg(all(test, not(target_arch = "wasm32")))]
mod tests {
    use super::*;

    fn sandbox(name: &str) -> PathBuf {
        let directory = std::env::temp_dir().join(format!(
            "oc-save-{name}-{}-{}",
            std::process::id(),
            nsh_core::time::unix_ms()
        ));
        fs::create_dir(&directory).unwrap();
        directory
    }

    #[test]
    fn staged_bytes_replace_the_destination_only_at_commit() {
        let directory = sandbox("commit");
        let destination = directory.join("destination");
        fs::write(&destination, b"old").unwrap();
        let mut download = DesktopDownload::begin(destination.clone()).unwrap();
        let file = download.file().unwrap();
        (&*file).write_all(&[0, 128, 255]).unwrap();
        file.sync_all().unwrap();
        drop(file);
        assert_eq!(fs::read(&destination).unwrap(), b"old");
        download.commit().unwrap();
        assert_eq!(fs::read(&destination).unwrap(), [0, 128, 255]);
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }

    #[test]
    fn cancel_and_failed_publish_remove_the_partial_file() {
        let directory = sandbox("cancel");
        let destination = directory.join("destination");
        let mut download = DesktopDownload::begin(destination.clone()).unwrap();
        (&*download.file().unwrap()).write_all(b"partial").unwrap();
        download.cancel();
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 0);

        let mut download = DesktopDownload::begin(destination.clone()).unwrap();
        fs::create_dir(&destination).unwrap();
        assert!(download.commit().is_err());
        assert!(destination.is_dir());
        assert_eq!(fs::read_dir(&directory).unwrap().count(), 1);
        fs::remove_dir_all(directory).unwrap();
    }
}
