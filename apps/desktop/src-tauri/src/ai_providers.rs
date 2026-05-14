use std::collections::HashMap;
use std::sync::Arc;
use tauri::{Emitter, WebviewWindow};
use tokio::sync::Mutex;
use serde_json::json;

// ─── Shared message format for conversation history ───

#[derive(serde::Deserialize, Clone)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

// ─── State for cancellation of active HTTP streaming requests ───

pub struct AIProviderState {
    cancel_tokens: Arc<Mutex<HashMap<String, tokio::sync::oneshot::Sender<()>>>>,
}

impl Default for AIProviderState {
    fn default() -> Self {
        Self {
            cancel_tokens: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

pub async fn cancel_for_tab(state: &AIProviderState, tab_id: &str) {
    if let Some(tx) = state.cancel_tokens.lock().await.remove(tab_id) {
        let _ = tx.send(());
    }
}

// ─── Tauri event payloads ───

#[derive(Clone, serde::Serialize)]
struct AiChunkEvent {
    tab_id: String,
    /// Accumulated text so far (not a delta — always the full response up to now)
    text: String,
}

#[derive(Clone, serde::Serialize)]
struct ClaudeCompleteEvent {
    tab_id: String,
    success: bool,
}

// ─── System prompt shared across providers ───

const LATEX_SYSTEM_PROMPT: &str = concat!(
    "You are an AI assistant integrated into a LaTeX document editor called Prism. ",
    "Help users write, edit, and improve LaTeX documents. ",
    "When suggesting edits, show the specific LaTeX code changes. ",
    "Use proper LaTeX best practices: sectioning (\\chapter, \\section, \\subsection), ",
    "citations (\\cite), cross-references (\\label, \\ref), and BibTeX for bibliographies. ",
    "Be concise and focused on the task at hand."
);

// ─── Ollama ───

/// Fetch available model names from a local Ollama instance.
#[tauri::command]
pub async fn list_ollama_models(base_url: String) -> Result<Vec<String>, String> {
    let url = format!("{}/api/tags", base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Cannot reach Ollama at {}: {}", base_url, e))?;

    if !resp.status().is_success() {
        return Err(format!("Ollama returned HTTP {}", resp.status()));
    }

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("Unexpected Ollama response: {}", e))?;

    let names = body["models"]
        .as_array()
        .unwrap_or(&vec![])
        .iter()
        .filter_map(|m| m["name"].as_str().map(|s| s.to_string()))
        .collect();

    Ok(names)
}

/// Stream a chat completion from Ollama, emitting incremental `ai-chunk` events.
#[tauri::command]
pub async fn execute_ollama_chat(
    window: WebviewWindow,
    state: tauri::State<'_, AIProviderState>,
    tab_id: String,
    base_url: String,
    model: String,
    messages: Vec<ChatMessage>,
) -> Result<(), String> {
    let (cancel_tx, cancel_rx) = tokio::sync::oneshot::channel::<()>();
    state.cancel_tokens.lock().await.insert(tab_id.clone(), cancel_tx);

    let cancel_tokens = state.cancel_tokens.clone();
    tauri::async_runtime::spawn(async move {
        let result =
            stream_ollama(&window, &tab_id, &base_url, &model, &messages, cancel_rx).await;
        cancel_tokens.lock().await.remove(&tab_id);
        if let Err(ref e) = result {
            eprintln!("[ai-providers] ollama error: {e}");
        }
        let _ = window.emit(
            "claude-complete",
            ClaudeCompleteEvent {
                tab_id,
                success: result.is_ok(),
            },
        );
    });

    Ok(())
}

async fn stream_ollama(
    window: &WebviewWindow,
    tab_id: &str,
    base_url: &str,
    model: &str,
    messages: &[ChatMessage],
    mut cancel_rx: tokio::sync::oneshot::Receiver<()>,
) -> Result<(), String> {
    let url = format!("{}/api/chat", base_url.trim_end_matches('/'));

    let mut body_msgs = vec![json!({"role": "system", "content": LATEX_SYSTEM_PROMPT})];
    for m in messages {
        body_msgs.push(json!({"role": m.role, "content": m.content}));
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|e| e.to_string())?;

    let mut resp = client
        .post(&url)
        .json(&json!({"model": model, "messages": body_msgs, "stream": true}))
        .send()
        .await
        .map_err(|e| format!("Ollama request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("Ollama HTTP {status}: {body}"));
    }

    let mut accumulated = String::new();
    let mut line_buf = String::new();

    loop {
        tokio::select! {
            chunk = resp.chunk() => match chunk {
                Ok(Some(bytes)) => {
                    for ch in String::from_utf8_lossy(&bytes).chars() {
                        if ch == '\n' {
                            let line = line_buf.trim().to_string();
                            line_buf.clear();
                            if line.is_empty() {
                                continue;
                            }
                            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&line) {
                                if let Some(tok) = v["message"]["content"].as_str() {
                                    accumulated.push_str(tok);
                                    let _ = window.emit("ai-chunk", AiChunkEvent {
                                        tab_id: tab_id.to_string(),
                                        text: accumulated.clone(),
                                    });
                                }
                                if v["done"].as_bool().unwrap_or(false) {
                                    return Ok(());
                                }
                            }
                        } else {
                            line_buf.push(ch);
                        }
                    }
                }
                Ok(None) => return Ok(()),
                Err(e) => return Err(format!("Ollama stream error: {e}")),
            },
            _ = &mut cancel_rx => return Ok(()),
        }
    }
}

// ─── OpenAI-compatible (also works with Codex, Azure OpenAI, local proxies) ───

/// Stream a chat completion from an OpenAI-compatible endpoint.
/// Set `base_url` to `https://api.openai.com/v1` for the official API,
/// or point it at a local proxy (e.g. LM Studio, Ollama's OpenAI mode, LiteLLM).
#[tauri::command]
pub async fn execute_openai_chat(
    window: WebviewWindow,
    state: tauri::State<'_, AIProviderState>,
    tab_id: String,
    base_url: String,
    api_key: String,
    model: String,
    messages: Vec<ChatMessage>,
) -> Result<(), String> {
    let (cancel_tx, cancel_rx) = tokio::sync::oneshot::channel::<()>();
    state.cancel_tokens.lock().await.insert(tab_id.clone(), cancel_tx);

    let cancel_tokens = state.cancel_tokens.clone();
    tauri::async_runtime::spawn(async move {
        let result = stream_openai(
            &window, &tab_id, &base_url, &api_key, &model, &messages, cancel_rx,
        )
        .await;
        cancel_tokens.lock().await.remove(&tab_id);
        if let Err(ref e) = result {
            eprintln!("[ai-providers] openai error: {e}");
        }
        let _ = window.emit(
            "claude-complete",
            ClaudeCompleteEvent {
                tab_id,
                success: result.is_ok(),
            },
        );
    });

    Ok(())
}

async fn stream_openai(
    window: &WebviewWindow,
    tab_id: &str,
    base_url: &str,
    api_key: &str,
    model: &str,
    messages: &[ChatMessage],
    mut cancel_rx: tokio::sync::oneshot::Receiver<()>,
) -> Result<(), String> {
    let url = format!("{}/chat/completions", base_url.trim_end_matches('/'));

    let mut body_msgs = vec![json!({"role": "system", "content": LATEX_SYSTEM_PROMPT})];
    for m in messages {
        body_msgs.push(json!({"role": m.role, "content": m.content}));
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|e| e.to_string())?;

    let mut req = client
        .post(&url)
        .json(&json!({"model": model, "messages": body_msgs, "stream": true}));

    if !api_key.is_empty() {
        req = req.header("Authorization", format!("Bearer {api_key}"));
    }

    let mut resp = req
        .send()
        .await
        .map_err(|e| format!("OpenAI request failed: {e}"))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("OpenAI HTTP {status}: {body}"));
    }

    let mut accumulated = String::new();
    let mut line_buf = String::new();

    loop {
        tokio::select! {
            chunk = resp.chunk() => match chunk {
                Ok(Some(bytes)) => {
                    for ch in String::from_utf8_lossy(&bytes).chars() {
                        if ch == '\n' {
                            let line = line_buf.trim().to_string();
                            line_buf.clear();

                            // SSE lines begin with "data: "
                            let payload = match line.strip_prefix("data: ") {
                                Some(p) => p,
                                None => continue,
                            };

                            if payload == "[DONE]" {
                                return Ok(());
                            }

                            if let Ok(v) = serde_json::from_str::<serde_json::Value>(payload) {
                                if let Some(tok) =
                                    v["choices"][0]["delta"]["content"].as_str()
                                {
                                    accumulated.push_str(tok);
                                    let _ = window.emit("ai-chunk", AiChunkEvent {
                                        tab_id: tab_id.to_string(),
                                        text: accumulated.clone(),
                                    });
                                }
                                match v["choices"][0]["finish_reason"].as_str() {
                                    Some("stop") | Some("length") => return Ok(()),
                                    _ => {}
                                }
                            }
                        } else {
                            line_buf.push(ch);
                        }
                    }
                }
                Ok(None) => return Ok(()),
                Err(e) => return Err(format!("OpenAI stream error: {e}")),
            },
            _ = &mut cancel_rx => return Ok(()),
        }
    }
}

// ─── Cancellation ───

#[tauri::command]
pub async fn cancel_ai_chat(
    state: tauri::State<'_, AIProviderState>,
    tab_id: String,
) -> Result<(), String> {
    cancel_for_tab(&state, &tab_id).await;
    Ok(())
}
