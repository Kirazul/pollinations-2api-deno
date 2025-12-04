/**
 * Pollinations-2API Deno Server
 * Full multi-model support + image generation
 */

const CONFIG = {
  PROJECT_NAME: "pollinations-2api",
  PROJECT_VERSION: "2.0.0-deno",
  API_MASTER_KEY: "1",
  TEXT_API_URL: "https://text.pollinations.ai",
  IMAGE_API_URL: "https://image.pollinations.ai/prompt",

  PSEUDO_STREAM_CHUNK_DELAY: 20,
  PORT: 8000,
};

// Free models only (tested and verified)
const FREE_MODELS = [
  { name: "openai", description: "OpenAI GPT-5 Nano", vision: true, reasoning: false },
  { name: "openai-fast", description: "OpenAI GPT-4.1 Nano", vision: true, reasoning: false },
  { name: "bidara", description: "NASA Biomimetic Assistant", vision: true, reasoning: false },
  { name: "chickytutor", description: "AI Language Tutor", vision: false, reasoning: false },
  { name: "midijourney", description: "MIDIjourney", vision: false, reasoning: false },
];

function getModels() {
  return FREE_MODELS;
}

// Main request handler
async function handler(request: Request): Promise<Response> {
  const url = new URL(request.url);

  // CORS headers
  const corsHeaders = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };

  if (request.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    let response: Response;
    switch (url.pathname) {
      case "/":
        response = handleUIPage();
        break;
      case "/v1/chat/completions":
        response = request.method === "POST" ? await handleChatRequest(request) : notFound(request);
        break;
      case "/v1/models":
        response = request.method === "GET" ? handleModelsRequest(request) : notFound(request);
        break;
      case "/v1/images/generations":
        response = request.method === "POST" ? await handleImageRequest(request) : notFound(request);
        break;
      default:
        response = notFound(request);
    }
    // Add CORS to all responses
    const newHeaders = new Headers(response.headers);
    Object.entries(corsHeaders).forEach(([k, v]) => newHeaders.set(k, v));
    return new Response(response.body, { status: response.status, headers: newHeaders });
  } catch (err) {
    console.error(`[FATAL] ${err}`);
    return new Response(JSON.stringify({ error: { message: String(err), type: "internal_server_error" } }), {
      status: 500,
      headers: { "Content-Type": "application/json", ...corsHeaders },
    });
  }
}

function notFound(request: Request): Response {
  return new Response(
    JSON.stringify({ error: { message: `${request.method} ${new URL(request.url).pathname} not found`, type: "not_found" } }),
    { status: 404, headers: { "Content-Type": "application/json" } }
  );
}

function authCheck(request: Request): Response | null {
  const authHeader = request.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: { message: "Bearer token required", type: "auth_error" } }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  if (authHeader.substring(7) !== CONFIG.API_MASTER_KEY) {
    return new Response(JSON.stringify({ error: { message: "Invalid API key", type: "auth_error" } }), {
      status: 403,
      headers: { "Content-Type": "application/json" },
    });
  }
  return null;
}

// Models endpoint
function handleModelsRequest(request: Request): Response {
  const authErr = authCheck(request);
  if (authErr) return authErr;

  const models = getModels();
  const data = {
    object: "list",
    data: models.map((m) => ({
      id: m.name,
      object: "model",
      created: Math.floor(Date.now() / 1000),
      owned_by: "pollinations",
      description: m.description,
      capabilities: { vision: m.vision, reasoning: m.reasoning },
    })),
  };
  return new Response(JSON.stringify(data), { headers: { "Content-Type": "application/json" } });
}

// Chat completions endpoint
async function handleChatRequest(request: Request): Promise<Response> {
  const authErr = authCheck(request);
  if (authErr) return authErr;

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: { message: "Invalid JSON", type: "invalid_request" } }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { messages, model = "openai", stream = true } = body;
  if (!messages?.length) {
    return new Response(JSON.stringify({ error: { message: "messages required", type: "invalid_request" } }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const requestId = `chatcmpl-${crypto.randomUUID()}`;

  try {
    // Build request to Pollinations OpenAI-compatible endpoint
    const upstreamUrl = `${CONFIG.TEXT_API_URL}/openai`;
    const upstreamBody = {
      model,
      messages,
      stream: false, // We'll handle streaming ourselves
    };

    const upstreamRes = await fetch(upstreamUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(upstreamBody),
    });

    if (!upstreamRes.ok) {
      const errText = await upstreamRes.text();
      throw new Error(`Upstream error ${upstreamRes.status}: ${errText}`);
    }

    const upstreamData = await upstreamRes.json();
    const content = upstreamData.choices?.[0]?.message?.content || "";

    if (stream) {
      return new Response(streamTextAsSse(content, requestId, model), {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          "X-Request-ID": requestId,
        },
      });
    } else {
      // Non-streaming response
      return new Response(
        JSON.stringify({
          id: requestId,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model,
          choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
          usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
        }),
        { headers: { "Content-Type": "application/json", "X-Request-ID": requestId } }
      );
    }
  } catch (err) {
    console.error(`[CHAT_ERROR] ${requestId}: ${err}`);
    return new Response(JSON.stringify({ error: { message: String(err), type: "api_error", request_id: requestId } }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
}

// Image generation endpoint
async function handleImageRequest(request: Request): Promise<Response> {
  const authErr = authCheck(request);
  if (authErr) return authErr;

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: { message: "Invalid JSON", type: "invalid_request" } }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const { prompt, n = 1, size = "1024x1024", model = "flux" } = body;
  if (!prompt) {
    return new Response(JSON.stringify({ error: { message: "prompt required", type: "invalid_request" } }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const [width, height] = size.split("x").map(Number);
  const images = [];

  for (let i = 0; i < Math.min(n, 4); i++) {
    const seed = Math.floor(Math.random() * 1000000);
    const imageUrl = `${CONFIG.IMAGE_API_URL}/${encodeURIComponent(prompt)}?width=${width}&height=${height}&model=${model}&seed=${seed}&nologo=true`;
    images.push({ url: imageUrl });
  }

  return new Response(
    JSON.stringify({
      created: Math.floor(Date.now() / 1000),
      data: images,
    }),
    { headers: { "Content-Type": "application/json" } }
  );
}

// SSE streaming
function streamTextAsSse(text: string, requestId: string, model: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let pos = 0;

  return new ReadableStream({
    async pull(controller) {
      if (pos >= text.length) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: requestId, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
        controller.close();
        return;
      }
      const chunkSize = Math.floor(Math.random() * 3) + 1;
      const content = text.substring(pos, pos + chunkSize);
      pos += chunkSize;
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ id: requestId, object: "chat.completion.chunk", created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`));
      await new Promise((r) => setTimeout(r, CONFIG.PSEUDO_STREAM_CHUNK_DELAY));
    },
  });
}

// UI page
function handleUIPage(): Response {
  const html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><title>${CONFIG.PROJECT_NAME}</title>
<style>body{font-family:system-ui;background:#121212;color:#e0e0e0;padding:2rem;max-width:900px;margin:0 auto}
h1{color:#ffbf00}code{background:#333;padding:.2rem .5rem;border-radius:4px;color:#ffbf00}
pre{background:#1e1e1e;padding:1rem;border-radius:8px;overflow-x:auto}
.card{background:#1e1e1e;padding:1rem;border-radius:8px;margin:1rem 0}
table{width:100%;border-collapse:collapse}th,td{padding:.5rem;text-align:left;border-bottom:1px solid #333}</style></head>
<body><h1>🚀 ${CONFIG.PROJECT_NAME} v${CONFIG.PROJECT_VERSION}</h1>
<div class="card"><h3>Endpoints</h3><table>
<tr><td><code>GET /v1/models</code></td><td>List all models</td></tr>
<tr><td><code>POST /v1/chat/completions</code></td><td>Chat (supports all text/vision models)</td></tr>
<tr><td><code>POST /v1/images/generations</code></td><td>Generate images</td></tr>
</table></div>
<div class="card"><h3>Auth</h3><code>Authorization: Bearer ${CONFIG.API_MASTER_KEY}</code></div>
<h3>Chat Example</h3>
<pre>curl -X POST http://localhost:${CONFIG.PORT}/v1/chat/completions \\
  -H "Authorization: Bearer 1" -H "Content-Type: application/json" \\
  -d '{"model":"openai","messages":[{"role":"user","content":"Hello"}]}'</pre>
<h3>Image Example</h3>
<pre>curl -X POST http://localhost:${CONFIG.PORT}/v1/images/generations \\
  -H "Authorization: Bearer 1" -H "Content-Type: application/json" \\
  -d '{"prompt":"a cute cat","size":"512x512"}'</pre>
</body></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

console.log(`🚀 Server running at http://localhost:${CONFIG.PORT}`);
Deno.serve({ port: CONFIG.PORT }, handler);
