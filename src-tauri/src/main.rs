#![cfg_attr(not(any(debug_assertions, feature = "selftest")), windows_subsystem = "windows")]
mod providers;
#[cfg(feature = "selftest")]
mod selftest;

use providers::{fail, origin, provider, Choice, Fail, Reply, PROVIDERS};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::{BTreeMap, HashMap}, fs, io::Write, path::{Path, PathBuf}, sync::{Arc, Mutex}};
use tauri::{ipc::{Channel, InvokeBody, Request, Response}, menu::*, AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, Wry};
use tokio::sync::Notify;

#[derive(Default, Serialize, Deserialize, Clone)]
#[serde(default)]
struct Source { url: String, model: String, has_key: bool }
#[derive(Serialize, Deserialize)]
#[serde(default)]
struct Settings { provider: String, sources: BTreeMap<String, Source>, recent: Vec<PathBuf> }
impl Default for Settings { fn default() -> Self { Settings { provider: "claude".into(), sources: BTreeMap::new(), recent: vec![] } } }

#[derive(Default)]
struct App {
    settings: Mutex<Settings>,
    keys: Mutex<HashMap<String, String>>,          // read from the Keychain once, then remembered until quitting
    running: Mutex<HashMap<u32, Arc<Notify>>>,
    file: Mutex<Option<PathBuf>>,                  // the open session
    saving: Mutex<Option<PathBuf>>,                // where the person just chose to save
    waiting: Mutex<Vec<PathBuf>>,                  // files opened before the page was ready
    ready: Mutex<bool>, dirty: Mutex<bool>,
    recent: Mutex<Option<Submenu<Wry>>>,
    http: reqwest::Client,
}
type S<'a> = State<'a, App>;
fn window(app: &AppHandle) -> Option<WebviewWindow> { app.get_webview_window("main") }
fn tell(app: &AppHandle, name: &str, value: Value) { let _ = app.emit("command", json!([name, value])); }

/* ---------- Settings. Keys live in the Mac's Keychain, or Windows' Credential Manager. ---------- */

fn data_dir(app: &AppHandle) -> PathBuf {
    #[cfg(feature = "selftest")]
    { let _ = app; return std::env::var("FRACTAL_DATA").expect("FRACTAL_DATA").into(); }
    #[cfg(not(feature = "selftest"))]
    app.path().app_data_dir().expect("a place for settings")
}
fn store(app: &AppHandle) {
    let dir = data_dir(app);
    let text = serde_json::to_string_pretty(&*app.state::<App>().settings.lock().unwrap()).unwrap();
    let _ = fs::create_dir_all(&dir).and_then(|_| fs::write(dir.join("settings.json"), text));
}
#[cfg(not(feature = "selftest"))]
mod keychain {
    use keyring::v1::Entry;
    pub fn get(id: &str) -> Option<String> { Entry::new("Fractal", id).ok()?.get_password().ok() }
    pub fn set(id: &str, key: &str) -> bool { Entry::new("Fractal", id).and_then(|e| e.set_password(key)).is_ok() }
    pub fn forget(id: &str) { let _ = Entry::new("Fractal", id).and_then(|e| e.delete_credential()); }
}
#[cfg(feature = "selftest")]
use selftest::keychain;

impl App {
    fn source(&self, id: &str) -> Source { self.settings.lock().unwrap().sources.get(id).cloned().unwrap_or_default() }
    fn key(&self, id: &str) -> String {
        if !self.source(id).has_key { return String::new(); }
        let mut keys = self.keys.lock().unwrap();
        if let Some(k) = keys.get(id) { return k.clone(); }
        let k = keychain::get(id).unwrap_or_default();
        if !k.is_empty() { keys.insert(id.into(), k.clone()); }
        k
    }
    /// What was typed, with the stored key filling in. A stored key is only ever sent
    /// to the address it was entered for.
    fn choice(&self, t: &Typed) -> Choice {
        let p = provider(&t.provider);
        let or_base = |u: &str| if u.trim().is_empty() { p.base.to_string() } else { u.trim().to_string() };
        let url = or_base(&t.url);
        let same = !p.has_url || origin(&url) == origin(&or_base(&self.source(p.id).url));
        let key = if !t.key.trim().is_empty() { t.key.trim().to_string() } else if same { self.key(p.id) } else { String::new() };
        Choice { provider: p, url, key, model: t.model.trim().to_string() }
    }
    fn current(&self) -> Choice {
        let id = self.settings.lock().unwrap().provider.clone();
        let (s, p) = (self.source(&id), provider(&id));
        self.choice(&Typed { provider: id, url: s.url, key: String::new(), model: if s.model.is_empty() { p.model.into() } else { s.model } })
    }
}
#[derive(Deserialize)]
struct Typed { provider: String, url: String, key: String, model: String }

#[tauri::command]
fn model(app: S) -> Value {
    // Looks only at whether a key was saved, so the Keychain is not touched until it is needed.
    let (id, s, p) = { let set = app.settings.lock().unwrap(); let p = provider(&set.provider); (p.id, set.sources.get(p.id).cloned().unwrap_or_default(), p) };
    let name = if s.model.is_empty() { p.model } else { &s.model };
    let url = if s.url.is_empty() { p.base } else { &s.url };
    let place = if !p.has_url { p.name.to_string() } else if providers::is_local(url) { "this computer".into() } else { reqwest::Url::parse(url).ok().and_then(|u| u.host_str().map(String::from)).unwrap_or_default() };
    json!({ "ready": !name.is_empty() && (!p.needs_key || s.has_key), "model": name, "where": place, "provider": id })
}
#[tauri::command]
fn settings(app: S) -> Value {
    let list: Vec<Value> = PROVIDERS.iter().map(|p| {
        let s = app.source(p.id);
        json!({ "id": p.id, "name": p.name, "needsKey": p.needs_key, "hasUrl": p.has_url, "hasKey": s.has_key,
            "url": if s.url.is_empty() { p.base } else { &s.url }, "model": if s.model.is_empty() { p.model } else { &s.model } })
    }).collect();
    json!({ "provider": app.settings.lock().unwrap().provider, "providers": list })
}
#[tauri::command(async)]
fn save_settings(handle: AppHandle, app: S, choice: Typed) -> Result<(), Fail> {
    let c = app.choice(&choice);
    let id = c.provider.id.to_string();
    if c.key.is_empty() { if app.source(&id).has_key { keychain::forget(&id); } app.keys.lock().unwrap().remove(&id); }
    else {
        if !choice.key.trim().is_empty() && !keychain::set(&id, &c.key) { return fail("no_keychain", ""); }
        app.keys.lock().unwrap().insert(id.clone(), c.key.clone());
    }
    {
        let mut s = app.settings.lock().unwrap();
        s.provider = id.clone();
        s.sources.insert(id, Source { url: if c.provider.has_url { c.url } else { String::new() }, model: c.model, has_key: !c.key.is_empty() });
    }
    store(&handle);
    Ok(())
}
#[tauri::command(async)]
fn forget_key(handle: AppHandle, app: S, provider: String) {
    keychain::forget(&provider);
    app.keys.lock().unwrap().remove(&provider);
    if let Some(s) = app.settings.lock().unwrap().sources.get_mut(&provider) { s.has_key = false; }
    store(&handle);
}

/* ---------- Asking ---------- */

#[tauri::command]
async fn models(app: S<'_>, choice: Typed) -> Result<Vec<String>, Fail> { providers::models(&app.http, &app.choice(&choice)).await }
#[tauri::command]
async fn ask(app: S<'_>, id: u32, prompt: String, on_text: Channel<String>) -> Result<Reply, Fail> {
    let stop = app.running.lock().unwrap().entry(id).or_default().clone();
    let choice = app.current();
    let r = tokio::select! {
        r = providers::ask(&app.http, &choice, &prompt, |t| { let _ = on_text.send(t); }) => r,
        _ = stop.notified() => fail("stopped", ""),
    };
    app.running.lock().unwrap().remove(&id);
    r
}
#[tauri::command]
fn stop(app: S, id: u32) { app.running.lock().unwrap().entry(id).or_default().notify_one(); }

/* ---------- Files ---------- */

fn is(path: &Path, ext: &str) -> bool { path.extension().is_some_and(|e| e.eq_ignore_ascii_case(ext)) }
fn title(path: &Path) -> String { path.file_stem().unwrap_or_default().to_string_lossy().into_owned() }

#[tauri::command]
async fn open(handle: AppHandle) -> Vec<PathBuf> {
    let mut d = rfd::AsyncFileDialog::new().add_filter("PDFs and sessions", &["pdf", "fractal", "json"]);
    if let Some(w) = window(&handle) { d = d.set_parent(&w); }
    d.pick_files().await.unwrap_or_default().iter().map(|f| f.path().to_path_buf()).collect()
}
#[tauri::command(async)]
fn open_path(path: PathBuf) -> Result<Response, Fail> {
    let from_page = path.to_string_lossy().to_lowercase().ends_with(".fractal.json");
    if !is(&path, "pdf") && !is(&path, "fractal") && !from_page { return fail("wrong_kind", ""); }
    match fs::read(&path) { Ok(b) => Ok(Response::new(b)), Err(e) => fail("unreadable", e.to_string()) }
}
#[tauri::command]
async fn choose_save(handle: AppHandle, app: S<'_>, name: String, again: bool) -> Result<Option<PathBuf>, ()> {
    let file = app.file.lock().unwrap().clone();
    let path = match (&file, again) {
        (Some(f), false) => Some(f.clone()),
        _ => {
            #[cfg(feature = "selftest")]
            let picked: Option<PathBuf> = { let _ = &handle; selftest::answer("save").map(PathBuf::from) };
            #[cfg(not(feature = "selftest"))]
            let picked = {
                let mut d = rfd::AsyncFileDialog::new().add_filter("Fractal session", &["fractal"])
                    .set_file_name(format!("{}.fractal", file.as_deref().map(title).unwrap_or(name.clone())));
                if let Some(dir) = file.as_deref().and_then(Path::parent) { d = d.set_directory(dir); }
                if let Some(w) = window(&handle) { d = d.set_parent(&w); }
                d.save_file().await.map(|f| f.path().to_path_buf())
            };
            let _ = &name;
            picked.map(|p| if is(&p, "fractal") { p } else { let mut s = p.into_os_string(); s.push(".fractal"); s.into() })
        }
    };
    *app.saving.lock().unwrap() = path.clone();
    Ok(path)
}
#[tauri::command(async)]
fn write(handle: AppHandle, app: S, request: Request) -> Result<(), Fail> {
    let Some(path) = app.saving.lock().unwrap().take() else { return fail("not_saved", "No place was chosen.") };
    let InvokeBody::Raw(bytes) = request.body() else { return fail("not_saved", "Nothing to save.") };
    // Written beside the old file and then swapped in, so a crash cannot leave half a session.
    let mut temp = path.clone().into_os_string(); temp.push(".saving");
    let put = || -> std::io::Result<()> { let mut f = fs::File::create(&temp)?; f.write_all(bytes)?; f.sync_all()?; drop(f); fs::rename(&temp, &path) };
    if let Err(e) = put() { let _ = fs::remove_file(&temp); return fail("not_saved", e.to_string()); }
    set_file(&handle, Some(path));
    Ok(())
}
#[tauri::command(async)]
fn opened(handle: AppHandle, path: Option<PathBuf>) { set_file(&handle, path); }
fn set_file(handle: &AppHandle, path: Option<PathBuf>) {
    let app = handle.state::<App>();
    if let Some(w) = window(handle) { let _ = w.set_title(&path.as_deref().map(title).unwrap_or("Fractal".into())); }
    if let Some(p) = &path {
        { let mut s = app.settings.lock().unwrap(); s.recent.retain(|r| r != p); s.recent.insert(0, p.clone()); s.recent.truncate(10); }
        store(handle);
        fill_recent(handle);
    }
    *app.file.lock().unwrap() = path;
}

/* ---------- Unsaved work and quitting ---------- */

#[tauri::command]
async fn confirm(handle: AppHandle, app: S<'_>) -> Result<&'static str, ()> {
    #[cfg(feature = "selftest")]
    { let _ = (&handle, &app); return Ok(match selftest::answer("confirm").as_deref() { Some("save") => "save", Some("discard") => "discard", _ => "cancel" }); }
    #[cfg(not(feature = "selftest"))]
    {
        let name = app.file.lock().unwrap().as_deref().map(title).unwrap_or("this session".into());
        let mut d = rfd::AsyncMessageDialog::new().set_title(format!("Save changes to {name}?"))
            .set_description("Text and definitions you haven\u{2019}t saved will be lost.")
            .set_buttons(rfd::MessageButtons::YesNoCancelCustom("Save".into(), "Don\u{2019}t Save".into(), "Cancel".into()));
        if let Some(w) = window(&handle) { d = d.set_parent(&w); }
        Ok(match d.show().await {
            rfd::MessageDialogResult::Yes => "save",
            rfd::MessageDialogResult::No => "discard",
            rfd::MessageDialogResult::Custom(s) if s == "Save" => "save",
            rfd::MessageDialogResult::Custom(s) if s.starts_with("Don") => "discard",
            _ => "cancel",
        })
    }
}
#[tauri::command]
fn dirty(handle: AppHandle, app: S, yes: bool) {
    *app.dirty.lock().unwrap() = yes;
    #[cfg(target_os = "macos")]
    if let Some(w) = window(&handle) { mac::edited(&w, yes); }
    let _ = &handle;
}
#[tauri::command]
fn quit(handle: AppHandle, app: S) { *app.dirty.lock().unwrap() = false; handle.exit(0); }
/// Quits now, or asks the page to offer saving first. Says whether quitting may go ahead.
fn may_quit(handle: &AppHandle) -> bool {
    let dirty = *handle.state::<App>().dirty.lock().unwrap();
    if dirty { tell(handle, "quit", Value::Null); }
    !dirty
}
#[tauri::command]
fn ready(app: S) -> Vec<PathBuf> { *app.ready.lock().unwrap() = true; std::mem::take(&mut *app.waiting.lock().unwrap()) }
fn incoming(handle: &AppHandle, path: PathBuf) {
    let app = handle.state::<App>();
    let ready = *app.ready.lock().unwrap();
    if ready { tell(handle, "open", json!(path)); } else { app.waiting.lock().unwrap().push(path); }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use objc2::{ffi, msg_send, runtime::{AnyClass, AnyObject, Bool, Imp, Sel}, sel};
    use std::sync::OnceLock;
    static APP: OnceLock<AppHandle> = OnceLock::new();
    pub fn edited(w: &WebviewWindow, yes: bool) {
        if let Ok(p) = w.ns_window() { unsafe { let w = &*(p as *const AnyObject); let _: () = msg_send![w, setDocumentEdited: yes]; } }
    }
    // Quitting from the Dock, or by shutting down, goes through the system rather than the menu.
    extern "C-unwind" fn should_terminate(_: *mut AnyObject, _: Sel, _: *mut AnyObject) -> usize { APP.get().map_or(1, |a| may_quit(a) as usize) }
    pub fn guard_quitting(app: &AppHandle) {
        let _ = APP.set(app.clone());
        unsafe {
            let ns: *mut AnyObject = msg_send![AnyClass::get(c"NSApplication").unwrap(), sharedApplication];
            let delegate: *mut AnyObject = msg_send![ns, delegate];
            if delegate.is_null() { return; }
            let class = ffi::object_getClass(delegate) as *mut AnyClass;
            let f: extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize = should_terminate;
            let added: Bool = ffi::class_addMethod(class, sel!(applicationShouldTerminate:), std::mem::transmute::<_, Imp>(f), c"Q@:@".as_ptr());
            if !added.as_bool() { eprintln!("the Dock's Quit is not guarded"); }
            // The system remembers which questions a delegate answers, so introduce it again.
            let _: () = msg_send![ns, setDelegate: std::ptr::null_mut::<AnyObject>()];
            let _: () = msg_send![ns, setDelegate: delegate];
        }
    }
}

/* ---------- Menus and the window ---------- */

fn fill_recent(handle: &AppHandle) {
    let app = handle.state::<App>();
    let guard = app.recent.lock().unwrap();
    let Some(menu) = guard.as_ref() else { return };
    while let Ok(Some(_)) = menu.remove_at(0) {}
    let list = app.settings.lock().unwrap().recent.clone();
    for p in &list { if let Ok(i) = MenuItem::with_id(handle, format!("recent:{}", p.display()), title(p), true, None::<&str>) { let _ = menu.append(&i); } }
    if list.is_empty() { if let Ok(i) = MenuItem::new(handle, "No sessions yet", false, None::<&str>) { let _ = menu.append(&i); } }
}
fn build_menu(h: &AppHandle) -> tauri::Result<Menu<Wry>> {
    #[cfg(target_os = "macos")]
    let item = |label: &str, key: &str, id: &str| MenuItem::with_id(h, id, label, true, Some(key));
    // On Windows the page has the keyboard, so the menu only shows the keys and bridge.js acts on them.
    #[cfg(not(target_os = "macos"))]
    let item = |label: &str, key: &str, id: &str| MenuItem::with_id(h, id, format!("{label}\t{}", key.replace("CmdOrCtrl", "Ctrl")), true, None::<&str>);
    let line = || PredefinedMenuItem::separator(h);
    let recent = Submenu::new(h, "Open Recent", true)?;
    *h.state::<App>().recent.lock().unwrap() = Some(recent.clone());
    let about = AboutMetadataBuilder::new().version(Some(env!("CARGO_PKG_VERSION"))).comments(Some("PDFs are read by PDF.js, from Mozilla.")).build();
    let file = Submenu::with_items(h, "File", true, &[
        &item("New Tab", "CmdOrCtrl+T", "tab")?, &item("New Session", "CmdOrCtrl+N", "session")?, &item("Open\u{2026}", "CmdOrCtrl+O", "choose")?, &recent, &line()?,
        &item("Save Session", "CmdOrCtrl+S", "save")?, &item("Save Session As\u{2026}", "CmdOrCtrl+Shift+S", "save-as")?, &line()?,
        &item("Close Tab", "CmdOrCtrl+W", "close")?, &item("Reopen Closed Tab", "CmdOrCtrl+Shift+T", "reopen")?])?;
    let edit = Submenu::with_items(h, "Edit", true, &[&PredefinedMenuItem::undo(h, None)?, &PredefinedMenuItem::redo(h, None)?, &line()?,
        &PredefinedMenuItem::cut(h, None)?, &PredefinedMenuItem::copy(h, None)?, &PredefinedMenuItem::paste(h, None)?, &PredefinedMenuItem::select_all(h, None)?])?;
    let view = Submenu::with_items(h, "View", true, &[&item("Zoom In", "CmdOrCtrl+=", "in")?, &item("Zoom Out", "CmdOrCtrl+-", "out")?, &item("Fit Width", "CmdOrCtrl+0", "fit")?,
        #[cfg(target_os = "macos")] &line()?, #[cfg(target_os = "macos")] &PredefinedMenuItem::fullscreen(h, None)?])?;
    let settings = item("Settings\u{2026}", "CmdOrCtrl+,", "settings")?;
    let quit = item(if cfg!(target_os = "macos") { "Quit Fractal" } else { "Exit" }, "CmdOrCtrl+Q", "menu-quit")?;
    #[cfg(target_os = "macos")]
    {
        let first = Submenu::with_items(h, "Fractal", true, &[&PredefinedMenuItem::about(h, None, Some(about))?, &line()?, &settings, &line()?,
            &PredefinedMenuItem::hide(h, None)?, &PredefinedMenuItem::hide_others(h, None)?, &line()?, &quit])?;
        let win = Submenu::with_items(h, "Window", true, &[&PredefinedMenuItem::minimize(h, None)?, &PredefinedMenuItem::maximize(h, None)?])?;
        Menu::with_items(h, &[&first, &file, &edit, &view, &win])
    }
    #[cfg(not(target_os = "macos"))]
    {
        file.append_items(&[&line()?, &settings, &PredefinedMenuItem::about(h, None, Some(about))?, &quit])?;
        Menu::with_items(h, &[&file, &edit, &view])
    }
}

fn main() {
    let app = App { http: reqwest::Client::builder().connect_timeout(std::time::Duration::from_secs(20)).build().expect("a network client"), ..Default::default() };
    let builder = tauri::Builder::default().manage(app);
    #[cfg(not(feature = "selftest"))]
    let builder = builder.invoke_handler(tauri::generate_handler![model, settings, save_settings, forget_key, models, ask, stop, open, open_path, choose_save, write, opened, confirm, dirty, quit, ready]);
    #[cfg(feature = "selftest")]
    let builder = builder.invoke_handler(tauri::generate_handler![model, settings, save_settings, forget_key, models, ask, stop, open, open_path, choose_save, write, opened, confirm, dirty, quit, ready,
        selftest::t_log, selftest::t_end, selftest::t_http, selftest::t_state, selftest::t_command, selftest::t_answer, selftest::t_shot, selftest::t_terminate, selftest::t_size, selftest::t_read, selftest::t_write, selftest::t_mouse, selftest::t_ci, selftest::t_focus, selftest::t_key]);
    builder
        .setup(|app| {
            let h = app.handle();
            if let Some(s) = fs::read(data_dir(h).join("settings.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()) { *h.state::<App>().settings.lock().unwrap() = s; }
            app.set_menu(build_menu(h)?)?;
            fill_recent(h);
            app.on_menu_event(|h, e| match e.id().as_ref() {
                "menu-quit" => if may_quit(h) { h.exit(0); },
                id => if let Some(p) = id.strip_prefix("recent:") { tell(h, "open", json!(p)); } else { tell(h, id, Value::Null); },
            });
            let w = WebviewWindowBuilder::new(h, "main", WebviewUrl::default()).title("Fractal").inner_size(1120.0, 860.0).min_inner_size(520.0, 400.0).browser_accelerator_keys(false)
                .on_navigation(|u| matches!(u.scheme(), "tauri" | "blob") || u.host_str() == Some("tauri.localhost"));
            #[cfg(target_os = "macos")]
            let w = w.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true).traffic_light_position(tauri::LogicalPosition::new(14.0, 21.0));
            #[cfg(feature = "selftest")]
            let w = selftest::prepare(w);
            w.build()?;
            #[cfg(target_os = "macos")]
            mac::guard_quitting(h);
            // Windows hands over an opened file as an argument.
            #[cfg(not(target_os = "macos"))]
            for a in std::env::args_os().skip(1).map(PathBuf::from).filter(|p| p.exists()) { incoming(h, a); }
            Ok(())
        })
        .on_window_event(|w, e| if let WindowEvent::CloseRequested { api, .. } = e { if !may_quit(w.app_handle()) { api.prevent_close(); } })
        .build(tauri::generate_context!()).expect("Fractal could not start")
        .run(|_h, _e| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _e { for p in urls.iter().filter_map(|u| u.to_file_path().ok()) { incoming(_h, p); } }
        });
}
