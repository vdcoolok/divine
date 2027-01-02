fn main() {
    tauri_build::build();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("android") {
        let ndk = std::env::var("NDK_HOME")
            .or_else(|_| std::env::var("ANDROID_NDK_HOME"))
            .or_else(|_| std::env::var("ANDROID_NDK_ROOT"))
            .ok();
        let abi_dir = match std::env::var("CARGO_CFG_TARGET_ARCH").as_deref() {
            Ok("arm") => "arm-linux-androideabi",
            _ => "aarch64-linux-android",
        };
        if let Some(ndk) = ndk {
            let api_dir = std::path::Path::new(&ndk)
                .join("toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib")
                .join(abi_dir)
                .join("26");
            if api_dir.exists() {
                println!("cargo:rustc-link-search=native={}", api_dir.display());
            }
        }
    }
}
