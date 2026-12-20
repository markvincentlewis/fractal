//! Only compiled for test/run.sh. Lets the test page read the window, answer dialogs
//! and take pictures, with a pretend key store and pretend model services.
use super::*;
use std::sync::LazyLock;
static ANSWERS: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);
pub fn answer(kind: &str) -> Option<String> { ANSWERS.lock().unwrap().get(kind).cloned().filter(|s| !s.is_empty()) }
pub mod keychain {
    use super::*;
    static KEYS: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);
    pub fn get(id: &str) -> Option<String> { KEYS.lock().unwrap().get(id).cloned() }
    pub fn set(id: &str, key: &str) -> bool { KEYS.lock().unwrap().insert(id.into(), key.into()); true }
    pub fn forget(id: &str) { KEYS.lock().unwrap().remove(id); }
}
pub fn prepare(w: WebviewWindowBuilder<'_, Wry, AppHandle>) -> WebviewWindowBuilder<'_, Wry, AppHandle> {
    let script = fs::read_to_string(std::env::var("FRACTAL_TEST").expect("FRACTAL_TEST")).unwrap();
    // On Windows the tests steer the mouse through the engine's own debugging door.
    #[cfg(windows)]
    let w = w.additional_browser_args("--remote-debugging-port=9377 --remote-allow-origins=*");
    w.incognito(true).focused(false).background_throttling(tauri::utils::config::BackgroundThrottlingPolicy::Disabled).initialization_script(format!("addEventListener('load', () => {{ {script} }});"))
}
fn dir() -> PathBuf { std::env::var("FRACTAL_DATA").unwrap().into() }
#[tauri::command] pub fn t_log(text: String) { println!("{text}"); }
#[tauri::command] pub fn t_end(code: i32) { std::process::exit(code) }
#[tauri::command] pub async fn t_http(app: S<'_>, path: String) -> Result<String, String> {
    let url = std::env::var("FRACTAL_MOCK").unwrap() + &path;
    app.http.get(url).send().await.map_err(|e| e.to_string())?.text().await.map_err(|e| e.to_string())
}
#[tauri::command] pub fn t_state(handle: AppHandle) -> Value {
    let w = window(&handle).unwrap();
    #[cfg(target_os = "macos")]
    let edited: bool = unsafe { let p = &*(w.ns_window().unwrap() as *const objc2::runtime::AnyObject); objc2::msg_send![p, isDocumentEdited] };
    #[cfg(not(target_os = "macos"))]
    let edited = *handle.state::<App>().dirty.lock().unwrap();
    json!({ "title": w.title().unwrap(), "edited": edited, "dir": dir() })
}
#[tauri::command] pub fn t_command(handle: AppHandle, name: String, value: Value) { tell(&handle, &name, value) }
#[tauri::command] pub fn t_answer(kind: String, value: String) { ANSWERS.lock().unwrap().insert(kind, value); }
#[tauri::command] pub fn t_size(handle: AppHandle, w: f64, h: f64) { let _ = window(&handle).unwrap().set_size(tauri::LogicalSize::new(w, h)); }
#[tauri::command] pub fn t_read(name: String) -> Option<Vec<u8>> { fs::read(dir().join(name)).ok() }
#[tauri::command] pub fn t_write(name: String, bytes: Vec<u8>) { fs::write(dir().join(name), bytes).unwrap() }
/// Quits the way the Dock does.
#[tauri::command] pub fn t_terminate() {
    #[cfg(target_os = "macos")]
    unsafe {
        use objc2::{msg_send, runtime::{AnyClass, AnyObject}};
        let ns: *mut AnyObject = msg_send![AnyClass::get(c"NSApplication").unwrap(), sharedApplication];
        let _: () = msg_send![ns, terminate: std::ptr::null_mut::<AnyObject>()];
    }
}
#[tauri::command] pub async fn t_shot(handle: AppHandle, name: String) {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = tokio::sync::oneshot::channel::<()>();
        let tx = Mutex::new(Some(tx));
        let to = dir().join(name + ".tiff");
        let _ = window(&handle).unwrap().with_webview(move |w| unsafe {
            use objc2::{msg_send, rc::Retained, runtime::AnyObject};
            let done = block2::RcBlock::new(move |img: *mut AnyObject, _e: *mut AnyObject| {
                if !img.is_null() {
                    let data: Retained<AnyObject> = msg_send![&*img, TIFFRepresentation];
                    let (n, p): (usize, *const std::ffi::c_void) = (msg_send![&*data, length], msg_send![&*data, bytes]);
                    let _ = fs::write(&to, std::slice::from_raw_parts(p as *const u8, n));
                }
                if let Some(tx) = tx.lock().unwrap().take() { let _ = tx.send(()); }
            });
            let wk = &*(w.inner() as *const AnyObject);
            let _: () = msg_send![wk, takeSnapshotWithConfiguration: std::ptr::null::<AnyObject>(), completionHandler: &*done];
        });
        let _ = rx.await;
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (handle, name);
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")] unsafe extern "C" { fn CGWarpMouseCursorPosition(p: Point) -> i32; }
// Genuine system events, handed to this window only.
#[cfg(target_os = "macos")]
#[repr(C)] #[derive(Clone, Copy)] struct Point { x: f64, y: f64 }
#[cfg(target_os = "macos")]
unsafe impl objc2::Encode for Point { const ENCODING: objc2::Encoding = objc2::Encoding::Struct("CGPoint", &[f64::ENCODING, f64::ENCODING]); }
#[tauri::command] pub fn t_mouse(handle: AppHandle, kind: String, x: f64, y: f64, ctrl: bool, via: Option<String>) {
    #[cfg(target_os = "macos")]
    { // Only on GitHub's machines, where nobody is using the mouse, the real cursor goes along.
      if std::env::var_os("CI").is_some() {
        let w = window(&handle).unwrap(); let at = w.inner_position().unwrap().to_logical::<f64>(w.scale_factor().unwrap());
        unsafe { CGWarpMouseCursorPosition(Point { x: at.x + x, y: at.y + y }); }
      }
      let _ = window(&handle).unwrap().with_webview(move |w| unsafe {
        use objc2::{msg_send, runtime::{AnyClass, AnyObject}};
        let (win, wk) = (&*(w.ns_window() as *const AnyObject), &*(w.inner() as *const AnyObject));
        let (number, height): (isize, f64) = (msg_send![win, windowNumber], w_height(&handle));
        let (kind_no, flags): (usize, usize) = (match kind.as_str() { "down" => 1, "up" => 2, _ => 5 }, if ctrl { 1 << 18 } else { 0 });
        let now: f64 = { let p: *mut AnyObject = msg_send![AnyClass::get(c"NSProcessInfo").unwrap(), processInfo]; msg_send![p, systemUptime] };
        let e: *mut AnyObject = msg_send![AnyClass::get(c"NSEvent").unwrap(), mouseEventWithType: kind_no, location: Point { x, y: height - y }, modifierFlags: flags,
            timestamp: now, windowNumber: number, context: std::ptr::null_mut::<AnyObject>(), eventNumber: 0isize, clickCount: if kind_no == 5 { 0isize } else { 1 }, pressure: 1.0f32];
        match via.as_deref().unwrap_or("window") {
            "view" => { let _: () = msg_send![wk, mouseMoved: e]; }
            "window" => { let _: () = msg_send![win, setAcceptsMouseMovedEvents: true]; let _: () = msg_send![win, sendEvent: e]; }
            _ => { let ns: *mut AnyObject = msg_send![AnyClass::get(c"NSApplication").unwrap(), sharedApplication]; let _: () = msg_send![win, setAcceptsMouseMovedEvents: true]; let _: () = msg_send![ns, postEvent: e, atStart: false]; }
        }
    }); }
    #[cfg(not(target_os = "macos"))]
    let _ = (handle, kind, x, y, ctrl, via);
}
#[cfg(target_os = "macos")]
fn w_height(h: &AppHandle) -> f64 { let w = window(h).unwrap(); w.inner_size().unwrap().to_logical::<f64>(w.scale_factor().unwrap()).height }
/// Presses Cmd and a letter, as the menu bar sees it.
#[tauri::command] pub fn t_key(key: String) {
    #[cfg(target_os = "macos")]
    unsafe {
        use objc2::{msg_send, runtime::{AnyClass, AnyObject, Bool}};
        let c = std::ffi::CString::new(key).unwrap();
        let s: *mut AnyObject = msg_send![AnyClass::get(c"NSString").unwrap(), stringWithUTF8String: c.as_ptr()];
        let e: *mut AnyObject = msg_send![AnyClass::get(c"NSEvent").unwrap(), keyEventWithType: 10usize, location: Point { x: 0.0, y: 0.0 }, modifierFlags: 1usize << 20, timestamp: 0.0f64,
            windowNumber: 0isize, context: std::ptr::null_mut::<AnyObject>(), characters: s, charactersIgnoringModifiers: s, isARepeat: false, keyCode: 17u16];
        let ns: *mut AnyObject = msg_send![AnyClass::get(c"NSApplication").unwrap(), sharedApplication];
        let menu: *mut AnyObject = msg_send![ns, mainMenu];
        let _: Bool = msg_send![menu, performKeyEquivalent: e];
    }
    #[cfg(not(target_os = "macos"))]
    let _ = key;
}
#[tauri::command] pub fn t_ci() -> bool { std::env::var_os("CI").is_some() }
#[tauri::command] pub fn t_focus(handle: AppHandle) { let _ = window(&handle).unwrap().set_focus(); }
