//! embed-producer: a stand-in for Chromium's Ozone platform (M0).
//!
//! Listens on a SOCK_SEQPACKET socket and serves the host one connection at a
//! time over the embed protocol (mirin `docs/metal.md`, "Embedded surfaces";
//! `crates/mirin-metal/src/embed/protocol.rs`). It draws frames into three
//! linear ARGB8888 GBM buffers with the CPU, at the size the host
//! configures: moving bands (scrolled by the wheel), a dot under the
//! pointer, and a ring where it was clicked. So it shows that buffers arrive,
//! that sizes and input come back, and how fast.
//!
//! Usage: embed-producer [socket] (default $XDG_RUNTIME_DIR/embed-producer.sock)
//! EMBED_RENDER_NODE picks the GPU (default /dev/dri/renderD128).
//!
//! The CPU writes through gbm_bo_map, and Mesa may copy that to the buffer on
//! the GPU after unmap: a frame can show a moment early. Chromium's platform
//! will send a fence instead.

use std::fs::File;
use std::io::IoSliceMut;
use std::mem::MaybeUninit;
use std::os::fd::{AsFd, OwnedFd};
use std::time::{Duration, Instant};

use gbm::{BufferObject, BufferObjectFlags, Device, Format, Modifier};
use rustix::event::{PollFd, PollFlags, Timespec, poll};
use rustix::net::{
    AddressFamily, RecvAncillaryBuffer, RecvFlags, SendAncillaryBuffer, SendAncillaryMessage,
    SendFlags, SocketAddrUnix, SocketFlags, SocketType,
};

const FRAME: Duration = Duration::from_micros(16_667);
const BUFFERS: usize = 3;
const ARGB8888: u32 = u32::from_le_bytes(*b"AR24");

struct Buffer {
    id: u64,
    bo: BufferObject<()>,
    /// The host still reads it.
    held: bool,
}

struct Scene {
    width: u32,
    height: u32,
    scale: f32,
    pointer: Option<(f32, f32)>,
    clicks: Vec<(f32, f32, Instant)>,
    scroll: f32,
    focused: bool,
}

fn put_u32(out: &mut Vec<u8>, value: u32) {
    out.extend_from_slice(&value.to_le_bytes());
}

fn put_u64(out: &mut Vec<u8>, value: u64) {
    out.extend_from_slice(&value.to_le_bytes());
}

fn f32_at(bytes: &[u8], index: usize) -> f32 {
    f32::from_bits(u32_at(bytes, index))
}

fn u32_at(bytes: &[u8], index: usize) -> u32 {
    let start = 4 + index * 4;
    u32::from_le_bytes(bytes[start..start + 4].try_into().expect("4 bytes"))
}

fn send(socket: &OwnedFd, packet: &[u8], fd: Option<&OwnedFd>) -> rustix::io::Result<()> {
    let mut space = [MaybeUninit::uninit(); rustix::cmsg_space!(ScmRights(1))];
    let mut ancillary = SendAncillaryBuffer::new(&mut space);
    let fds;
    if let Some(fd) = fd {
        fds = [fd.as_fd()];
        ancillary.push(SendAncillaryMessage::ScmRights(&fds));
    }
    rustix::net::sendmsg(
        socket,
        &[std::io::IoSlice::new(packet)],
        &mut ancillary,
        SendFlags::NOSIGNAL,
    )?;
    Ok(())
}

/// Draws the scene at `now` into `bo`.
fn draw(bo: &mut BufferObject<()>, scene: &Scene, start: Instant, now: Instant) -> std::io::Result<()> {
    let (width, height) = (scene.width, scene.height);
    let t = (now - start).as_secs_f32();
    bo.map_mut(0, 0, width, height, |map| {
        let stride = map.stride() as usize;
        let pixels = map.buffer_mut();
        let band = 48.0 * scene.scale;
        for y in 0..height as usize {
            let row = &mut pixels[y * stride..y * stride + width as usize * 4];
            let shade = ((y as f32 + scene.scroll * scene.scale + t * 60.0) / band) as i32;
            let (r, g, b) = if shade % 2 == 0 { (0xf6, 0xf4, 0xef) } else { (0x4a, 0x9a, 0x7e) };
            for x in 0..width as usize {
                let edge = x < 4 || y < 4 || x + 4 >= width as usize || y + 4 >= height as usize;
                let (r, g, b) = if edge { (0x3d, 0x7a, 0xb0) } else { (r, g, b) };
                row[x * 4..x * 4 + 4].copy_from_slice(&[b, g, r, 0xff]);
            }
        }
        let mut disc = |cx: f32, cy: f32, radius: f32, ring: bool, color: [u8; 4]| {
            let (cx, cy, radius) = (cx * scene.scale, cy * scene.scale, radius * scene.scale);
            let x0 = (cx - radius).max(0.0) as usize;
            let x1 = ((cx + radius) as usize).min(width as usize);
            let y0 = (cy - radius).max(0.0) as usize;
            let y1 = ((cy + radius) as usize).min(height as usize);
            for y in y0..y1 {
                for x in x0..x1 {
                    let distance = ((x as f32 - cx).powi(2) + (y as f32 - cy).powi(2)).sqrt();
                    let inside = if ring {
                        (distance - radius + 3.0 * scene.scale).abs() < 2.0 * scene.scale
                    } else {
                        distance < radius
                    };
                    if inside {
                        pixels[y * stride + x * 4..y * stride + x * 4 + 4].copy_from_slice(&color);
                    }
                }
            }
        };
        for (x, y, at) in &scene.clicks {
            let age = (now - *at).as_secs_f32();
            disc(*x, *y, 10.0 + age * 120.0, true, [0x6f, 0x59, 0xd0, 0xff]);
        }
        if let Some((x, y)) = scene.pointer {
            let color = if scene.focused { [0x26, 0x2b, 0x28, 0xff] } else { [0x9b, 0x98, 0x90, 0xff] };
            disc(x, y, 8.0, false, color);
        }
    })?;
    Ok(())
}

/// Serves one host until it goes.
fn serve(gpu: &Device<File>, socket: &OwnedFd) -> rustix::io::Result<()> {
    let mut hello = Vec::new();
    put_u32(&mut hello, 1);
    put_u32(&mut hello, 1);
    send(socket, &hello, None)?;
    let start = Instant::now();
    let mut scene = Scene {
        width: 0,
        height: 0,
        scale: 1.0,
        pointer: None,
        clicks: Vec::new(),
        scroll: 0.0,
        focused: false,
    };
    let mut buffers: Vec<Buffer> = Vec::new();
    let mut next_id = 1u64;
    let mut sequence = 0u64;
    let mut next_frame = Instant::now();
    let mut sent = 0u32;
    let (mut moves, mut scrolled) = (0u32, 0f32);
    let mut window = Instant::now();
    loop {
        let wait = next_frame.saturating_duration_since(Instant::now());
        let timeout = Timespec::try_from(wait).ok();
        let mut fds = [PollFd::new(socket, PollFlags::IN)];
        poll(&mut fds, timeout.as_ref())?;
        if fds[0].revents().intersects(PollFlags::HUP | PollFlags::ERR) {
            return Ok(());
        }
        if fds[0].revents().contains(PollFlags::IN) {
            let mut bytes = [0u8; 64];
            let mut space = [MaybeUninit::uninit(); rustix::cmsg_space!(ScmRights(1))];
            let mut ancillary = RecvAncillaryBuffer::new(&mut space);
            let message = rustix::net::recvmsg(
                socket,
                &mut [IoSliceMut::new(&mut bytes)],
                &mut ancillary,
                RecvFlags::DONTWAIT,
            )?;
            if message.bytes == 0 {
                return Ok(());
            }
            let packet = &bytes[..message.bytes];
            match u32::from_le_bytes(packet[..4].try_into().expect("a kind")) {
                16 => {
                    let (width, height, scale) = (u32_at(packet, 0), u32_at(packet, 1), f32_at(packet, 2));
                    if (width, height) != (scene.width, scene.height) {
                        eprintln!("[embed-producer] configured {width}x{height} at {scale}");
                        for buffer in buffers.drain(..) {
                            let mut retire = Vec::new();
                            put_u32(&mut retire, 3);
                            put_u64(&mut retire, buffer.id);
                            send(socket, &retire, None)?;
                        }
                    }
                    (scene.width, scene.height, scene.scale) = (width, height, scale);
                }
                17 => {
                    let id = u64::from_le_bytes(packet[4..12].try_into().expect("an id"));
                    if let Some(buffer) = buffers.iter_mut().find(|buffer| buffer.id == id) {
                        buffer.held = false;
                    }
                }
                18 => {
                    let (action, x, y) = (u32_at(packet, 0), f32_at(packet, 2), f32_at(packet, 3));
                    match action {
                        0 => {
                            scene.pointer = Some((x, y));
                            moves += 1;
                        }
                        1 => {
                            eprintln!(
                                "[embed-producer] button {} down at {x:.0},{y:.0} ({} clicks, modifiers {:#x})",
                                u32_at(packet, 1),
                                u32_at(packet, 5),
                                u32_at(packet, 4)
                            );
                            scene.clicks.push((x, y, Instant::now()));
                        }
                        3 => scene.pointer = None,
                        _ => {}
                    }
                }
                19 => {
                    scene.scroll += f32_at(packet, 3);
                    scrolled += f32_at(packet, 3);
                }
                20 => {
                    scene.focused = u32_at(packet, 0) != 0;
                    eprintln!("[embed-producer] focused: {}", scene.focused);
                }
                kind => eprintln!("[embed-producer] unknown message {kind}"),
            }
            continue;
        }
        let now = Instant::now();
        if now < next_frame {
            continue;
        }
        next_frame = now + FRAME;
        if scene.width == 0 || scene.height == 0 {
            continue;
        }
        scene.clicks.retain(|(_, _, at)| (now - *at).as_secs_f32() < 0.6);
        if buffers.len() < BUFFERS && buffers.iter().all(|buffer| buffer.held) {
            // With a modifier list, so the buffer's modifier is known: one
            // made without (gbm_bo_create) reports DRM_FORMAT_MOD_INVALID,
            // which the host refuses.
            // Rows padded to 256 bytes (64 pixels): radv imports a linear
            // image only with that pitch, and in the VM virgl's gbm packs rows
            // tight. The frame still says the visible width.
            let bo = gpu
                .create_buffer_object_with_modifiers2::<()>(
                    scene.width.next_multiple_of(64),
                    scene.height,
                    Format::Argb8888,
                    std::iter::once(Modifier::Linear),
                    BufferObjectFlags::RENDERING,
                )
                .map_err(|error| {
                    eprintln!("[embed-producer] no buffer: {error}");
                    rustix::io::Errno::NOMEM
                })?;
            buffers.push(Buffer { id: next_id, bo, held: false });
            next_id += 1;
        }
        let Some(buffer) = buffers.iter_mut().find(|buffer| !buffer.held) else {
            continue; // every buffer is the host's: wait for a release
        };
        if let Err(error) = draw(&mut buffer.bo, &scene, start, now) {
            eprintln!("[embed-producer] can't draw: {error}");
            continue;
        }
        let fd = buffer.bo.fd().map_err(|_| rustix::io::Errno::BADF)?;
        sequence += 1;
        let mut frame = Vec::new();
        put_u32(&mut frame, 2);
        put_u64(&mut frame, buffer.id);
        for value in [scene.width, scene.height, ARGB8888, buffer.bo.stride(), buffer.bo.offset(0)] {
            put_u32(&mut frame, value);
        }
        put_u64(&mut frame, u64::from(buffer.bo.modifier()));
        put_u64(&mut frame, sequence);
        send(socket, &frame, Some(&fd))?;
        buffer.held = true;
        sent += 1;
        if window.elapsed() >= Duration::from_secs(2) {
            eprintln!(
                "[embed-producer] {:.1} frames/s, {moves} pointer moves, scrolled {scrolled:.0} px",
                sent as f32 / window.elapsed().as_secs_f32()
            );
            (sent, window, moves, scrolled) = (0, Instant::now(), 0, 0.0);
        }
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let path = std::env::args().nth(1).unwrap_or_else(|| {
        let runtime = std::env::var("XDG_RUNTIME_DIR").unwrap_or_else(|_| "/tmp".into());
        format!("{runtime}/embed-producer.sock")
    });
    let node = std::env::var("EMBED_RENDER_NODE").unwrap_or_else(|_| "/dev/dri/renderD128".into());
    let gpu = Device::new(File::options().read(true).write(true).open(&node)?)?;
    let _ = std::fs::remove_file(&path);
    let listener = rustix::net::socket_with(
        AddressFamily::UNIX,
        SocketType::SEQPACKET,
        SocketFlags::CLOEXEC,
        None,
    )?;
    rustix::net::bind(&listener, &SocketAddrUnix::new(path.as_str())?)?;
    rustix::net::listen(&listener, 1)?;
    eprintln!("[embed-producer] on {path}, drawing with {node}");
    loop {
        let socket = rustix::net::accept_with(&listener, SocketFlags::CLOEXEC)?;
        eprintln!("[embed-producer] a host connected");
        if let Err(error) = serve(&gpu, &socket) {
            eprintln!("[embed-producer] connection ended: {error}");
        } else {
            eprintln!("[embed-producer] the host went");
        }
    }
}
