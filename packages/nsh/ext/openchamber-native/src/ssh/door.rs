//! The address where the app reaches what is behind an SSH tunnel: its requests and sockets, and what
//! the engine loads itself (pictures, video, sound, web pages). ssh's port is free for any program once
//! ssh let go of it, also between a look at `Way::open` and the connection made after it, and would
//! then be sent a sign-in. The app holds this one until it quits and passes on only what its own ssh took.

use std::{
    collections::HashMap,
    io,
    net::{Shutdown, SocketAddr, TcpListener, TcpStream},
    sync::Mutex,
    time::Duration,
};

use super::{Holder, holder, listens, server_of, windows_connections};

/// Where a door leads.
#[derive(Clone, PartialEq, Eq, Hash)]
struct Led {
    id: String,
    place: String,
    url: String,
    ssh: SocketAddr,
}

static DOORS: Mutex<Option<HashMap<Led, String>>> = Mutex::new(None);

const CONNECT: Duration = Duration::from_secs(1);

/// The app's own address in front of machine `id`'s tunnel, which leads to `place` (`Place::text`) and
/// listens at `at`. It stays the same while those do.
pub(super) fn door(id: &str, place: &str, at: &str) -> Result<String, String> {
    let failed = |error: &dyn std::fmt::Display| format!("No local port for this machine: {error}");
    let ssh = at.trim_start_matches("http://").trim_end_matches('/').parse().map_err(|error| failed(&error))?;
    let led = Led { id: id.to_owned(), place: place.to_owned(), url: at.to_owned(), ssh };
    let mut doors = DOORS.lock().map_err(|error| failed(&error))?;
    let doors = doors.get_or_insert_default();
    if let Some(url) = doors.get(&led) {
        return Ok(url.clone());
    }
    let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|error| failed(&error))?;
    let url = format!("http://{}", listener.local_addr().map_err(|error| failed(&error))?);
    let to = led.clone();
    std::thread::spawn(move || {
        loop {
            let Ok((client, _)) = listener.accept() else {
                std::thread::sleep(Duration::from_millis(100));
                continue;
            };
            let to = to.clone();
            let _ = std::thread::Builder::new().spawn(move || pass(&client, &to));
        }
    });
    doors.insert(led, url.clone());
    Ok(url)
}

impl Led {
    fn holder(&self) -> Option<Holder> {
        holder(&self.id, &self.place, &self.url)
    }

    /// Whether `ssh`, which held the port before a connection was made, took that connection. A living
    /// process is no proof: ssh lets go of its port before it ends. One ssh never opens a port again
    /// that it closed, so if it still listens there, it did all along. On Windows another program can
    /// listen on the same port beside ssh, so there the connection itself (from `client`) must be ssh's.
    fn took(&self, ssh: Holder, client: SocketAddr) -> bool {
        took(ssh.pid, ssh.shared, self.ssh, client) && self.holder() == Some(ssh)
    }
}

/// Whether process `pid` took the connection from `client` to `server`, see `Led::took`.
pub(super) fn took(pid: u32, shared: bool, server: SocketAddr, client: SocketAddr) -> bool {
    if cfg!(windows) {
        windows_connections().is_ok_and(|all| server_of(&all, server, client) == Some(pid))
    } else {
        listens(pid, server.port(), shared) == Ok(true)
    }
}

fn pass(client: &TcpStream, to: &Led) -> io::Result<()> {
    let Some(ssh) = to.holder() else { return Ok(()) };
    let server = TcpStream::connect_timeout(&to.ssh, CONNECT)?;
    if !to.took(ssh, server.local_addr()?) {
        return Ok(());
    }
    // Keys typed in a terminal and the words of an answer are small and must not wait for each other.
    client.set_nodelay(true)?;
    server.set_nodelay(true)?;
    let (mut asked, mut asks) = (client.try_clone()?, server.try_clone()?);
    let asking = std::thread::Builder::new().spawn(move || {
        let _ = io::copy(&mut asked, &mut asks);
        let _ = asks.shutdown(Shutdown::Write);
    })?;
    let _ = io::copy(&mut &server, &mut &*client);
    let _ = client.shutdown(Shutdown::Both);
    let _ = server.shutdown(Shutdown::Both);
    let _ = asking.join();
    Ok(())
}

#[cfg(all(test, unix))]
pub(super) mod tests {
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::{TcpListener, TcpStream},
        pin::pin,
        process::{ChildStdin, ChildStdout, Command, Stdio},
        task::{Context, Poll, Waker},
        time::Duration,
    };

    use super::super::{Way, end_tunnel, hold_tunnel_by, listens, open_tunnel, server_of};
    use super::Led;

    /// Listens as ssh does and answers `clip`. A line on its input makes it let go of the port and live on.
    const SSH: &str = "
import select, socket, sys, time
held = socket.create_server(('127.0.0.1', int(sys.argv[1])))
print(held.getsockname()[1], flush=True)
while True:
    if sys.stdin in select.select([held, sys.stdin], [], [])[0]:
        held.close()
        print('closed', flush=True)
        time.sleep(60)
    client = held.accept()[0]
    client.recv(512)
    client.sendall(b'HTTP/1.1 200 OK\\r\\n\\r\\nclip')
    client.close()
";

    pub(crate) struct Ssh {
        url: String,
        pub(crate) port: u16,
        orders: ChildStdin,
        says: BufReader<ChildStdout>,
    }

    impl Ssh {
        pub(crate) fn start(id: &str, command: &str, port: u16) -> Self {
            let mut child = Command::new("python3").args(["-c", SSH, &port.to_string()])
                .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
            let (orders, mut says) = (child.stdin.take().unwrap(), BufReader::new(child.stdout.take().unwrap()));
            let mut line = String::new();
            says.read_line(&mut line).unwrap();
            let port = line.trim().parse().unwrap();
            let url = format!("http://127.0.0.1:{port}");
            hold_tunnel_by(id, command, &url, child);
            Self { url, port, orders, says }
        }

        pub(crate) fn let_go_of_the_port(&mut self) {
            self.orders.write_all(b"close\n").unwrap();
            let mut line = String::new();
            self.says.read_line(&mut line).unwrap();
            assert_eq!(line.trim(), "closed");
        }
    }

    fn way(id: &str) -> Way {
        match pin!(open_tunnel(id, &|| true)).as_mut().poll(&mut Context::from_waker(Waker::noop())) {
            Poll::Ready(Ok(way)) => way,
            _ => panic!("the tunnel is up"),
        }
    }

    fn ask(door: &str) -> String {
        let mut client = TcpStream::connect(door.trim_start_matches("http://")).unwrap();
        client.set_read_timeout(Some(Duration::from_secs(10))).unwrap();
        let _ = client.write_all(b"GET /api/fs/raw?oc_url_token=secret HTTP/1.1\r\n\r\n");
        let mut answer = String::new();
        let _ = client.read_to_string(&mut answer);
        answer
    }

    /// Everything that programs sent to `stranger` so far.
    pub(crate) fn told(stranger: &TcpListener) -> (usize, Vec<u8>) {
        std::thread::sleep(Duration::from_millis(300));
        stranger.set_nonblocking(true).unwrap();
        let (mut connections, mut bytes) = (0, Vec::new());
        while let Ok((mut stream, _)) = stranger.accept() {
            connections += 1;
            stream.set_nonblocking(false).unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            let _ = stream.read_to_end(&mut bytes);
        }
        (connections, bytes)
    }

    #[test]
    fn a_program_that_takes_the_port_of_an_ended_ssh_gets_nothing_of_the_player() {
        let ssh = Ssh::start("door", "ssh box", 0);
        let address = way("door").url;
        assert_ne!(address, ssh.url);
        assert!(ask(&address).ends_with("clip"));

        end_tunnel("door");
        let stranger = TcpListener::bind(("127.0.0.1", ssh.port)).unwrap();
        for _ in 0..5 {
            assert_eq!(ask(&address), "");
        }
        assert_eq!(told(&stranger), (0, Vec::new()));
        assert!(TcpListener::bind(address.trim_start_matches("http://")).is_err(), "the app holds its own port");

        drop(stranger);
        let _again = Ssh::start("door", "ssh box", ssh.port);
        assert_eq!(way("door").url, address);
        assert!(ask(&address).ends_with("clip"), "the player goes on once ssh is back");
        end_tunnel("door");

        let _other = Ssh::start("door", "ssh other", ssh.port);
        assert_ne!(way("door").url, address);
        assert_eq!(ask(&address), "", "an address made for one machine does not lead to another");
        end_tunnel("door");
    }

    #[test]
    fn a_program_on_the_port_of_an_ssh_that_is_still_ending_is_told_nothing() {
        let mut ssh = Ssh::start("ending", "ssh box", 0);
        let address = way("ending").url;
        assert!(ask(&address).ends_with("clip"));
        ssh.let_go_of_the_port();
        let stranger = TcpListener::bind(("127.0.0.1", ssh.port)).unwrap();
        assert!((way("ending").open)(), "its process lives on");
        for _ in 0..3 {
            assert_eq!(ask(&address), "");
        }
        let (connections, bytes) = told(&stranger);
        assert_eq!((connections, String::from_utf8_lossy(&bytes).as_ref()), (3, ""));
        end_tunnel("ending");
    }

    #[test]
    fn a_connection_made_under_one_ssh_is_not_taken_for_one_of_the_next() {
        let first = Ssh::start("next", "ssh box", 0);
        let led = Led { id: "next".into(), place: way("next").place.unwrap(), url: first.url.clone(), ssh: ([127, 0, 0, 1], first.port).into() };
        let before = led.holder().unwrap();
        let any = ([127, 0, 0, 1], 1).into();
        assert!(led.took(before, any));
        end_tunnel("next");
        assert!(!led.took(before, any));
        let _second = Ssh::start("next", "ssh box", first.port);
        let now = led.holder().unwrap();
        assert_eq!(listens(now.pid, first.port, false), Ok(true));
        assert!(led.took(now, any) && !led.took(before, any));
        end_tunnel("next");
    }

    #[test]
    fn on_windows_a_connection_belongs_to_the_program_that_took_it_and_not_to_every_listener() {
        let table = "\r\n  Proto  Lokale Adresse         Remoteadresse          Status           PID\r
  TCP    127.0.0.1:4100         0.0.0.0:0              ABHÖREN         700\r
  TCP    127.0.0.1:4100         0.0.0.0:0              ABHÖREN         900\r
  TCP    127.0.0.1:4100         127.0.0.1:51001        HERGESTELLT     900\r
  TCP    127.0.0.1:4100         127.0.0.1:5100         HERGESTELLT     700\r
  TCP    127.0.0.1:51001        127.0.0.1:4100         HERGESTELLT     300\r\n";
        let at = |port: u16| ([127, 0, 0, 1], port).into();
        assert_eq!(server_of(table, at(4100), at(51001)), Some(900), "another program beside ssh");
        assert_eq!(server_of(table, at(4100), at(5100)), Some(700));
        assert_eq!(server_of(table, at(4100), at(51002)), None);
    }
}
