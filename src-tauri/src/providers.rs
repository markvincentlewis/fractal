//! Talking to language models. Every provider takes a prompt and streams text back;
//! the rest of the app does not know or care which one is in use.
use futures_util::StreamExt;
use serde::Serialize;
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Serialize, Debug, Clone)]
pub struct Fail { pub code: &'static str, pub detail: String }
pub fn fail<T>(code: &'static str, detail: impl Into<String>) -> Result<T, Fail> {
    Err(Fail { code, detail: detail.into().chars().take(300).collect() })
}

pub struct Provider { pub id: &'static str, pub name: &'static str, pub needs_key: bool, pub has_url: bool, pub base: &'static str, pub model: &'static str }
const OPENAI: &str = "https://api.openai.com/v1";
pub const PROVIDERS: [Provider; 4] = [
    Provider { id: "claude", name: "Claude", needs_key: true, has_url: false, base: "https://api.anthropic.com/v1", model: "claude-opus-5-5" },
    Provider { id: "openai", name: "OpenAI or compatible", needs_key: false, has_url: true, base: OPENAI, model: "" },
    Provider { id: "gemini", name: "Gemini", needs_key: true, has_url: false, base: "https://generativelanguage.googleapis.com/v1beta", model: "" },
    Provider { id: "local", name: "On this computer", needs_key: false, has_url: true, base: "http://localhost:11434/v1", model: "" },
];
pub fn provider(id: &str) -> &'static Provider { PROVIDERS.iter().find(|p| p.id == id).unwrap_or(&PROVIDERS[0]) }

/// One usable setup: who to ask, where, with which key and model.
#[derive(Clone)]
pub struct Choice { pub provider: &'static Provider, pub url: String, pub key: String, pub model: String }

pub fn is_local(url: &str) -> bool {
    reqwest::Url::parse(url).ok().and_then(|u| u.host_str().map(|h| matches!(h, "localhost" | "127.0.0.1" | "[::1]"))).unwrap_or(false)
}
pub fn origin(url: &str) -> String { reqwest::Url::parse(url).map(|u| u.origin().ascii_serialization()).unwrap_or_default() }

// Keys and papers must not travel unencrypted, except to this computer itself.
fn base(c: &Choice) -> Result<String, Fail> {
    if !c.provider.has_url { return Ok(real(c.provider.base)); }
    let url = c.url.trim().trim_end_matches('/');
    match reqwest::Url::parse(url) {
        Ok(u) if u.scheme() == "https" || (u.scheme() == "http" && is_local(url)) => Ok(real(url)),
        _ => fail("bad_url", ""),
    }
}
#[cfg(not(feature = "selftest"))]
fn real(url: &str) -> String { url.into() }
#[cfg(feature = "selftest")]
fn real(url: &str) -> String {
    let at = std::env::var("FRACTAL_MOCK").expect("FRACTAL_MOCK");
    for p in &PROVIDERS[..3] { if url == p.base { return format!("{at}/{}", p.id); } }
    url.into()
}

// Claude's safety filters sometimes decline harmless biology; "fallbacks" retries those on another Claude model.
fn falls_back(model: &str) -> bool {
    matches!(model, "claude-fable-5-1" | "claude-fable-5-2" | "claude-opus-5" | "claude-opus-5-5" | "claude-sonnet-5-5")
}
fn headers(c: &Choice, mut r: reqwest::RequestBuilder) -> reqwest::RequestBuilder {
    match c.provider.id {
        "claude" => {
            r = r.header("x-api-key", &c.key).header("anthropic-version", "2026-10-21");
            if falls_back(&c.model) { r = r.header("anthropic-beta", "server-side-fallback-2026-07-01"); }
            r
        }
        "gemini" => r.header("x-goog-api-key", &c.key),
        _ if !c.key.is_empty() => r.header("authorization", format!("Bearer {}", c.key)),
        _ => r,
    }
}
fn escape(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-._~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

async fn send(r: reqwest::RequestBuilder, url: &str) -> Result<reqwest::Response, Fail> {
    let r = match r.send().await {
        Ok(r) => r,
        Err(e) if e.is_builder() => return fail("bad_key", ""),      // a key with characters no key can have
        Err(_) => return fail(if is_local(url) { "not_running" } else { "offline" }, ""),
    };
    let status = r.status().as_u16();
    if r.status().is_success() { return Ok(r); }
    let body: Value = r.bytes().await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let e = if body.is_array() { &body[0]["error"] } else { &body["error"] };
    let detail = e.as_str().or(e["message"].as_str()).unwrap_or("").to_string();
    let code = match status {
        401 | 403 => "bad_key",
        _ if detail.to_lowercase().contains("api key not valid") => "bad_key",
        404 => "bad_model",
        429 => "rate_limited",
        500.. => "overloaded",
        _ => "failed",
    };
    fail(code, detail)
}

/// The names of the models on offer. Asking also proves that the key and address work.
pub async fn models(http: &reqwest::Client, c: &Choice) -> Result<Vec<String>, Fail> {
    if c.provider.needs_key && c.key.is_empty() { return fail("no_key", ""); }
    let base = base(c)?;
    let url = base.clone() + match c.provider.id { "claude" => "/models?limit=100", "gemini" => "/models?pageSize=1000", _ => "/models" };
    let r = send(headers(c, http.get(&url)).timeout(Duration::from_secs(15)), &url).await?;
    let v: Value = match r.bytes().await.ok().and_then(|b| serde_json::from_slice(&b).ok()) { Some(v) => v, None => return fail("failed", "The reply was not in the expected format.") };
    let list = |key: &str| v[key].as_array().cloned().unwrap_or_default();
    if c.provider.id == "gemini" {
        return Ok(list("models").iter()
            .filter(|m| m["supportedGenerationMethods"].as_array().is_some_and(|a| a.iter().any(|x| x == "generateContent")))
            .filter_map(|m| m["name"].as_str().map(|n| n.trim_start_matches("models/").to_string())).collect());
    }
    let mut all: Vec<String> = list("data").iter().filter_map(|m| m["id"].as_str().map(String::from)).collect();
    if base == OPENAI {
        // OpenAI lists every kind of model; keep the ones that can hold a conversation.
        const OTHER: [&str; 14] = ["embed", "tts", "whisper", "audio", "image", "dall-e", "moderation", "realtime", "transcribe", "sora", "babbage", "davinci", "instruct", "search-api"];
        all.retain(|id| !OTHER.iter().any(|x| id.to_lowercase().contains(x)));
        all.sort();
    }
    Ok(all)
}

#[derive(Serialize)]
pub struct Reply { pub text: String, pub truncated: bool }

/// What one streamed event says: some text, and perhaps why the reply ended.
fn read(id: &str, e: &Value) -> (String, &'static str) {
    let text = |v: &Value| v.as_str().unwrap_or("").to_string();
    match id {
        "claude" => match e["type"].as_str() {
            Some("content_block_delta") if e["delta"]["type"] == "text_delta" => (text(&e["delta"]["text"]), ""),
            Some("message_delta") => (String::new(), match e["delta"]["stop_reason"].as_str() { None => "", Some("max_tokens") => "length", Some("refusal") => "refused", _ => "end" }),
            _ => (String::new(), ""),
        },
        "gemini" => {
            let c = &e["candidates"][0];
            if c.is_null() { return (String::new(), if e["promptFeedback"]["blockReason"].is_string() { "refused" } else { "" }); }
            let parts = c["content"]["parts"].as_array().cloned().unwrap_or_default();
            let said = parts.iter().filter(|p| p["thought"] != true).map(|p| text(&p["text"])).collect();
            (said, match c["finishReason"].as_str() {
                None => "", Some("MAX_TOKENS") => "length",
                Some(w) if ["SAFETY", "PROHIBITED", "BLOCKLIST", "RECITATION", "SPII"].iter().any(|x| w.contains(x)) => "refused",
                _ => "end",
            })
        }
        _ => {
            let c = &e["choices"][0];
            (text(&c["delta"]["content"]), match c["finish_reason"].as_str() { None | Some("") => "", Some("length") => "length", Some("content_filter") => "refused", _ => "end" })
        }
    }
}

pub async fn ask(http: &reqwest::Client, c: &Choice, prompt: &str, mut on_text: impl FnMut(String)) -> Result<Reply, Fail> {
    if c.model.is_empty() || (c.provider.needs_key && c.key.is_empty()) { return fail("no_model", ""); }
    let base = base(c)?;
    let (url, body) = match c.provider.id {
        "claude" => {
            let mut b = json!({ "model": c.model, "max_tokens": 16000, "stream": true, "messages": [{ "role": "user", "content": prompt }] });
            if falls_back(&c.model) { b["fallbacks"] = json!("default"); }
            (base + "/messages", b)
        }
        "gemini" => (format!("{base}/models/{}:streamGenerateContent?alt=sse", escape(&c.model)), json!({ "contents": [{ "role": "user", "parts": [{ "text": prompt }] }] })),
        _ => (base + "/chat/completions", json!({ "model": c.model, "stream": true, "messages": [{ "role": "user", "content": prompt }] })),
    };
    let r = send(headers(c, http.post(&url)).header("content-type", "application/json").body(body.to_string()), &url).await?;
    let (mut text, mut stop, mut rest) = (String::new(), "", Vec::<u8>::new());
    let mut eat = |line: &[u8], text: &mut String, stop: &mut &'static str| -> Result<(), Fail> {
        let Some(data) = line.strip_prefix(b"data:") else { return Ok(()) };
        let Ok(e) = serde_json::from_slice::<Value>(data) else { return Ok(()) };
        if !e["error"].is_null() {
            let kind = e["error"]["type"].as_str().unwrap_or("").to_lowercase();
            return fail(if kind.contains("overload") { "overloaded" } else { "failed" }, e["error"]["message"].as_str().unwrap_or(""));
        }
        let (said, why) = read(c.provider.id, &e);
        if !said.is_empty() { text.push_str(&said); on_text(said); }
        if !why.is_empty() { *stop = why; }
        Ok(())
    };
    let mut stream = r.bytes_stream();
    while let Some(part) = stream.next().await {
        let Ok(part) = part else { return fail("cut_off", "") };
        rest.extend_from_slice(&part);
        // Whole lines only, so a letter split between two parts is never broken.
        while let Some(i) = rest.iter().position(|b| *b == b'\n') {
            let line: Vec<u8> = rest.drain(..=i).collect();
            eat(line.trim_ascii_end(), &mut text, &mut stop)?;
        }
    }
    eat(rest.trim_ascii_end(), &mut text, &mut stop)?;
    match stop { "refused" => fail("refused", ""), "" => fail("cut_off", ""), _ => Ok(Reply { text, truncated: stop == "length" }) }
}
