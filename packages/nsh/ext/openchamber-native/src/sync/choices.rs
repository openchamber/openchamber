//! The agents and models a prompt can go out with, read from the server for a
//! directory, and the model a picker names turned into opencode-kit's.

use nsh_core::prelude::*;
use opencode_kit::model::ModelRef;
use serde_json::Value;

/// A primary agent the composer can pick.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct AgentChoice {
    /// The agent's name, as a prompt names it.
    pub name: String,
    /// What it is for, when the server says.
    pub description: Option<String>,
}

/// A model the composer can pick.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct ModelChoice {
    /// The provider's id.
    pub provider: String,
    /// The model's id within its provider.
    pub model: String,
    /// The model's display name.
    pub name: String,
    /// Its effort variants, empty when it has none.
    pub variants: Vec<String>,
}

/// What `Data.choices` read for a directory.
#[derive(Clone, Debug, Default, PartialEq, JsObject)]
pub struct Choices {
    /// Primary agents, as the server lists them.
    pub agents: Vec<AgentChoice>,
    /// Enabled models, grouped by provider in the server's order.
    pub models: Vec<ModelChoice>,
}

fn items(response: &Value) -> &[Value] {
    response.get("data").unwrap_or(response).as_array().map(Vec::as_slice).unwrap_or_default()
}

fn text(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).filter(|text| !text.is_empty()).map(str::to_owned)
}

pub(super) fn agents(response: &Value) -> Vec<AgentChoice> {
    items(response)
        .iter()
        .filter(|item| !item.get("hidden").and_then(Value::as_bool).unwrap_or(false))
        .filter(|item| item.get("mode").and_then(Value::as_str) != Some("subagent"))
        .filter_map(|item| {
            Some(AgentChoice {
                name: text(item, "name").or_else(|| text(item, "id"))?,
                description: text(item, "description"),
            })
        })
        .collect()
}

pub(super) fn models(response: &Value) -> Vec<ModelChoice> {
    items(response)
        .iter()
        .filter(|item| item.get("enabled").and_then(Value::as_bool).unwrap_or(true))
        .filter_map(|item| {
            let provider = text(item, "providerID")?;
            let model = text(item, "modelID").or_else(|| text(item, "id"))?;
            let variants = item
                .get("variants")
                .and_then(Value::as_array)
                .map(|list| {
                    list.iter()
                        .filter_map(|variant| variant.as_str().map(str::to_owned).or_else(|| text(variant, "id")).or_else(|| text(variant, "name")))
                        .collect()
                })
                .unwrap_or_default();
            Some(ModelChoice { name: text(item, "name").unwrap_or_else(|| model.clone()), provider, model, variants })
        })
        .collect()
}

/// `provider/model` (the model id may hold slashes itself) and an optional
/// variant as opencode-kit's model reference; `None` for no choice.
pub(super) fn model_ref(model: Option<String>, variant: Option<String>) -> Result<Option<ModelRef>, String> {
    let Some(model) = model.filter(|model| !model.is_empty()) else {
        return Ok(None);
    };
    let (provider, id) = model.split_once('/').ok_or_else(|| format!("not a provider/model: {model}"))?;
    Ok(Some(ModelRef { provider: provider.to_owned(), id: id.to_owned(), variant: variant.unwrap_or_default() }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn picks_primary_visible_agents_and_enabled_models() {
        let agents = agents(&json!({ "data": [
            { "id": "build", "name": "build", "mode": "primary", "hidden": false },
            { "id": "explore", "name": "explore", "mode": "subagent", "hidden": false },
            { "id": "title", "name": "title", "mode": "primary", "hidden": true },
        ]}));
        assert_eq!(agents.iter().map(|agent| agent.name.as_str()).collect::<Vec<_>>(), ["build"]);
        let models = models(&json!({ "data": [
            { "providerID": "openai", "modelID": "gpt-x", "name": "GPT X", "enabled": true, "variants": [{ "id": "high" }] },
            { "providerID": "openai", "modelID": "old", "name": "Old", "enabled": false },
        ]}));
        assert_eq!(models.len(), 1);
        assert_eq!(models[0].variants, ["high"]);
    }

    #[test]
    fn a_model_choice_splits_at_the_first_slash() {
        let model = model_ref(Some("openrouter/anthropic/claude".into()), Some("high".into())).unwrap().unwrap();
        assert_eq!((model.provider.as_str(), model.id.as_str(), model.variant.as_str()), ("openrouter", "anthropic/claude", "high"));
        assert!(model_ref(None, None).unwrap().is_none());
    }
}
