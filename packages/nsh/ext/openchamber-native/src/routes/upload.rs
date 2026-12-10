use nsh_core::prelude::{HttpRequest, fetch};

use super::{Client, Error, Query, machine_directory, route_path};

#[derive(Debug, serde::Deserialize)]
pub struct UploadReceipt {
    pub success: bool,
    pub path: Option<String>,
}

#[derive(Debug, serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct Refusal {
    reason: Option<String>,
    max_bytes: Option<u64>,
}

impl Client {
    /// Sends file bytes through the hub. The hub owns admission, path
    /// translation, size limits and overwrite behavior.
    pub async fn upload_file(
        &self,
        directory: &str,
        target: &str,
        bytes: Vec<u8>,
        overwrite: bool,
    ) -> Result<UploadReceipt, Error> {
        let (path, node) = upload_path(directory, target, overwrite)?;
        let mut request = HttpRequest::post(format!("{}{path}", self.0.base), bytes)
            .header("Content-Type", "application/octet-stream");
        request.follow_redirects = false;
        if let Some(auth) = self.0.auth_header() {
            request = request.header("Authorization", auth);
        }
        let response = fetch(request).await.map_err(|_| Error::UploadTransport)?;
        if !response.ok() {
            let refusal: Refusal = serde_json::from_slice(&response.body).unwrap_or_default();
            return Err(Error::UploadRefused {
                status: response.status(), reason: refusal.reason, max_bytes: refusal.max_bytes,
            });
        }
        let mut receipt: UploadReceipt = serde_json::from_slice(&response.body)?;
        if let Some(node) = node {
            receipt.path = match receipt.path {
                Some(path) if machine_of(&path)? == Some(node) => Some(path),
                Some(path) if machine_of(&path)?.is_none() => Some(machine_directory(node, &path)?),
                Some(_) => return Err(Error::InvalidMachine),
                None => Some(target.to_owned()),
            };
        } else if receipt.path.is_none() {
            receipt.path = Some(target.to_owned());
        }
        Ok(receipt)
    }
}

fn machine_of(path: &str) -> Result<Option<&str>, Error> {
    if let Some(scope) = path.strip_prefix("/nodes/") {
        let node = scope.split('/').next().ok_or(Error::InvalidMachine)?;
        if node.len() != 12 || !node.bytes().all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte)) {
            return Err(Error::InvalidMachine);
        }
        return Ok(Some(node));
    }
    if path == "/nodes" {
        return Err(Error::InvalidMachine);
    }
    Ok(None)
}

fn upload_path<'a>(directory: &'a str, target: &str, overwrite: bool) -> Result<(String, Option<&'a str>), Error> {
    if directory.is_empty() || target.is_empty() || directory.contains('\\') && directory.replace('\\', "/").starts_with("/nodes/") {
        return Err(Error::InvalidPath);
    }
    let node = machine_of(directory)?;
    if let Some(owner) = machine_of(target)? && Some(owner) != node {
        return Err(Error::InvalidMachine);
    }
    let mut query = Query::default();
    query.push("directory", directory);
    query.push("path", target);
    if overwrite {
        query.push("overwrite", "true");
    }
    Ok((route_path("/api/fs/upload", &[], &query)?, node))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sends_a_binary_upload_with_a_single_hub_scope() {
        let dir = "/nodes/0123456789ab/repo";
        let (path, node) = upload_path(dir, "/nodes/0123456789ab/repo/a & b", true).unwrap();
        assert_eq!(node, Some("0123456789ab"));
        assert_eq!(path, "/api/fs/upload?directory=%2Fnodes%2F0123456789ab%2Frepo&path=%2Fnodes%2F0123456789ab%2Frepo%2Fa%20%26%20b&overwrite=true");
        assert!(upload_path(dir, "/nodes/0123456789ac/repo/file", false).is_err());
        assert!(upload_path("/hub", "/nodes/0123456789ab/repo/file", false).is_err());
    }
}
