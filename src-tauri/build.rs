fn main() {
    tauri_build::build();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        let ndk = std::env::var("NDK_HOME")
            .or_else(|_| std::env::var("ANDROID_NDK_HOME"))
            .or_else(|_| std::env::var("ANDROID_NDK_ROOT"))
            .ok();
        if let Some(ndk) = ndk {
            let api_dir = std::path::Path::new(&ndk)
                .join("toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib/aarch64-linux-android/26");
            if api_dir.exists() {
                println!("cargo:rustc-link-search=native={}", api_dir.display());
            }
        }
    }
}
