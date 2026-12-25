// Stand in for the native process in a temporary copy of the public package.
import { createInterface } from "node:readline"

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]()
const { operation, body } = JSON.parse((await lines.next()).value)
const reply = value => console.log(JSON.stringify(value))

switch (operation) {
  case "login":
    reply({ url: "https://auth.invalid/example" })
    if ((await lines.next()).value !== "emrank1.example") throw new Error("Unexpected code")
    reply({ username: "demo", deadline: Number.MAX_SAFE_INTEGER })
    break
  case "models":
    reply({ models: [
      { id: "demo/decide", kind: "decision" },
      { id: "demo/embed", kind: "embedding" },
      { id: "demo/rank", kind: "reranker" },
    ] })
    break
  case "systemone":
    reply({ status: 200, data: body })
    break
  case "embeddings":
  case "rerank":
    reply({ data: { operation, body, home: process.env.EMRANK_PROVIDER_HOME } })
    break
  default:
    throw new Error("Unexpected operation")
}
