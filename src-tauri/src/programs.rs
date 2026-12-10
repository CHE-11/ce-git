use std::collections::HashMap;
use std::path::Path;
use std::sync::{Mutex, OnceLock};

use serde::Serialize;

const MAX_PROGRAMS: usize = 500;

/// An installed program the Open In picker can select. `command` already contains `{path}`.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchProgram {
    pub name: String,
    pub path: String,
    pub command: String,
    pub icon: String,
}

pub fn list_launch_programs() -> Vec<LaunchProgram> {
    let cache = program_cache();
    let mut guard = cache.lock().unwrap_or_else(|error| error.into_inner());
    if let Some(programs) = &guard.programs {
        return programs.clone();
    }
    let mut programs = collect_programs();
    programs.sort_by(|left, right| {
        left.name
            .to_lowercase()
            .cmp(&right.name.to_lowercase())
            .then_with(|| left.path.cmp(&right.path))
    });
    programs.truncate(MAX_PROGRAMS);
    guard.programs = Some(programs.clone());
    programs
}

pub fn launch_program_icon(path: &str) -> String {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    #[cfg(windows)]
    {
        return windows_programs::icon_for(Path::new(trimmed));
    }
    #[cfg(not(windows))]
    {
        let _ = trimmed;
        String::new()
    }
}

fn program_cache() -> &'static Mutex<ProgramCache> {
    static CACHE: OnceLock<Mutex<ProgramCache>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(ProgramCache { programs: None }))
}

struct ProgramCache {
    programs: Option<Vec<LaunchProgram>>,
}

fn collect_programs() -> Vec<LaunchProgram> {
    let mut programs = Vec::new();
    let mut seen = HashMap::new();
    #[cfg(windows)]
    windows_programs::collect(&mut programs, &mut seen);
    #[cfg(target_os = "macos")]
    macos_programs::collect(&mut programs, &mut seen);
    #[cfg(all(unix, not(target_os = "macos")))]
    linux_programs::collect(&mut programs, &mut seen);
    programs
}

fn push_program(
    programs: &mut Vec<LaunchProgram>,
    seen: &mut HashMap<String, usize>,
    name: &str,
    path: &str,
    command: String,
    icon: String,
) {
    let name = clean_name(name);
    let path = path.trim();
    if name.is_empty() || path.is_empty() || command.is_empty() || skipped_program_name(&name) {
        return;
    }
    let key = path_key(path);
    if let Some(index) = seen.get(&key).copied() {
        if better_name(&programs[index].name, &name) {
            programs[index].name = name;
        }
        if programs[index].icon.is_empty() && !icon.is_empty() {
            programs[index].icon = icon;
        }
        return;
    }
    seen.insert(key, programs.len());
    programs.push(LaunchProgram {
        name,
        path: path.to_string(),
        command,
        icon,
    });
}

fn clean_name(name: &str) -> String {
    let trimmed = name.trim();
    let lower = trimmed.to_ascii_lowercase();
    let stem = lower
        .strip_suffix(" - shortcut")
        .map(|prefix| trimmed[..prefix.len()].trim())
        .unwrap_or(trimmed);
    stem.to_string()
}

fn skipped_program_name(name: &str) -> bool {
    let name = name.trim().to_ascii_lowercase();
    if name.is_empty() {
        return true;
    }
    const PARTS: &[&str] = &[
        "uninstall",
        "readme",
        "release notes",
        "what's new",
        "whats new",
        "documentation",
        "license",
        "manual",
    ];
    if PARTS.iter().any(|part| name.contains(part)) {
        return true;
    }
    name == "help" || name.starts_with("help ") || name.ends_with(" help")
}

fn better_name(current: &str, next: &str) -> bool {
    name_rank(next) < name_rank(current)
}

fn name_rank(name: &str) -> (usize, usize) {
    let lower = name.to_ascii_lowercase();
    let penalty = usize::from(lower.contains("shortcut"))
        + usize::from(lower.contains(" here"))
        + usize::from(lower.contains('('));
    (penalty, name.len())
}

fn path_key(path: &str) -> String {
    let text = path.replace('/', "\\");
    #[cfg(windows)]
    {
        text.to_lowercase()
    }
    #[cfg(not(windows))]
    {
        text
    }
}

/// Quoting matches the frontend `programOpenCommand` helper.
fn program_command(path: &str) -> String {
    format!("{} {{path}}", quote_arg(path))
}

#[cfg_attr(not(any(target_os = "macos", test)), allow(dead_code))]
fn open_app_command(app: &str) -> String {
    format!("open -a {} {{path}}", quote_arg(app))
}

fn quote_arg(value: &str) -> String {
    if value.contains(' ') || value.contains('\t') || value.contains('"') {
        format!("\"{}\"", value.replace('"', ""))
    } else {
        value.to_string()
    }
}

fn display_path_string(path: &Path) -> String {
    crate::files::display_path(path).display().to_string()
}

fn data_url(png: &[u8]) -> String {
    use base64::Engine;
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(png)
    )
}

fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    {
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(out)
}

#[cfg(all(unix, not(target_os = "macos")))]
fn png_file_icon(path: &str) -> String {
    let path = Path::new(path);
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    if !extension.eq_ignore_ascii_case("png") || !path.is_file() {
        return String::new();
    }
    let bytes = std::fs::read(path).unwrap_or_default();
    if bytes.is_empty() || bytes.len() > 256 * 1024 {
        return String::new();
    }
    data_url(&bytes)
}

#[cfg_attr(not(any(all(unix, not(target_os = "macos")), test)), allow(dead_code))]
struct DesktopLaunch {
    name: String,
    program: String,
    icon: String,
}

#[cfg_attr(not(any(all(unix, not(target_os = "macos")), test)), allow(dead_code))]
fn parse_desktop(text: &str) -> Option<DesktopLaunch> {
    let mut name = None;
    let mut program = None;
    let mut icon = String::new();
    let mut skip = false;
    let mut started = false;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some(group) = line.strip_prefix('[') {
            if started {
                break;
            }
            started = group.trim_end_matches(']') == "Desktop Entry";
            continue;
        }
        started = true;
        let Some((key, value)) = line.split_once('=') else {
            continue;
        };
        let value = value.trim();
        match key {
            "Name" if name.is_none() => name = Some(value.to_string()),
            "Exec" => program = desktop_program(value),
            "Icon" => icon = value.to_string(),
            "NoDisplay" | "Hidden" if value == "true" => skip = true,
            _ => {}
        }
    }
    if skip {
        return None;
    }
    Some(DesktopLaunch {
        name: name?,
        program: program?,
        icon,
    })
}

#[cfg_attr(not(any(all(unix, not(target_os = "macos")), test)), allow(dead_code))]
fn desktop_program(exec: &str) -> Option<String> {
    let tokens = split_exec(exec);
    let mut tokens = tokens.into_iter().filter(|token| !token.starts_with('%'));
    let first = tokens.next()?;
    if first == "env" {
        return tokens.find(|token| !token.contains('='));
    }
    Some(first)
}

#[cfg_attr(not(any(all(unix, not(target_os = "macos")), test)), allow(dead_code))]
fn split_exec(value: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut current = String::new();
    let mut quoted = false;
    let mut started = false;
    for character in value.chars() {
        match character {
            '"' => {
                quoted = !quoted;
                started = true;
            }
            character if character.is_whitespace() && !quoted => {
                if started {
                    tokens.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            character => {
                current.push(character);
                started = true;
            }
        }
    }
    if started {
        tokens.push(current);
    }
    tokens
}

#[cfg_attr(not(any(target_os = "macos", test)), allow(dead_code))]
fn plist_executable(plist: &str) -> Option<String> {
    let needle = "<key>CFBundleExecutable</key>";
    let rest = plist.get(plist.find(needle)? + needle.len()..)?;
    let start = rest.find("<string>")? + "<string>".len();
    let value = rest.get(start..)?.get(..rest[start..].find("</string>")?)?;
    let value = value.trim();
    if value.is_empty() {
        None
    } else {
        Some(value.to_string())
    }
}

#[cfg(windows)]
mod windows_programs {
    use std::collections::HashMap;
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStrExt;
    use std::path::{Path, PathBuf};

    use windows::Win32::Graphics::Gdi::{
        BITMAPINFO, BITMAPINFOHEADER, CreateCompatibleDC, CreateDIBSection, DIB_RGB_COLORS,
        DeleteDC, DeleteObject, GetDC, RGBQUAD, ReleaseDC, SelectObject,
    };
    use windows::Win32::System::Com::{
        CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx,
        CoUninitialize, IPersistFile, STGM_READ,
    };
    use windows::Win32::UI::Shell::{ExtractIconExW, IShellLinkW, ShellLink};
    use windows::Win32::UI::WindowsAndMessaging::{DI_NORMAL, DestroyIcon, DrawIconEx, HICON};
    use windows::core::{Interface, PCWSTR};

    use super::{
        LaunchProgram, display_path_string, encode_png, program_command, push_program,
        skipped_program_name,
    };

    const ICON_SIZE: i32 = 32;

    pub fn collect(programs: &mut Vec<LaunchProgram>, seen: &mut HashMap<String, usize>) {
        let _com = ComInit::new();
        for (name, path) in builtins() {
            push_target(programs, seen, &name, &path);
        }
        for directory in start_menus() {
            let mut links = Vec::new();
            walk_links(&directory, 0, &mut links);
            for link in links {
                let Some(target) = resolve_link(&link) else {
                    continue;
                };
                let name = link
                    .file_stem()
                    .map(|stem| stem.to_string_lossy().into_owned())
                    .unwrap_or_default();
                push_target(programs, seen, &name, &target);
            }
        }
    }

    pub fn icon_for(path: &Path) -> String {
        super::cached_icon(&super::path_key(&display_path_string(path)), || {
            icon_png(path)
                .map(|bytes| super::data_url(&bytes))
                .unwrap_or_default()
        })
    }

    fn push_target(
        programs: &mut Vec<LaunchProgram>,
        seen: &mut HashMap<String, usize>,
        name: &str,
        path: &Path,
    ) {
        if skipped_executable(path) || !is_launch_target(path) {
            return;
        }
        let display = display_path_string(path);
        let icon = icon_for(path);
        push_program(
            programs,
            seen,
            name,
            &display,
            program_command(&display),
            icon,
        );
    }

    fn builtins() -> Vec<(String, PathBuf)> {
        let mut items = Vec::new();
        if let Some(root) = std::env::var_os("SystemRoot") {
            let root = PathBuf::from(root);
            for (name, relative) in [
                ("File Explorer", r"explorer.exe"),
                ("Notepad", r"System32\notepad.exe"),
                ("Command Prompt", r"System32\cmd.exe"),
                (
                    "Windows PowerShell",
                    r"System32\WindowsPowerShell\v1.0\powershell.exe",
                ),
            ] {
                let path = root.join(relative);
                if path.is_file() {
                    items.push((name.to_string(), path));
                }
            }
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            let terminal = PathBuf::from(local).join(r"Microsoft\WindowsApps\wt.exe");
            if terminal.is_file() {
                items.push(("Windows Terminal".to_string(), terminal));
            }
        }
        items
    }

    fn start_menus() -> Vec<PathBuf> {
        let mut dirs = Vec::new();
        if let Ok(program_data) = std::env::var("ProgramData") {
            dirs.push(PathBuf::from(program_data).join(r"Microsoft\Windows\Start Menu\Programs"));
        }
        if let Ok(app_data) = std::env::var("APPDATA") {
            dirs.push(PathBuf::from(app_data).join(r"Microsoft\Windows\Start Menu\Programs"));
        }
        dirs
    }

    fn walk_links(directory: &Path, depth: usize, links: &mut Vec<PathBuf>) {
        if depth > 6 || links.len() >= 800 {
            return;
        }
        let Ok(entries) = std::fs::read_dir(directory) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                walk_links(&path, depth + 1, links);
                continue;
            }
            let is_link = path
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| extension.eq_ignore_ascii_case("lnk"));
            if is_link {
                links.push(path);
            }
        }
    }

    fn resolve_link(path: &Path) -> Option<PathBuf> {
        let wide = wide_null(path.as_os_str());
        unsafe {
            let link: IShellLinkW =
                CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
            let persist: IPersistFile = link.cast().ok()?;
            persist.Load(PCWSTR(wide.as_ptr()), STGM_READ).ok()?;
            let mut buffer = vec![0u16; 1024];
            link.GetPath(&mut buffer, std::ptr::null_mut(), 0).ok()?;
            let text = string_from_wide(&buffer);
            if text.is_empty() {
                None
            } else {
                Some(PathBuf::from(text))
            }
        }
    }

    fn is_launch_target(path: &Path) -> bool {
        if !path.is_file() {
            return false;
        }
        matches!(
            path.extension()
                .and_then(|extension| extension.to_str())
                .map(|extension| extension.to_ascii_lowercase())
                .as_deref(),
            Some("exe" | "bat" | "cmd" | "com")
        )
    }

    fn skipped_executable(path: &Path) -> bool {
        let Some(name) = path.file_name().and_then(|name| name.to_str()) else {
            return true;
        };
        let name = name.to_ascii_lowercase();
        matches!(
            name.as_str(),
            "uninstall.exe"
                | "unins000.exe"
                | "unins001.exe"
                | "setup.exe"
                | "install.exe"
                | "installer.exe"
                | "installagent.exe"
                | "msiexec.exe"
                | "rundll32.exe"
        ) || skipped_program_name(&name)
    }

    fn icon_png(path: &Path) -> Option<Vec<u8>> {
        let wide = wide_null(path.as_os_str());
        unsafe {
            let mut large = HICON::default();
            let mut small = HICON::default();
            let _count = ExtractIconExW(
                PCWSTR(wide.as_ptr()),
                0,
                Some(&mut large),
                Some(&mut small),
                1,
            );
            let chosen = if !large.0.is_null() { large } else { small };
            let png = if chosen.0.is_null() {
                None
            } else {
                hicon_png(chosen)
            };
            destroy_icon(large);
            if small.0 != large.0 {
                destroy_icon(small);
            }
            png
        }
    }

    fn hicon_png(icon: HICON) -> Option<Vec<u8>> {
        unsafe {
            let screen = GetDC(None);
            let memory = CreateCompatibleDC(Some(screen));
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: ICON_SIZE,
                    biHeight: -ICON_SIZE,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: 0,
                    ..Default::default()
                },
                bmiColors: [RGBQUAD::default()],
            };
            let mut bits: *mut c_void = std::ptr::null_mut();
            let bitmap =
                CreateDIBSection(Some(memory), &info, DIB_RGB_COLORS, &mut bits, None, 0).ok();
            let png = if let Some(bitmap) = bitmap {
                if !bits.is_null() {
                    let previous = SelectObject(memory, bitmap.into());
                    let _ =
                        DrawIconEx(memory, 0, 0, icon, ICON_SIZE, ICON_SIZE, 0, None, DI_NORMAL);
                    let count = (ICON_SIZE * ICON_SIZE * 4) as usize;
                    let pixels = std::slice::from_raw_parts(bits as *const u8, count);
                    let mut rgba = pixels.to_vec();
                    for pixel in rgba.chunks_exact_mut(4) {
                        pixel.swap(0, 2);
                        if pixel[3] == 0 && (pixel[0] | pixel[1] | pixel[2]) != 0 {
                            pixel[3] = 255;
                        }
                    }
                    let _ = SelectObject(memory, previous);
                    let encoded = if rgba.iter().all(|byte| *byte == 0) {
                        None
                    } else {
                        encode_png(ICON_SIZE as u32, ICON_SIZE as u32, &rgba)
                    };
                    let _ = DeleteObject(bitmap.into());
                    encoded
                } else {
                    let _ = DeleteObject(bitmap.into());
                    None
                }
            } else {
                None
            };
            let _ = DeleteDC(memory);
            let _ = ReleaseDC(None, screen);
            png
        }
    }

    fn destroy_icon(icon: HICON) {
        if !icon.0.is_null() {
            unsafe {
                let _ = DestroyIcon(icon);
            }
        }
    }

    fn wide_null(value: &std::ffi::OsStr) -> Vec<u16> {
        value.encode_wide().chain(std::iter::once(0)).collect()
    }

    fn string_from_wide(buffer: &[u16]) -> String {
        let end = buffer
            .iter()
            .position(|unit| *unit == 0)
            .unwrap_or(buffer.len());
        String::from_utf16_lossy(&buffer[..end]).trim().to_string()
    }

    struct ComInit(bool);

    impl ComInit {
        fn new() -> Self {
            let initialized = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
            Self(initialized.is_ok())
        }
    }

    impl Drop for ComInit {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }
}

#[cfg(target_os = "macos")]
mod macos_programs {
    use std::collections::HashMap;
    use std::path::{Path, PathBuf};

    use super::{
        LaunchProgram, display_path_string, open_app_command, plist_executable, push_program,
    };

    pub fn collect(programs: &mut Vec<LaunchProgram>, seen: &mut HashMap<String, usize>) {
        let mut roots = vec![
            PathBuf::from("/Applications"),
            PathBuf::from("/System/Applications"),
        ];
        if let Some(home) = std::env::var_os("HOME") {
            roots.push(PathBuf::from(home).join("Applications"));
        }
        for root in roots {
            collect_dir(&root, 0, programs, seen);
        }
    }

    fn collect_dir(
        directory: &Path,
        depth: usize,
        programs: &mut Vec<LaunchProgram>,
        seen: &mut HashMap<String, usize>,
    ) {
        if depth > 2 {
            return;
        }
        let Ok(entries) = std::fs::read_dir(directory) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let is_app = path
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| extension.eq_ignore_ascii_case("app"));
            if is_app {
                push_app(programs, seen, &path);
                continue;
            }
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                collect_dir(&path, depth + 1, programs, seen);
            }
        }
    }

    fn push_app(programs: &mut Vec<LaunchProgram>, seen: &mut HashMap<String, usize>, app: &Path) {
        if macos_executable(app).is_none() {
            return;
        }
        let Some(name) = app
            .file_stem()
            .map(|stem| stem.to_string_lossy().into_owned())
        else {
            return;
        };
        let display = display_path_string(app);
        push_program(
            programs,
            seen,
            &name,
            &display,
            open_app_command(&display),
            String::new(),
        );
    }

    fn macos_executable(app: &Path) -> Option<PathBuf> {
        let macos = app.join("Contents/MacOS");
        if let Ok(plist) = std::fs::read_to_string(app.join("Contents/Info.plist")) {
            if let Some(name) = plist_executable(&plist) {
                let executable = macos.join(name);
                if executable.is_file() {
                    return Some(executable);
                }
            }
        }
        let stem = app.file_stem()?;
        let guess = macos.join(stem);
        if guess.is_file() {
            return Some(guess);
        }
        std::fs::read_dir(macos)
            .ok()?
            .flatten()
            .map(|entry| entry.path())
            .find(|path| path.is_file())
    }
}

#[cfg(all(unix, not(target_os = "macos")))]
mod linux_programs {
    use std::collections::HashMap;
    use std::path::PathBuf;

    use super::{LaunchProgram, parse_desktop, png_file_icon, program_command, push_program};

    pub fn collect(programs: &mut Vec<LaunchProgram>, seen: &mut HashMap<String, usize>) {
        let mut dirs = vec![
            PathBuf::from("/usr/share/applications"),
            PathBuf::from("/usr/local/share/applications"),
        ];
        if let Some(home) = std::env::var_os("HOME") {
            dirs.push(PathBuf::from(home).join(".local/share/applications"));
        }
        for directory in dirs {
            let Ok(entries) = std::fs::read_dir(&directory) else {
                continue;
            };
            for entry in entries.flatten() {
                let path = entry.path();
                let is_desktop = path
                    .extension()
                    .and_then(|extension| extension.to_str())
                    .is_some_and(|extension| extension == "desktop");
                if !is_desktop {
                    continue;
                }
                let Ok(text) = std::fs::read_to_string(&path) else {
                    continue;
                };
                let Some(launch) = parse_desktop(&text) else {
                    continue;
                };
                let icon = if launch.icon.starts_with('/') {
                    png_file_icon(&launch.icon)
                } else {
                    String::new()
                };
                push_program(
                    programs,
                    seen,
                    &launch.name,
                    &launch.program,
                    program_command(&launch.program),
                    icon,
                );
            }
        }
    }
}

fn cached_icon(key: &str, load: impl FnOnce() -> String) -> String {
    let cache = icon_cache();
    if let Some(icon) = cache
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .get(key)
    {
        return icon.clone();
    }
    let icon = load();
    cache
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .insert(key.to_string(), icon.clone());
    icon
}

fn icon_cache() -> &'static Mutex<HashMap<String, String>> {
    static ICONS: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    ICONS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(test)]
mod tests {
    use super::{
        better_name, desktop_program, open_app_command, parse_desktop, plist_executable,
        program_command, skipped_program_name,
    };

    #[test]
    fn quotes_program_paths_and_keeps_the_path_token() {
        assert_eq!(
            program_command(r"C:\Windows\notepad.exe"),
            r"C:\Windows\notepad.exe {path}"
        );
        assert_eq!(
            program_command(r"C:\Program Files\App\app.exe"),
            r#""C:\Program Files\App\app.exe" {path}"#
        );
        assert_eq!(
            open_app_command("/Applications/Visual Studio Code.app"),
            r#"open -a "/Applications/Visual Studio Code.app" {path}"#
        );
    }

    #[test]
    fn skips_uninstallers_and_keeps_real_programs() {
        assert!(skipped_program_name("Uninstall Cursor"));
        assert!(skipped_program_name("Help"));
        assert!(!skipped_program_name("GitHub Desktop"));
        assert!(!skipped_program_name("Windows PowerShell"));
    }

    #[test]
    fn prefers_the_shorter_program_name() {
        assert!(better_name(
            "Visual Studio Code (User)",
            "Visual Studio Code"
        ));
        assert!(!better_name("Code", "Visual Studio Code"));
    }

    #[test]
    fn reads_a_desktop_exec_line() {
        assert_eq!(desktop_program("nautilus %U").as_deref(), Some("nautilus"));
        assert_eq!(
            desktop_program("env FOO=1 code %F").as_deref(),
            Some("code")
        );
        let parsed = parse_desktop("[Desktop Entry]\nName=Files\nExec=nautilus %U\n").unwrap();
        assert_eq!(parsed.name, "Files");
        assert_eq!(parsed.program, "nautilus");
        assert_eq!(parsed.icon, "");
        assert!(
            parse_desktop("[Desktop Entry]\nName=Hidden\nExec=hidden\nNoDisplay=true\n").is_none()
        );
    }

    #[cfg(windows)]
    #[test]
    fn lists_installed_windows_programs() {
        let programs = super::list_launch_programs();
        assert!(
            programs.iter().any(|program| program.name == "Notepad"),
            "expected Notepad among {} programs",
            programs.len()
        );
        assert!(
            programs
                .iter()
                .any(|program| program.icon.starts_with("data:image/png;base64,"))
        );
        assert!(
            programs
                .iter()
                .all(|program| program.command.contains("{path}"))
        );
    }

    #[test]
    fn reads_a_bundle_executable() {
        let plist = "<key>CFBundleExecutable</key>\n<string>Code</string>";
        assert_eq!(plist_executable(plist).as_deref(), Some("Code"));
    }
}
