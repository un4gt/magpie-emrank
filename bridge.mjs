import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { homedir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"

const exe = process.platform === "win32" ? "emrank-magpie.exe" : "emrank-magpie"
const binary = fileURLToPath(new URL(`./bin/${process.platform}-${process.arch}/${exe}`, import.meta.url))
const expired = message => Object.assign(new Error(message), { signIn: "expired" })

function slotOf(auth) {
  if (auth?.type !== "oauth" || typeof auth.slot !== "string" ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(auth.slot)) {
    throw expired("请先登录 EMRank")
  }
  return auth.slot
}

// Each operation gets a fixed executable and a separate account directory.
// The native client locks this directory across Magpie processes during rotation.
function open(slot, input, signal) {
  signal?.throwIfAborted()
  const root = process.env.EMRANK_PROVIDER_HOME || join(homedir(), ".local", "share", "emrank")
  const child = spawn(binary, [], {
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
    env: { ...process.env, EMRANK_PROVIDER_HOME: join(root, "magpie", slot) },
  })
  const reader = createInterface({ input: child.stdout, crlfDelay: Infinity })
  const lines = reader[Symbol.asyncIterator]()
  const login = input.operation === "login"
  let stopping = false
  const stopped = new Promise(resolve => child.once("close", resolve))
  const close = () => {
    if (stopping) return stopped
    stopping = true
    clearTimeout(timer)
    signal?.removeEventListener("abort", close)
    if (child.exitCode == null && child.pid) {
      if (login && !child.stdin.writableEnded) {
        // EOF lets the native client release this account's pending login.
        child.stdin.end()
        const fallback = setTimeout(() => child.kill(), 2000)
        fallback.unref()
        stopped.then(() => clearTimeout(fallback))
      } else {
        child.kill()
      }
    }
    return stopped
  }
  const timer = setTimeout(close, login ? 310000 : 90000)
  timer.unref()
  signal?.addEventListener("abort", close, { once: true })
  child.once("close", () => {
    stopping = true
    clearTimeout(timer)
    signal?.removeEventListener("abort", close)
  })
  child.once("error", () => reader.close())
  child.stdin.on("error", () => {})
  child.stdin.write(JSON.stringify(input) + "\n")
  if (!login) child.stdin.end()
  async function read() {
    const line = await lines.next()
    signal?.throwIfAborted()
    if (line.done) throw new Error("EMRank 原生程序不可用或超时，请检查插件平台和发行版本")
    const result = JSON.parse(line.value)
    if (result.failure) {
      if (result.expired) throw expired(result.failure)
      throw new Error(result.failure)
    }
    return result
  }
  return { read, close, submit: code => child.stdin.end(code + "\n") }
}

export async function invoke(auth, operation, body, signal) {
  const task = open(slotOf(auth), { operation, body }, signal)
  try {
    return await task.read()
  } finally {
    task.close()
  }
}

export async function authorize(_inputs, { signal, account } = {}) {
  const slot = account ? slotOf(account) : randomUUID()
  const task = open(slot, { operation: "login", expected: account?.accountId }, signal)
  try {
    const { url } = await task.read()
    return {
      method: "code", url, cancel: task.close,
      instructions: "在 EMRank 选择授权时长，确认后粘贴完整的一次性授权码。",
      async callback(code, { signal } = {}) {
        signal?.addEventListener("abort", task.close, { once: true })
        try {
          signal?.throwIfAborted()
          const value = code.trim()
          if (!/^emrank1\.[A-Za-z0-9_-]+$/.test(value) || value.length > 4096) {
            throw new Error("请粘贴完整的 EMRank 一次性授权码")
          }
          task.submit(value)
          const { username, deadline } = await task.read()
          signal?.throwIfAborted()
          // Magpie's OAuth record contains local references only. The native
          // client rotates the actual tokens, independently of the grant expiry.
          return {
            type: "success", accountId: username, slot,
            access: "local:" + slot, refresh: "local:" + slot,
            expires: deadline === Number.MAX_SAFE_INTEGER ? 0 : deadline * 1000,
          }
        } catch (error) {
          return { type: "failed", error: error.message }
        } finally {
          signal?.removeEventListener("abort", task.close)
          await task.close()
        }
      },
    }
  } catch (error) {
    await task.close()
    throw error
  }
}
