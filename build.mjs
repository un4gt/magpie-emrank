import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const dir = fileURLToPath(new URL(".", import.meta.url))
const client = join(dir, "core")
if (!existsSync(join(client, "Cargo.toml"))) {
  throw new Error("请使用 Releases 中的预编译包。获授权的维护者可运行 git submodule update --init --checkout core")
}
const env = process.env
const target = resolve(client, env.CARGO_TARGET_DIR || "target")
if (env.EMRANK_BUILD_CLIENT_ID !== "emrank-magpie" || env.EMRANK_COMPILED_ISSUER !== "https://emrank.tech" ||
    !env.EMRANK_BUILD_ID || !env.EMRANK_BUILD_SECRET_FILE) {
  throw new Error("请使用 emrank-magpie 的发行构建 ID、密钥文件和正式发行站点")
}

// Build on the target platform. Explicitly select the Rust host so that a
// Cargo cross-compilation default cannot put a foreign binary in this folder.
const host = execFileSync("rustc", ["--print", "host-tuple"], { encoding: "utf8" }).trim()
const arch = { x86_64: "x64", aarch64: "arm64" }[host.split("-")[0]]
if (arch !== process.arch) throw new Error("Rust 与 Node 架构不匹配，请在目标平台构建")
execFileSync("cargo", [
  "build", "--release", "--locked", "--target", host, "--target-dir", target,
  "--features", "magpie", "--bin", "emrank-magpie",
], { cwd: client, stdio: "inherit" })

const name = process.platform === "win32" ? "emrank-magpie.exe" : "emrank-magpie"
const dest = join(dir, "bin", process.platform + "-" + process.arch)
mkdirSync(dest, { recursive: true })
copyFileSync(join(target, host, "release", name), join(dest, name))
console.log(join(dest, name))
