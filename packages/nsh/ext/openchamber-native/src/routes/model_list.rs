//! The list of models (`/api/openchamber/models-metadata`), kept once for all windows of the app.
//! Each window runs its own JS, and thousands of models as JS objects cost every one of them many
//! megabytes, of which it shows a few. So the list stays here as text, and a window parses a model
//! when it asks for it (`src/host/shared-models.ts`).
//!
//! What becomes of the server's answer follows `transformModelsDevResponse` of packages/ui
//! (`stores/config/metadata.ts`).

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use nsh_core::prelude::*;
use serde_json::{Map, Value};

use crate::packed::Packed;

/// A window opened later than this after the list was read asks the server again.
const FRESH: Duration = Duration::from_secs(60 * 60);
const TEXTS: [&str; 4] = ["name", "knowledge", "release_date", "last_updated"];
const FLAGS: [&str; 5] = ["tool_call", "reasoning", "temperature", "attachment", "structured_output"];

fn some_text(value: Option<&Value>) -> Option<&str> {
    value.and_then(Value::as_str).filter(|text| !text.is_empty())
}

fn kinds(model: &Map<String, Value>) -> Result<Option<Value>, ()> {
    let Some(modalities) = model.get("modalities").and_then(Value::as_object) else { return Ok(None) };
    let mut kept = Map::new();
    for side in ["input", "output"] {
        match modalities.get(side) {
            None | Some(Value::Null | Value::Bool(false)) => {}
            Some(Value::Array(all)) if all.iter().all(Value::is_string) => {
                kept.insert(side.to_owned(), Value::Array(all.clone()));
            }
            Some(_) => return Err(()),
        }
    }
    Ok(Some(Value::Object(kept)))
}

/// A model as packages/ui keeps it; none for one it leaves out.
fn metadata(provider: &str, key: &str, model: &Map<String, Value>) -> Option<String> {
    let mut kept = Map::new();
    if let Some(kinds) = kinds(model).ok()? {
        kept.insert("modalities".to_owned(), kinds);
    }
    kept.insert("id".to_owned(), some_text(model.get("id")).unwrap_or(key).into());
    kept.insert("providerId".to_owned(), provider.into());
    for name in TEXTS {
        if let Some(value) = model.get(name).filter(|value| value.is_string()) {
            kept.insert(name.to_owned(), value.clone());
        }
    }
    for name in FLAGS {
        if let Some(value) = model.get(name).filter(|value| value.is_boolean()) {
            kept.insert(name.to_owned(), value.clone());
        }
    }
    for name in ["cost", "limit"] {
        if let Some(value) = model.get(name) {
            kept.insert(name.to_owned(), value.clone());
        }
    }
    serde_json::to_string(&kept).ok()
}

/// None when the server's answer is not the list, or a list of no models.
fn read(body: &[u8]) -> Option<Packed> {
    let providers: Map<String, Value> = serde_json::from_slice(body).ok()?;
    let mut all = BTreeMap::new();
    for (name, provider) in &providers {
        let provider_id = some_text(provider.get("id")).unwrap_or(name);
        let Some(models) = provider.get("models").and_then(Value::as_object) else { continue };
        if provider_id.is_empty() {
            continue;
        }
        for (key, model) in models {
            let Some(model) = model.as_object() else { continue };
            let Some(key) = Some(key.as_str()).filter(|key| !key.is_empty()).or_else(|| some_text(model.get("id"))) else { continue };
            if let Some(kept) = metadata(provider_id, key, model) {
                all.insert(format!("{}/{key}", provider_id.to_lowercase()), kept);
            }
        }
    }
    (!all.is_empty()).then(|| Packed::new(all))
}

/// The list of models for one window; its text is shared by all of them.
#[class]
pub struct ModelList(Arc<Packed>);

#[class]
impl ModelList {
    /// `provider/model` of every model.
    pub fn keys(&self) -> Vec<String> {
        self.0.keys()
    }

    /// The JSON of model `key`, a `ModelMetadata` of packages/ui.
    pub fn model(&self, key: String) -> Option<String> {
        self.0.get(&key).map(str::to_owned)
    }

    /// How many models there are.
    pub fn size(&self) -> u32 {
        u32::try_from(self.0.len()).unwrap_or(u32::MAX)
    }
}

struct Read {
    /// The connection it was read on: an address may lead to another server later.
    connection: u64,
    at: Instant,
    models: Arc<Packed>,
}

/// The lists as they were last read, one for each connection.
static LAST: Mutex<Vec<Read>> = Mutex::new(Vec::new());

fn kept(connection: u64) -> Option<Arc<Packed>> {
    LAST.lock().unwrap_or_else(PoisonError::into_inner).iter()
        .find(|read| read.connection == connection && read.at.elapsed() < FRESH)
        .map(|read| read.models.clone())
}

/// The list of models, read from the server once for all windows.
#[module]
pub struct SharedModels;

#[module]
impl SharedModels {
    /// The list of the connected server, which has to be `expected_base` when given. Rejects when there is
    /// no such connection or its answer is not a list.
    pub async fn load(expected_base: Option<String>) -> Result<ModelList, String> {
        let server = crate::sync::hub().ok_or("not connected")?;
        if expected_base.is_some_and(|base| base != server.base) {
            return Err("The native connection changed before the request was sent".into());
        }
        let connection = crate::sync::switch::connection_number();
        if let Some(models) = kept(connection) {
            return Ok(ModelList(models));
        }
        let answer = super::send_route(server, "GET", "/api/openchamber/models-metadata".to_owned(), Vec::new(), None).await?;
        if answer.status != 200 {
            return Err(format!("the server answered {}", answer.status));
        }
        let models = Arc::new(crate::sync::off_thread(move || read(&answer.body)).await?.ok_or("not a list of models")?);
        if connection != crate::sync::switch::connection_number() {
            return Err(crate::sync::switch::MOVED.into());
        }
        let mut last = LAST.lock().unwrap_or_else(PoisonError::into_inner);
        last.retain(|read| read.connection != connection && read.at.elapsed() < FRESH && crate::sync::switch::is_open(read.connection));
        last.push(Read { connection, at: Instant::now(), models: models.clone() });
        Ok(ModelList(models))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn models(list: &Value) -> Option<Packed> {
        read(list.to_string().as_bytes())
    }

    #[test]
    fn a_list_is_kept_for_the_connection_it_was_read_on() {
        let models = Arc::new(models(&serde_json::json!({ "p": { "models": { "a": {} } } })).unwrap());
        LAST.lock().unwrap().push(Read { connection: 4, at: Instant::now(), models });
        assert!(kept(4).is_some() && kept(5).is_none());
        LAST.lock().unwrap().clear();
    }

    #[test]
    fn leaves_out_what_packages_ui_leaves_out() {
        let kept = models(&serde_json::json!({
            "First": { "id": "OpenAI", "models": {
                "a": { "id": "other", "name": "A", "cost": null, "limit": { "context": 5 }, "tool_call": "yes", "reasoning": false },
                "bad": { "modalities": { "input": [1] } },
                "gone": null,
                "half": { "modalities": { "input": ["text"], "output": null }, "extra": 1 }
            } },
            "Second": { "models": { "x/y": {} } },
            "third": { "id": "third" },
            "fourth": 4
        })).unwrap();
        let list = ModelList(Arc::new(kept));
        assert_eq!(list.keys(), ["openai/a", "openai/half", "second/x/y"]);
        assert_eq!(list.size(), 3);
        let model = |key: &str| serde_json::from_str::<Value>(&list.model(key.to_owned()).unwrap()).unwrap();
        assert_eq!(model("openai/a"), serde_json::json!({
            "id": "other", "providerId": "OpenAI", "name": "A", "cost": null, "limit": { "context": 5 }, "reasoning": false
        }));
        assert_eq!(model("openai/half"), serde_json::json!({ "id": "half", "providerId": "OpenAI", "modalities": { "input": ["text"] } }));
        assert_eq!(model("second/x/y"), serde_json::json!({ "id": "x/y", "providerId": "Second" }));
    }

    #[test]
    fn an_answer_without_models_is_no_list() {
        assert_eq!(models(&serde_json::json!({})), None);
        assert_eq!(models(&serde_json::json!([1])), None);
        assert_eq!(read(b"{"), None);
    }
}
