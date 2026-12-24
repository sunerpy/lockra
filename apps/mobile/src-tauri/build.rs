// Pinned beside tauri-build in Cargo.toml, so that a `cargo update` cannot move it on its own;
// named here so that cargo does not report the pin as an unused dependency.
use tauri_codegen as _;

fn main() {
    tauri_build::build();
}
