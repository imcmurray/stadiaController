//! 🦀 Input helper for the Stadia Controller Inspector.
//!
//! Node cannot make the ioctls that uinput needs, so this process owns those devices and is
//! driven by one JSON request per line on stdin, answering with one JSON response per line.
//!
//! Requests:  {"id": 1, "op": "hello"}
//!            {"id": 2, "op": "keyboard.open"}
//!            {"id": 3, "op": "keyboard.tap", "codes": [125, 18]}
//! Responses: {"id": 1, "ok": true, "result": {...}} or {"id": 1, "ok": false, "error": "..."}

use std::io::{self, BufRead, Write};

use evdev::uinput::{VirtualDevice, VirtualDeviceBuilder};
use evdev::{AttributeSet, EventType, InputEvent, Key};
use serde::Deserialize;
use serde_json::{json, Value};

const PROTOCOL_VERSION: u32 = 1;
// 🏷️ Deliberately not starting with "Stadia": the inspector recognises Bluetooth controllers by that prefix.
const KEYBOARD_NAME: &str = "Controller Actions Virtual Keyboard (stadia-input-helper)";

#[derive(Deserialize)]
struct Request {
    id: u64,
    #[serde(flatten)]
    operation: Operation,
}

#[derive(Deserialize)]
#[serde(tag = "op")]
enum Operation {
    #[serde(rename = "hello")]
    Hello,
    #[serde(rename = "keyboard.open")]
    KeyboardOpen,
    #[serde(rename = "keyboard.tap")]
    KeyboardTap { codes: Vec<u16> },
}

/// ⌨️ Keyboard and consumer keys, leaving out the mouse/joystick/gamepad button ranges so the
/// virtual device is classified as a keyboard only.
fn is_keyboard_code(code: u16) -> bool {
    (1..=0xff).contains(&code) || (0x160..=0x2bf).contains(&code)
}

fn open_keyboard() -> io::Result<VirtualDevice> {
    let mut keys = AttributeSet::<Key>::new();
    for code in (1..=0x2bf).filter(|code| is_keyboard_code(*code)) {
        keys.insert(Key::new(code));
    }
    VirtualDeviceBuilder::new()?.name(KEYBOARD_NAME).with_keys(&keys)?.build()
}

struct Helper {
    keyboard: Option<VirtualDevice>,
}

impl Helper {
    fn keyboard(&mut self) -> Result<&mut VirtualDevice, String> {
        if self.keyboard.is_none() {
            let device = open_keyboard().map_err(|error| {
                if error.kind() == io::ErrorKind::PermissionDenied {
                    "Permission denied opening /dev/uinput; install the project's udev rule".to_string()
                } else {
                    format!("Cannot create virtual keyboard: {error}")
                }
            })?;
            self.keyboard = Some(device);
        }
        Ok(self.keyboard.as_mut().expect("keyboard was just created"))
    }

    fn handle(&mut self, operation: Operation) -> Result<Value, String> {
        match operation {
            Operation::Hello => Ok(json!({ "version": PROTOCOL_VERSION, "name": env!("CARGO_PKG_NAME") })),
            Operation::KeyboardOpen => {
                self.keyboard()?;
                Ok(json!({ "name": KEYBOARD_NAME }))
            }
            Operation::KeyboardTap { codes } => {
                if codes.is_empty() {
                    return Err("keyboard.tap needs at least one key code".to_string());
                }
                if let Some(code) = codes.iter().find(|code| !is_keyboard_code(**code)) {
                    return Err(format!("Key code {code} is not a keyboard key"));
                }
                let keyboard = self.keyboard()?;
                let press: Vec<InputEvent> = codes.iter().map(|code| InputEvent::new(EventType::KEY, *code, 1)).collect();
                let release: Vec<InputEvent> = codes.iter().rev().map(|code| InputEvent::new(EventType::KEY, *code, 0)).collect();
                keyboard.emit(&press).map_err(|error| format!("Key press failed: {error}"))?;
                keyboard.emit(&release).map_err(|error| format!("Key release failed: {error}"))?;
                Ok(json!({ "tapped": codes.len() }))
            }
        }
    }
}

fn main() -> io::Result<()> {
    let mut helper = Helper { keyboard: None };
    let stdin = io::stdin();
    let mut stdout = io::stdout().lock();
    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() {
            continue;
        }
        let response = match serde_json::from_str::<Request>(&line) {
            Ok(request) => match helper.handle(request.operation) {
                Ok(result) => json!({ "id": request.id, "ok": true, "result": result }),
                Err(error) => json!({ "id": request.id, "ok": false, "error": error }),
            },
            Err(error) => json!({ "id": Value::Null, "ok": false, "error": format!("Malformed request: {error}") }),
        };
        writeln!(stdout, "{response}")?;
        stdout.flush()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keyboard_codes_exclude_mouse_joystick_and_gamepad_buttons() {
        assert!(is_keyboard_code(1));
        assert!(is_keyboard_code(125));
        assert!(is_keyboard_code(0x247));
        assert!(!is_keyboard_code(0));
        assert!(!is_keyboard_code(0x110));
        assert!(!is_keyboard_code(0x130));
        assert!(!is_keyboard_code(0x2c0));
    }

    #[test]
    fn requests_parse_with_flattened_operation() {
        let request: Request = serde_json::from_str(r#"{"id":7,"op":"keyboard.tap","codes":[29,46]}"#).unwrap();
        assert_eq!(request.id, 7);
        assert!(matches!(request.operation, Operation::KeyboardTap { codes } if codes == vec![29, 46]));
    }
}
