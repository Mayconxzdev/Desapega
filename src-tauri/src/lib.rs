mod boot_proof;
mod sidecar_health;
use sidecar_health::HeartbeatMonitor;
use std::fs::OpenOptions;
use std::io::Write;
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, atomic::{AtomicBool, Ordering}};
use std::time::Duration;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager, RunEvent, WindowEvent};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

const SIDECAR_PORT: u16 = 4177;

struct SidecarState(Mutex<Option<Child>>, AtomicBool);

/// Retorna o diretório de dados padrão no Windows (`%LOCALAPPDATA%\Desapega`).
fn get_data_dir() -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(local_app_data).join("Desapega")
    } else {
        std::env::temp_dir().join("Desapega")
    }
}

/// Remove prefixo extended-length `\\?\` do Windows para evitar falhas em `current_dir`/`node.exe`.
fn strip_unc_prefix(path: PathBuf) -> PathBuf {
    let s = path.to_string_lossy();
    if let Some(stripped) = s.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path
    }
}

/// Escreve uma linha de diagnóstico em `%LOCALAPPDATA%\Desapega\sidecar-boot.log`.
fn log_boot(data_dir: &PathBuf, msg: &str) {
    let _ = std::fs::create_dir_all(data_dir);
    let log_path = data_dir.join("sidecar-boot.log");
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&log_path) {
        let _ = writeln!(file, "[desapega-tauri] {}", msg);
    }
}

/// Resolve o executável Node e o script do servidor (empacotado ou desenvolvimento).
fn resolve_sidecar_paths(app: &tauri::AppHandle, data_dir: &PathBuf) -> (PathBuf, PathBuf, PathBuf) {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            candidates.push(strip_unc_prefix(exe_dir.join("sidecar")));
        }
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(strip_unc_prefix(res_dir.join("sidecar")));
    }

    for sidecar_dir in candidates {
        let bundled_node = sidecar_dir.join("node.exe");
        let bundled_server = sidecar_dir.join("server.mjs");
        log_boot(
            data_dir,
            &format!(
                "checking sidecar_dir={} node_exists={} server_exists={}",
                sidecar_dir.display(),
                bundled_node.exists(),
                bundled_server.exists()
            ),
        );
        if bundled_node.exists() && bundled_server.exists() {
            return (bundled_node, bundled_server, sidecar_dir);
        }
    }

    // Fallback para desenvolvimento (`cargo tauri dev`)
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let repo_root = strip_unc_prefix(manifest_dir.parent().unwrap_or(&manifest_dir).to_path_buf());
    let dev_server = repo_root.join("src").join("server.js");
    log_boot(
        data_dir,
        &format!("falling back to dev server={}", dev_server.display()),
    );
    (PathBuf::from("node"), dev_server, repo_root)
}

/// Inicia o processo sidecar Node.js em segundo plano (sem janela de console).
fn spawn_sidecar(app: &tauri::AppHandle) -> Result<(Child, [u8; 32]), String> {
    let secret = boot_proof::random_secret()?;
    let addr: SocketAddr = ([127,0,0,1], SIDECAR_PORT).into();
    if TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok() {
        return Err("Porta local ocupada; inicialização recusada.".into());
    }
    let data_dir = strip_unc_prefix(get_data_dir());
    let _ = std::fs::create_dir_all(&data_dir);
    let (node_exe, server_script, work_dir) = resolve_sidecar_paths(app, &data_dir);

    log_boot(
        &data_dir,
        &format!(
            "spawning node={} script={} cwd={} data_dir={}",
            node_exe.display(),
            server_script.display(),
            work_dir.display(),
            data_dir.display()
        ),
    );

    let log_file_out = OpenOptions::new()
        .create(true)
        .append(true)
        .open(data_dir.join("sidecar-boot.log"))
        .ok();
    let log_file_err = log_file_out.as_ref().and_then(|f| f.try_clone().ok());

    let mut cmd = Command::new(&node_exe);
    cmd.arg(&server_script)
        .current_dir(&work_dir)
        .env("DESAPEGA_PACKAGED", "1")
        .env("DESAPEGA_DATA_DIR", &data_dir)
        .env("DESAPEGA_PORT", SIDECAR_PORT.to_string())
        .env("DESAPEGA_HOST", "127.0.0.1")
        .env("DESAPEGA_BOOT_SECRET", boot_proof::hex(&secret))
        .stdin(Stdio::null())
        .stdout(log_file_out.map(Stdio::from).unwrap_or_else(Stdio::null))
        .stderr(log_file_err.map(Stdio::from).unwrap_or_else(Stdio::null));

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    match cmd.spawn() {
        Ok(child) => {
            log_boot(&data_dir, &format!("sidecar spawned pid={}", child.id()));
            Ok((child, secret))
        }
        Err(e) => {
            let msg = format!("Falha ao iniciar sidecar ({}): {}", node_exe.display(), e);
            log_boot(&data_dir, &msg);
            Err(msg)
        }
    }
}

/// Encerra a árvore de processos do sidecar com segurança (evita bloqueio de .exe na desinstalação/atualização).
fn terminate_owned_child(child: &mut Child) {
    let pid = child.id();
    #[cfg(windows)]
    {
        let mut tk = Command::new("taskkill");
        tk.args(["/F", "/T", "/PID", &pid.to_string()])
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW);
        let _ = tk.status();
    }
    let _ = child.kill();
    let _ = child.wait();
    let _ = std::fs::remove_file(get_data_dir().join(format!("runtime-heartbeat-{}.txt", pid)));
}

fn kill_sidecar(state: &SidecarState) {
    state.1.store(true, Ordering::SeqCst);
    if let Ok(mut guard) = state.0.lock() {
        if let Some(mut child) = guard.take() {
            terminate_owned_child(&mut child);
        }
    }
}

/// Bounded restart of the owned sidecar, never an arbitrary process using the port.
fn supervise_sidecar(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut failures = 0u32;
        let mut healthy_since = std::time::Instant::now();
        let mut heartbeat = HeartbeatMonitor::new(healthy_since, Duration::from_secs(120));
        loop {
            std::thread::sleep(Duration::from_secs(3));
            let state = app.state::<SidecarState>();
            if state.1.load(Ordering::SeqCst) { break; }
            let mut guard = match state.0.lock() {
                Ok(guard) => guard,
                Err(_) => break,
            };
            if state.1.load(Ordering::SeqCst) { break; }
            if let Some(child) = guard.as_mut() {
                match child.try_wait() {
                    Ok(None) => {
                        let file = get_data_dir().join(format!("runtime-heartbeat-{}.txt", child.id()));
                        let sequence = std::fs::read_to_string(file).ok().and_then(|s| s.trim().parse::<u64>().ok());
                        if heartbeat.observe(sequence, std::time::Instant::now()) {
                            log_boot(&get_data_dir(), "supervisor: owned sidecar heartbeat stalled");
                            terminate_owned_child(child);
                            *guard = None;
                        } else {
                            if sequence.is_some() && healthy_since.elapsed() > Duration::from_secs(120) { failures = 0; }
                            continue;
                        }
                    },
                    Ok(Some(_)) => { *guard = None; },
                    Err(e) => {
                        log_boot(&get_data_dir(), &format!("supervisor wait error: {}",e));
                        break;
                    }
                }
            }
            if failures >= 3 {
                log_boot(&get_data_dir(), "supervisor stopped: restart limit reached");
                let _ = app.emit("sidecar-recovery-failed", ());
                break;
            }
            // Do not interfere with another application listening on this port.
            let addr: SocketAddr = ([127,0,0,1], SIDECAR_PORT).into();
            if TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok() {
                log_boot(&get_data_dir(), "supervisor stopped: local port occupied");
                break;
            }
            failures += 1;
            match spawn_sidecar(&app) {
                Ok((child, secret)) => {
                    let pid = child.id();
                    *guard = Some(child);
                    healthy_since = std::time::Instant::now();
                    heartbeat = HeartbeatMonitor::new(healthy_since, Duration::from_secs(120));
                    log_boot(&get_data_dir(), &format!("supervisor restarted sidecar attempt {}",failures));
                    wait_and_navigate(app.clone(), pid, secret);
                },
                Err(e) => log_boot(&get_data_dir(), &format!("supervisor restart failed: {}",e)),
            }
        }
    });
}

/// Aguarda o servidor HTTP local ficar pronto antes de navegar a WebView.
fn wait_and_navigate(app: tauri::AppHandle, pid: u32, secret: [u8; 32]) {
    std::thread::spawn(move || {
        let addr: SocketAddr = ([127, 0, 0, 1], SIDECAR_PORT).into();
        for _ in 0..60 {
            let state = app.state::<SidecarState>();
            if state.1.load(Ordering::SeqCst) { return; }
            if boot_proof::verify_server(addr, &secret, pid) {
                let mut guard = match state.0.lock() { Ok(g) => g, Err(_) => return };
                let owned = match guard.as_mut() {
                    Some(child) if child.id() == pid => matches!(child.try_wait(), Ok(None)),
                    _ => false,
                };
                if !owned { return; }
                if let Some(win) = app.get_webview_window("main") {
                    if let Ok(url) = format!("http://127.0.0.1:{}", SIDECAR_PORT).parse() {
                        let _ = win.navigate(url);
                    }
                }
                return;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        log_boot(&get_data_dir(), "sidecar: prova de identidade não confirmada; navegação recusada");
        let _ = app.emit("sidecar-recovery-failed", ());
    });
}

#[tauri::command]
fn get_autostart() -> bool {
    #[cfg(windows)]
    {
        let mut cmd = Command::new("reg");
        cmd.args([
            "query",
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
            "/v",
            "Desapega",
        ])
        .creation_flags(CREATE_NO_WINDOW);
        return cmd.status().map(|s| s.success()).unwrap_or(false);
    }
    #[cfg(not(windows))]
    false
}

#[tauri::command]
fn set_autostart(enabled: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        if enabled {
            let exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let val = format!("\"{}\"", exe.display());
            let mut cmd = Command::new("reg");
            cmd.args([
                "add",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "Desapega",
                "/t",
                "REG_SZ",
                "/d",
                &val,
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW);
            let status = cmd.status().map_err(|e| e.to_string())?;
            if !status.success() {
                return Err("Falha ao registrar inicialização no Windows.".into());
            }
        } else {
            let mut cmd = Command::new("reg");
            cmd.args([
                "delete",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                "Desapega",
                "/f",
            ])
            .creation_flags(CREATE_NO_WINDOW);
            let _ = cmd.status();
        }
    }
    Ok(())
}

#[tauri::command]
fn open_free_cloud_portal() -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("explorer.exe").arg("https://openrouter.ai/keys")
            .spawn().map_err(|_| "Não foi possível abrir o navegador.".to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    { Err("Abra https://openrouter.ai/keys no navegador.".into()) }
}

#[tauri::command]
fn open_free_cloud_auth(url: String) -> Result<(), String> {
    let parsed = tauri::Url::parse(&url).map_err(|_| "Endereço de autorização inválido.".to_string())?;
    if url.len() > 4096 || parsed.scheme() != "https" || parsed.host_str() != Some("openrouter.ai")
        || parsed.path() != "/auth" || parsed.port().is_some() || !parsed.username().is_empty()
        || parsed.password().is_some() || parsed.fragment().is_some() {
        return Err("Endereço de autorização inválido.".into());
    }
    #[cfg(windows)]
    {
        Command::new("explorer.exe").arg(parsed.as_str()).spawn()
            .map_err(|_| "Não foi possível abrir o navegador.".to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    { Err("Abra a autorização no navegador.".into()) }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(SidecarState(Mutex::new(None), AtomicBool::new(false)))
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![get_autostart, set_autostart, open_free_cloud_portal, open_free_cloud_auth])
        .setup(|app| {
            // Inicia sidecar Node.js
            match spawn_sidecar(app.handle()) {
                Ok((child, secret)) => {
                    let pid = child.id();
                    let state = app.state::<SidecarState>();
                    if let Ok(mut guard) = state.0.lock() {
                        *guard = Some(child);
                    }
                    wait_and_navigate(app.handle().clone(), pid, secret);
                }
                Err(err) => {
                    eprintln!("[desapega-tauri] {}", err);
                }
            }

            supervise_sidecar(app.handle().clone());

            // Configura ícone e menu na bandeja do sistema (System Tray)
            let open_item = MenuItem::with_id(app, "open", "Abrir Desapega", true, None::<&str>)?;
            let pause_item = MenuItem::with_id(
                app,
                "toggle_pause",
                "Pausar / Retomar automação",
                true,
                None::<&str>,
            )?;
            let quit_item = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &pause_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("Desapega — Assistente de Vendas")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                    "toggle_pause" => {
                        let _ = app.emit("tray-toggle-pause", ());
                    }
                    "quit" => {
                        let state = app.state::<SidecarState>();
                        kill_sidecar(&state);
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.unminimize();
                            let _ = win.set_focus();
                        }
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            // Minimizar para a bandeja ao fechar a janela sem interromper a automação
            if let WindowEvent::CloseRequested { api, .. } = event {
                let _ = window.hide();
                api.prevent_close();
            }
        })
        .build(tauri::generate_context!())
        .expect("Falha ao construir aplicação Tauri do Desapega");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<SidecarState>();
            kill_sidecar(&state);
        }
    });
}
