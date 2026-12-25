import { afterAll, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

const dir = mkdtempSync(join(tmpdir(), "magpie-emrank-"))
const originalHome = process.env.EMRANK_PROVIDER_HOME
afterAll(() => {
  if (originalHome === undefined) delete process.env.EMRANK_PROVIDER_HOME
  else process.env.EMRANK_PROVIDER_HOME = originalHome
  rmSync(dir, { recursive: true, force: true })
})
process.env.EMRANK_PROVIDER_HOME = dir
for (const file of ["index.mjs", "bridge.mjs"]) copyFileSync(file, join(dir, file))
const bin = join(dir, "bin", process.platform + "-" + process.arch)
mkdirSync(bin, { recursive: true })
const executable = join(bin, "emrank-magpie")
const fixture = readFileSync("tests/native.mjs", "utf8")
writeFileSync(executable, "#!/usr/bin/env bun\n" + fixture, { mode: 0o755 })

const { EMRankPlugin } = await import(pathToFileURL(join(dir, "index.mjs")).href)
const auth = { type: "oauth", slot: "00000000-0000-4000-8000-000000000001" }
const client = {
  auth: {
    async lock({ path }, read) {
      expect(path.id).toBe("emrank#demo")
      return read(auth)
    },
  },
}
const plugin = await EMRankPlugin({ client }, { toolAccount: "emrank#demo" })

test("public npm package contains only runtime files and documentation", () => {
  const output = execFileSync("npm", ["pack", "--offline", "--ignore-scripts", "--dry-run", "--json"])
  const [pkg] = JSON.parse(output.toString())
  expect(pkg.name).toBe("magpie-emrank")
  expect(pkg.files.map(file => file.path).sort()).toEqual([
    "LICENSE", "README.md", "bridge.mjs", "index.mjs", "package.json",
  ])
})

test("OAuth callback returns local references and maps unlimited access to zero", async () => {
  const login = await plugin.auth.methods[0].authorize()
  expect(login.url).toBe("https://auth.invalid/example")
  const result = await login.callback("emrank1.example")
  expect(result.type).toBe("success")
  expect(result.access).toBe("local:" + result.slot)
  expect(result.refresh).toBe(result.access)
  expect(result.expires).toBe(0)
})

test("routing exposes only decisions while MCP lists the entire catalog", async () => {
  const config = {}
  await plugin.config(config)
  expect(config.provider.emrank.decide).toBe(true)
  const models = await plugin.provider.models({}, { auth })
  expect(Object.keys(models)).toEqual(["demo/decide"])
  expect(models["demo/decide"].decides).toBe(true)
  expect((await plugin.tool.models.execute({})).models).toHaveLength(3)
})

test("only System One requests reach the decision bridge", async () => {
  const loader = await plugin.auth.loader(async () => auth)
  const body = {
    model: "demo/decide",
    state: "配送",
    questions: { sent: { type: "noul", instructions: "已发货" } },
  }
  const init = { method: "POST", body: JSON.stringify(body) }
  const result = await loader.fetch(loader.baseURL + "/systemone", init)
  expect(result.status).toBe(200)
  expect(await result.json()).toEqual(body)
  expect((await loader.fetch(loader.baseURL + "/chat/completions", init)).status).toBe(400)
})

test("MCP uses the selected account and preserves batch order and duplicates", async () => {
  const input = await plugin.tool.embeddings.execute({ model: "demo/embed", input: ["甲", "乙", "甲"] })
  expect(input.operation).toBe("embeddings")
  expect(input.home).toBe(join(dir, "magpie", auth.slot))
  expect(input.body).toEqual({ model: "demo/embed", input: ["甲", "乙", "甲"] })
  const args = { model: "demo/rank", query: "物流", documents: ["价格", "配送"] }
  const ranked = await plugin.tool.rerank.execute(args)
  expect(ranked.operation).toBe("rerank")
  expect(ranked.body).toEqual({ ...args, top_n: 2 })
})
