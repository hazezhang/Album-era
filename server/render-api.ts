import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { MAX_IMAGE_BYTES } from "../lib/generation-contract.js";
import { createBouquetApi } from "../worker/bouquet-api.js";

const handleBouquetApi = createBouquetApi();
const maxRequestBytes = 2 * MAX_IMAGE_BYTES + 128 * 1024;
const port = Number(process.env.PORT ?? 10000);
const { DEEPSEEK_API_KEY, SILICONFLOW_API_KEY, GENERATION_RATE_LIMIT, VISION_PROMPT, BOUQUET_IMAGE_PROMPT } = process.env;
const generationEnv = { DEEPSEEK_API_KEY, SILICONFLOW_API_KEY, GENERATION_RATE_LIMIT, VISION_PROMPT, BOUQUET_IMAGE_PROMPT };

async function respond(incoming: IncomingMessage, outgoing: ServerResponse) {
  const url = new URL(incoming.url ?? "/", "http://localhost");
  if (url.pathname === "/health" && incoming.method === "GET") {
    const ready = Boolean(DEEPSEEK_API_KEY?.trim() && SILICONFLOW_API_KEY?.trim());
    outgoing.writeHead(ready ? 200 : 503, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store",
    }).end(JSON.stringify({ ok: ready }));
    return;
  }

  const headers = new Headers();
  for (const [key, value] of Object.entries(incoming.headers)) {
    for (const entry of value === undefined ? [] : [value].flat()) headers.append(key, entry);
  }
  // Use the last address appended by the edge, not a client-supplied prefix.
  const clientIp = headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || incoming.socket.remoteAddress;
  headers.delete("cf-connecting-ip");
  if (clientIp) headers.set("cf-connecting-ip", clientIp);

  const controller = new AbortController();
  outgoing.once("close", () => controller.abort());
  const method = incoming.method ?? "GET";
  const init: RequestInit & { duplex?: "half" } = { method, headers, signal: controller.signal };
  if (method !== "GET" && method !== "HEAD") {
    let bytes = 0;
    const stream = Readable.toWeb(incoming) as unknown as ReadableStream<Uint8Array>;
    init.duplex = "half";
    init.body = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, streamController) {
        bytes += chunk.byteLength;
        if (bytes > maxRequestBytes) throw new Error("Upload exceeds the request size limit.");
        streamController.enqueue(chunk);
      },
    }));
  }

  const result = await (handleBouquetApi(new Request(url, init), generationEnv)
    ?? Response.json({ error: "Route not found." }, { status: 404 }));
  outgoing.writeHead(result.status, Object.fromEntries(result.headers));
  if (result.body) await pipeline(Readable.fromWeb(result.body as Parameters<typeof Readable.fromWeb>[0]), outgoing);
  else outgoing.end();
}

const server = createServer((incoming, outgoing) => {
  void respond(incoming, outgoing).catch(() => {
    if (outgoing.destroyed) return;
    if (outgoing.headersSent) outgoing.destroy();
    else outgoing.writeHead(500, { "Content-Type": "application/json" }).end('{"error":"Request failed."}');
  });
});

server.listen(port, "0.0.0.0", () => console.log(`Bouquet API listening on port ${port}`));
process.once("SIGTERM", () => server.close());
