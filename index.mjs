import { authorize, invoke } from "./bridge.mjs"

const id = "emrank"
const api = "https://emrank.tech/v1"
const npm = "@ai-sdk/openai-compatible"
const model = { type: "string", minLength: 1, description: "EMRank 模型目录中的原始 ID" }
const texts = { type: "array", items: { type: "string" }, minItems: 1 }
const args = (properties, required) => ({ type: "object", properties, required, additionalProperties: false })

async function forward(auth, input, init = {}) {
  const url = typeof input === "string" ? input : input.url ?? input.href
  if (url !== api + "/systemone" || init.method !== "POST") {
    return Response.json({ error: { message: "仅支持 POST /v1/systemone" } }, { status: 400 })
  }
  let body
  try {
    body = JSON.parse(typeof init.body === "string" ? init.body : new TextDecoder().decode(init.body))
  } catch {
    return Response.json({ error: { message: "无效的决策请求" } }, { status: 400 })
  }
  const { status, data, error } = await invoke(auth, "systemone", body, init.signal)
  const headers = status === 401 ? { "X-Magpie-Sign-In": "expired" } : {}
  return Response.json(status === 200 ? data : { error: { message: error } }, { status, headers })
}

export const EMRankPlugin = async ({ client, magpie }, options = {}) => {
  // A tool invocation has no provider scope. Read the chosen Magpie account
  // under the host lock, then release it before starting the model request.
  async function toolCall(operation, body, ctx) {
    const key = options.toolAccount ?? id
    if (typeof key !== "string" || !/^emrank(?:#[a-z0-9]+)?$/.test(key)) {
      throw new Error("无效的 EMRank 工具账号")
    }
    const auth = await client.auth.lock({ path: { id: key } }, current => current)
    const result = await invoke(auth, operation, body, ctx?.abort)
    if (result.error) throw new Error(result.error)
    return result.data ?? result
  }
  return {
    async config(cfg) {
      cfg.provider ??= {}
      cfg.provider[id] ??= { name: "EMRank", npm, api, models: {} }
      cfg.provider[id].decide = true
    },
    auth: {
      provider: id,
      methods: [{ type: "oauth", label: "Sign in with EMRank", authorize }],
      async loader(getAuth) {
        return { baseURL: api, fetch: async (input, init) => forward(await getAuth(), input, init) }
      },
      async usage(getAuth) {
        const auth = await getAuth()
        const { daily_limit: limit, occupied: amount, date, overflow_pricing } = await invoke(auth, "usage")
        const windows = []
        if (limit > 0 && Number.isInteger(amount)) {
          windows.push({
            name: "每日优惠", amount, limit, unit: "次", used: Math.min(100, amount * 100 / limit),
            resetsAt: new Date(Date.parse(date + "T00:00:00+08:00") + 86400000).toISOString(),
            span: 86400, aside: overflow_pricing === "normal",
          })
        }
        return {
          user: auth.accountId,
          plan: auth.expires
            ? "EMRank · 授权至 " + new Date(auth.expires).toLocaleString("zh-CN")
            : "EMRank · 授权不过期",
          windows,
          ...(magpie?.cardActions ? { actions: [{
            id: "revoke", label: "撤销授权", confirm: "撤销本机 EMRank 授权并退出登录？",
          }] } : {}),
        }
      },
      async action(getAuth, provider, { id: action, signal }) {
        if (action !== "revoke") throw new Error("不支持此操作")
        const { revoked } = await invoke(await getAuth(), "logout", undefined, signal)
        await client.auth.remove({ path: { id } })
        return { message: revoked ? "已撤销本机授权" : "已退出，请在 EMRank 我的授权中确认撤销" }
      },
    },
    provider: {
      id,
      async models(provider, { auth } = {}) {
        if (!auth) return provider.models
        const { models } = await invoke(auth, "models")
        return Object.fromEntries(models.filter(m => m.kind === "decision").map(({ id }) => [
          id, { id, name: id, api: { id, url: api, npm }, decides: true },
        ]))
      },
    },
    tool: {
      models: {
        description: "列出 EMRank 工具账号获准的模型 ID、类型与向量维度。",
        args: args({}, []),
        execute: (_, ctx) => toolCall("models", undefined, ctx),
      },
      embeddings: {
        description: "用 EMRank embedding 模型整批计算文本向量，保留顺序及重复项。",
        args: args({ model, input: texts }, ["model", "input"]),
        execute: (body, ctx) => toolCall("embeddings", body, ctx),
      },
      rerank: {
        description: "用 EMRank reranker 对文档重排，返回原文档的下标与分数。",
        args: args({ model, query: { type: "string", minLength: 1 }, documents: texts,
          top_n: { type: "integer", minimum: 1 } }, ["model", "query", "documents"]),
        execute: ({ model, query, documents, top_n }, ctx) => toolCall("rerank",
          { model, query, documents, top_n: top_n ?? documents.length }, ctx),
      },
    },
  }
}
