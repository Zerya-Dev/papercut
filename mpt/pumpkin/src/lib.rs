use std::io::{BufRead, BufReader, Write};
use std::net::TcpStream;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use pumpkin_plugin_api::events::{
    EventHandler, EventRef, PacketReceivedEvent, ServerTickEndEvent, ServerTickStartEvent,
};
use pumpkin_plugin_api::server::CommandSender;
use pumpkin_plugin_api::{
    Context, EventPriority, Plugin, PluginMetadata, Result, Server, register_plugin,
};
use serde::{Deserialize, Serialize};

const PORT: &str = "MPT_PLUGIN";
const ARRIVAL: Duration = Duration::from_secs(10);
/// The ticker sleeps for the rest of each tick, so ticks have to be short.
const RATE: f32 = 10_000.0;

/// What MPT asks for. Nothing happens in the game between two requests.
#[derive(Deserialize)]
#[serde(rename_all = "snake_case", tag = "do")]
enum Request {
    /// Commands of the console, or of a player.
    Run {
        commands: Vec<String>,
        player: Option<String>,
    },
    /// `packets` have been written to the game port and belong to the first tick. After each tick the players get its
    /// number, counted from `first`.
    Tick {
        ticks: u32,
        packets: u32,
        first: Option<i64>,
        frozen: bool,
    },
    /// Lets the server run by its own clock from now on.
    Open,
}

#[derive(Default, Serialize)]
struct Answer {
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

struct Control {
    requests: BufReader<TcpStream>,
    /// The plugin is loaded in the middle of a tick, and nobody asked for that one.
    stepping: bool,
    ticks_left: u32,
    next_marker: Option<i64>,
    /// Packets of this step that no tick has handled yet.
    packets: u32,
    first_tick: bool,
    frozen: bool,
    open: bool,
}

impl Control {
    fn read(&mut self) -> Request {
        let mut line = String::new();
        match self.requests.read_line(&mut line) {
            Ok(length) if length > 0 => serde_json::from_str(&line).expect("a request of MPT"),
            // MPT is gone, and nobody else needs this server.
            _ => std::process::exit(0),
        }
    }

    fn answer(&mut self, error: Option<String>) {
        let line = serde_json::to_string(&Answer { error }).expect("an answer");
        if self
            .requests
            .get_mut()
            .write_all(format!("{line}\n").as_bytes())
            .is_err()
        {
            std::process::exit(0);
        }
    }
}

static CONTROL: Mutex<Option<Control>> = Mutex::new(None);

struct Guard(MutexGuard<'static, Option<Control>>);

fn control() -> Guard {
    Guard(CONTROL.lock().unwrap_or_else(PoisonError::into_inner))
}

impl std::ops::Deref for Guard {
    type Target = Control;
    fn deref(&self) -> &Control {
        self.0.as_ref().expect("the plugin is connected")
    }
}

impl std::ops::DerefMut for Guard {
    fn deref_mut(&mut self) -> &mut Control {
        self.0.as_mut().expect("the plugin is connected")
    }
}

/// Whether the server still has to read something that players sent. The kernel knows, and Pumpkin does not say.
fn has_unread_packets(port: u16) -> bool {
    let sockets =
        std::fs::read_to_string("/proc/self/net/tcp").expect("the sockets of this process");
    let local = format!("0100007F:{port:04X}");
    sockets.lines().any(|line| {
        let fields: Vec<&str> = line.split_whitespace().collect();
        fields.get(1) == Some(&local.as_str())
            && fields.get(3) == Some(&"01")
            && !fields[4].ends_with(":00000000")
    })
}

struct Gate;

impl EventHandler<ServerTickStartEvent> for Gate {
    async fn handle(&self, server: Server, _: EventRef<'_, ServerTickStartEvent>) {
        loop {
            let request = {
                let mut control = control();
                if control.open {
                    return;
                }
                if control.ticks_left > 0 {
                    control.ticks_left -= 1;
                    return;
                }
                control.read()
            };
            match request {
                Request::Run { commands, player } => {
                    let mut error = None;
                    for command in commands {
                        let sender = match &player {
                            None => CommandSender::Console,
                            Some(name) => match server.get_player_by_name(name) {
                                Some(player) => CommandSender::Player(player),
                                None => {
                                    error = Some(format!("there is no player {name}"));
                                    break;
                                }
                            },
                        };
                        server.execute_command(command, sender).await;
                    }
                    control().answer(error);
                }
                Request::Tick {
                    ticks,
                    packets,
                    first,
                    frozen,
                } => {
                    let deadline = Instant::now() + ARRIVAL;
                    while has_unread_packets(server.get_port()) && Instant::now() < deadline {
                        std::thread::sleep(Duration::from_micros(50));
                    }
                    let mut control = control();
                    if control.frozen != frozen {
                        control.frozen = frozen;
                        server.set_tick_frozen(frozen);
                    }
                    control.stepping = true;
                    control.ticks_left = ticks;
                    control.next_marker = first;
                    control.packets = packets;
                    control.first_tick = true;
                }
                Request::Open => {
                    let mut control = control();
                    control.open = true;
                    control.answer(None);
                }
            }
        }
    }
}

impl EventHandler<PacketReceivedEvent> for Gate {
    async fn handle(&self, _: Server, _: EventRef<'_, PacketReceivedEvent>) {
        let mut control = control();
        control.packets = control.packets.saturating_sub(1);
    }
}

impl EventHandler<ServerTickEndEvent> for Gate {
    async fn handle(&self, server: Server, _: EventRef<'_, ServerTickEndEvent>) {
        let marker = {
            let mut control = control();
            if control.open || !control.stepping {
                return;
            }
            let marker = control.next_marker;
            control.next_marker = marker.map(|tick| tick + 1);
            marker
        };
        if let Some(tick) = marker {
            for player in server.get_all_players() {
                if let Some(player) = player.as_java() {
                    player
                        .send_custom_payload("mpt:tick".to_string(), tick.to_be_bytes().to_vec())
                        .await;
                }
            }
        }
        let mut control = control();
        let missing = if control.first_tick {
            control.packets
        } else {
            0
        };
        control.first_tick = false;
        if missing > 0 {
            control.ticks_left = 0;
            control.stepping = false;
            control.answer(Some(format!(
                "the first tick handled {missing} packets too few"
            )));
        } else if control.ticks_left == 0 {
            control.stepping = false;
            control.answer(None);
        }
    }
}

struct MptPlugin;

impl Plugin for MptPlugin {
    fn new() -> Self {
        Self
    }

    fn metadata(&self) -> PluginMetadata {
        PluginMetadata {
            name: "mpt".into(),
            version: env!("CARGO_PKG_VERSION").into(),
            authors: Vec::new(),
            description: "Lets a tick pass only when MPT asks for one".into(),
            dependencies: Vec::new(),
            permissions: Vec::new(),
        }
    }

    async fn on_load(&self, context: Context) -> Result<()> {
        let port: u16 = std::env::var(PORT)
            .ok()
            .and_then(|port| port.parse().ok())
            .ok_or(format!("{PORT} is no port"))?;
        let socket = TcpStream::connect(("127.0.0.1", port)).map_err(|error| error.to_string())?;
        socket
            .set_nodelay(true)
            .map_err(|error| error.to_string())?;
        *CONTROL.lock().unwrap_or_else(PoisonError::into_inner) = Some(Control {
            requests: BufReader::new(socket),
            stepping: false,
            ticks_left: 0,
            next_marker: None,
            packets: 0,
            first_tick: false,
            frozen: false,
            open: false,
        });
        context.get_server().set_tick_rate(RATE);
        context.register_event_handler::<ServerTickStartEvent, _>(
            Gate,
            EventPriority::Highest,
            true,
        );
        context.register_event_handler::<ServerTickEndEvent, _>(Gate, EventPriority::Lowest, true);
        context.register_event_handler::<PacketReceivedEvent, _>(Gate, EventPriority::Lowest, true);
        Ok(())
    }
}

register_plugin!(MptPlugin);
