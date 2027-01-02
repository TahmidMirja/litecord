use crate::window_sleep;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter,
};

pub const MENU_OPEN: &str = "open_litecord";
pub const MENU_MUTE: &str = "toggle_mute";
pub const MENU_DEAFEN: &str = "toggle_deafen";
pub const MENU_TOGGLE_POTATO: &str = "toggle_potato";
pub const MENU_QUIT: &str = "quit_litecord";

pub fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let open_item = MenuItem::with_id(app, MENU_OPEN, "Open LiteCord", true, None::<&str>)?;
    let mute_item = MenuItem::with_id(app, MENU_MUTE, "Toggle Mute", true, None::<&str>)?;
    let deaf_item = MenuItem::with_id(app, MENU_DEAFEN, "Toggle Deafen", true, None::<&str>)?;
    let potato_item = MenuItem::with_id(app, MENU_TOGGLE_POTATO, "Toggle Potato Mode", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, MENU_QUIT, "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&open_item, &mute_item, &deaf_item, &potato_item, &sep, &quit_item],
    )?;

    let mut builder = TrayIconBuilder::with_id("litecord-tray")
        .menu(&menu)
        .tooltip("LiteCord")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            MENU_OPEN => window_sleep::wake_from_tray(app),
            MENU_MUTE => {
                let _ = app.emit("litecord://toggle-mute", ());
            }
            MENU_DEAFEN => {
                let _ = app.emit("litecord://toggle-deafen", ());
            }
            MENU_TOGGLE_POTATO => {
                let _ = app.emit("litecord://toggle-potato", ());
            }
            MENU_QUIT => {
                crate::hotkeys::unregister_all(app);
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
                window_sleep::wake_from_tray(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}
