//! Global shortcuts through the XDG desktop portal, for GNOME on Wayland.
//!
//! GNOME runs custom shortcut commands without an activation token, so a popup
//! opened by one is denied focus and ends up behind the active window. Shortcuts
//! bound through the portal deliver a token with every key press.
//!
//! GNOME asks the user to approve the shortcuts once and remembers the answer.

use crate::linux_shortcut_manager;
use crate::session;
use futures_lite::StreamExt;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use zbus::message::Type;
use zbus::zvariant::{ObjectPath, OwnedObjectPath, OwnedValue, Value};
use zbus::{Connection, MatchRule, MessageStream, Proxy};

/// Matches the installed desktop file, which is how the portal identifies apps.
const APP_ID: &str = "win11-clipboard-history";
const PORTAL: &str = "org.freedesktop.portal.Desktop";
const PORTAL_PATH: &str = "/org/freedesktop/portal/desktop";
const SHORTCUTS: &str = "org.freedesktop.portal.GlobalShortcuts";
/// Lets GNOME release the old custom shortcuts' keys before they are bound again.
const KEY_RELEASE_DELAY: Duration = Duration::from_millis(500);

/// While a shortcut is held, GNOME activates it again at the keyboard's repeat
/// rate. Presses closer together than this, without a release, are repeats.
const REPEAT_WINDOW: Duration = Duration::from_secs(1);

/// Whether the portal currently delivers the shortcuts.
static ACTIVE: AtomicBool = AtomicBool::new(false);

type Options<'a> = HashMap<&'a str, Value<'a>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Toggle,
    Emoji,
}

#[derive(Debug)]
pub enum Event {
    /// The shortcut was pressed. Carries the token that lets a window take focus.
    Pressed(Action, Option<String>),
    Released(Action),
}

/// Tells new presses from the repeats of a held shortcut.
#[derive(Default)]
struct HeldKey(Option<(Action, Instant)>);

impl HeldKey {
    /// Returns whether this is a new press.
    fn press(&mut self, action: Action, now: Instant) -> bool {
        let repeated = self
            .0
            .is_some_and(|(held, last)| held == action && now.duration_since(last) < REPEAT_WINDOW);
        self.0 = Some((action, now));
        !repeated
    }

    fn release(&mut self) {
        self.0 = None;
    }
}

const BINDINGS: &[(&str, Action, &str, &str)] = &[
    ("toggle", Action::Toggle, "LOGO+v", "Open clipboard history"),
    (
        "toggle-alt",
        Action::Toggle,
        "CTRL+ALT+v",
        "Open clipboard history (alternative)",
    ),
    (
        "emoji",
        Action::Emoji,
        "LOGO+period",
        "Open the emoji picker",
    ),
];

fn action_for(id: &str) -> Option<Action> {
    BINDINGS
        .iter()
        .find(|(binding, ..)| *binding == id)
        .map(|(_, action, ..)| *action)
}

fn is_gnome() -> bool {
    std::env::var("XDG_CURRENT_DESKTOP")
        .unwrap_or_default()
        .split(':')
        .any(|name| name.eq_ignore_ascii_case("gnome"))
}

/// Custom shortcuts must not be registered while this is true: they would take
/// the same keys and open the popup without focus.
pub fn is_active() -> bool {
    ACTIVE.load(Ordering::Relaxed)
}

/// Binds the shortcuts and calls `on_event` for every press and release. Does
/// nothing outside GNOME on Wayland. Returns when the shortcuts were not approved
/// or the portal cannot be used.
pub async fn run(on_event: impl FnMut(Event)) -> zbus::Result<()> {
    let result = listen(on_event).await;
    ACTIVE.store(false, Ordering::Relaxed);
    result
}

async fn listen(mut on_event: impl FnMut(Event)) -> zbus::Result<()> {
    if !session::is_wayland() || !is_gnome() {
        return Ok(());
    }

    let connection = Connection::session().await?;
    let mut key_events = MessageStream::for_match_rule(
        MatchRule::builder()
            .msg_type(Type::Signal)
            .sender(PORTAL)?
            .interface(SHORTCUTS)?
            .build(),
        &connection,
        None,
    )
    .await?;
    let mut portal_restarts = MessageStream::for_match_rule(
        MatchRule::builder()
            .msg_type(Type::Signal)
            .sender("org.freedesktop.DBus")?
            .member("NameOwnerChanged")?
            .arg(0, PORTAL)?
            .build(),
        &connection,
        None,
    )
    .await?;

    register_app(&connection).await;
    let Some(session) = bind(&connection).await? else {
        eprintln!("[Portal] Shortcuts were not approved, keeping the custom shortcuts");
        return Ok(());
    };

    // Only now that there is a replacement: drop the custom shortcuts, which
    // hold the same keys, and bind again to claim the keys they release.
    let removed = tokio::task::spawn_blocking(linux_shortcut_manager::remove_gnome_shortcuts)
        .await
        .unwrap_or(false);
    if removed {
        println!("[Portal] Replaced the GNOME custom shortcuts");
        let session = Proxy::new(
            &connection,
            PORTAL,
            session,
            "org.freedesktop.portal.Session",
        )
        .await?;
        session.call::<_, _, ()>("Close", &()).await?;
        tokio::time::sleep(KEY_RELEASE_DELAY).await;
        bind(&connection).await?;
    }
    ACTIVE.store(true, Ordering::Relaxed);
    println!("[Portal] Global shortcuts are active");

    let mut held = HeldKey::default();
    loop {
        tokio::select! {
            Some(message) = key_events.next() => {
                let message = message?;
                let header = message.header();
                let pressed = match header.member().map(|member| member.as_str()) {
                    Some("Activated") => true,
                    Some("Deactivated") => false,
                    _ => continue,
                };
                let body = message.body();
                let (_, id, _, options): (
                    ObjectPath<'_>,
                    String,
                    u64,
                    HashMap<String, OwnedValue>,
                ) = body.deserialize()?;
                let Some(action) = action_for(&id) else {
                    continue;
                };
                if !pressed {
                    held.release();
                    on_event(Event::Released(action));
                } else if held.press(action, Instant::now()) {
                    let token = options
                        .get("activation_token")
                        .and_then(|token| <&str>::try_from(token).ok())
                        .map(str::to_owned);
                    on_event(Event::Pressed(action, token));
                }
            }
            Some(message) = portal_restarts.next() => {
                let message = message?;
                let body = message.body();
                let (_, _, new_owner): (String, String, String) = body.deserialize()?;
                if !new_owner.is_empty() {
                    println!("[Portal] The desktop portal restarted, binding again");
                    register_app(&connection).await;
                    bind(&connection).await?;
                }
            }
            else => return Ok(()),
        }
    }
}

/// Tells the portal which app this is. Portals without the registry derive it
/// from the systemd scope the desktop started the app in.
async fn register_app(connection: &Connection) {
    let result = connection
        .call_method(
            Some(PORTAL),
            PORTAL_PATH,
            Some("org.freedesktop.host.portal.Registry"),
            "Register",
            &(APP_ID, Options::new()),
        )
        .await;
    if let Err(e) = result {
        eprintln!("[Portal] Could not register the app: {}", e);
    }
}

/// Creates a session with all shortcuts bound. `None` if the user declined.
async fn bind(connection: &Connection) -> zbus::Result<Option<OwnedObjectPath>> {
    let portal = Proxy::new(connection, PORTAL, PORTAL_PATH, SHORTCUTS).await?;

    let token = request_token();
    let options = Options::from([
        ("handle_token", Value::from(token.clone())),
        ("session_handle_token", Value::from(request_token())),
    ]);
    let Some(mut created) = request(&portal, &token, "CreateSession", &(options,)).await? else {
        return Ok(None);
    };
    let session = created
        .remove("session_handle")
        .and_then(|handle| String::try_from(handle).ok())
        .ok_or_else(|| zbus::Error::Failure("The portal returned no session".into()))?;
    let session = OwnedObjectPath::try_from(session)?;

    let shortcuts: Vec<(&str, Options)> = BINDINGS
        .iter()
        .map(|(id, _, trigger, description)| {
            let options = Options::from([
                ("description", Value::from(*description)),
                ("preferred_trigger", Value::from(*trigger)),
            ]);
            (*id, options)
        })
        .collect();
    let token = request_token();
    let options = Options::from([("handle_token", Value::from(token.clone()))]);
    let bound = request(
        &portal,
        &token,
        "BindShortcuts",
        &(&session, shortcuts, "", options),
    )
    .await?;
    Ok(bound.map(|_| session))
}

fn request_token() -> String {
    format!("clipboard_{}", uuid::Uuid::new_v4().simple())
}

/// Calls a portal method and waits for its response, which arrives as a signal.
/// `None` if the user declined. There is no timeout: the user may take a while.
async fn request<B>(
    portal: &Proxy<'_>,
    token: &str,
    method: &str,
    body: &B,
) -> zbus::Result<Option<HashMap<String, OwnedValue>>>
where
    B: serde::Serialize + zbus::zvariant::DynamicType,
{
    let connection = portal.connection();
    let sender = connection
        .unique_name()
        .map(|name| name.trim_start_matches(':').replace('.', "_"))
        .unwrap_or_default();
    // Listen before calling, so that a quick response is not missed.
    let mut responses = MessageStream::for_match_rule(
        MatchRule::builder()
            .msg_type(Type::Signal)
            .sender(PORTAL)?
            .interface("org.freedesktop.portal.Request")?
            .member("Response")?
            .path(format!("{PORTAL_PATH}/request/{sender}/{token}"))?
            .build(),
        connection,
        None,
    )
    .await?;
    portal.call_method(method, body).await?;

    let message = responses
        .next()
        .await
        .ok_or_else(|| zbus::Error::Failure("The portal connection was closed".into()))??;
    let (code, results): (u32, HashMap<String, OwnedValue>) = message.body().deserialize()?;
    Ok((code == 0).then_some(results))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shortcut_ids_map_to_actions() {
        assert_eq!(action_for("toggle"), Some(Action::Toggle));
        assert_eq!(action_for("toggle-alt"), Some(Action::Toggle));
        assert_eq!(action_for("emoji"), Some(Action::Emoji));
        assert_eq!(action_for("unknown"), None);
    }

    #[test]
    fn repeats_of_a_held_shortcut_are_ignored() {
        let start = Instant::now();
        let at = |ms| start + Duration::from_millis(ms);
        let mut held = HeldKey::default();
        assert!(held.press(Action::Toggle, at(0)));
        assert!(!held.press(Action::Toggle, at(500)));
        assert!(!held.press(Action::Toggle, at(1400)));
        assert!(held.press(Action::Emoji, at(1430)));

        held.release();
        assert!(held.press(Action::Emoji, at(1500)));
        // A lost release must not disable the shortcut.
        assert!(held.press(Action::Emoji, at(2600)));
    }
}
