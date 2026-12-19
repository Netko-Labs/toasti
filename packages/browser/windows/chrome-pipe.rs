//! Chromium takes two inherited Windows handles for its DevTools pipe.
//! Give it synchronous anonymous pipes, keeping Bun's stdio handles private.
use std::io::{self, Read, Write};
use std::os::windows::io::{AsRawHandle, RawHandle};
use std::os::windows::process::CommandExt;
use std::process::{Command, ExitCode, Stdio};

#[link(name = "kernel32")]
unsafe extern "system" {
    fn SetHandleInformation(handle: RawHandle, mask: u32, flags: u32) -> i32;
}

fn inherit(pipe: &impl AsRawHandle) -> io::Result<usize> {
    const HANDLE_FLAG_INHERIT: u32 = 1;
    let handle = pipe.as_raw_handle();
    // SAFETY: the caller owns the open pipe through the following spawn.
    if unsafe { SetHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT) } == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(handle as usize)
}

fn main() -> io::Result<ExitCode> {
    let mut args = std::env::args_os().skip(1);
    let chrome = args.next().ok_or(io::ErrorKind::InvalidInput)?;
    let (input, mut to_chrome) = io::pipe()?;
    let (mut from_chrome, output) = io::pipe()?;
    let read = inherit(&input)?;
    let write = inherit(&output)?;
    let mut child = Command::new(chrome)
        .arg("--remote-debugging-pipe")
        .arg(format!("--remote-debugging-io-pipes={read},{write}"))
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::inherit())
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .spawn()?;
    drop((input, output));
    std::thread::spawn(move || {
        let _ = io::copy(&mut io::stdin().lock(), &mut to_chrome);
    });
    let mut buf = [0; 65536];
    let mut stdout = io::stdout().lock();
    while let Ok(n) = from_chrome.read(&mut buf) {
        if n == 0
            || stdout
                .write_all(&buf[..n])
                .and_then(|_| stdout.flush())
                .is_err()
        {
            break;
        }
    }
    Ok(ExitCode::from(child.wait()?.code().unwrap_or(1) as u8))
}
