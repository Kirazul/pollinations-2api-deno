# Pollinations-2API Deno Server

OpenAI-compatible API server for [Pollinations.ai](https://pollinations.ai) - runs on Deno.

## Features

- OpenAI-compatible endpoints
- Multiple free AI models
- Image generation
- Streaming support

## Free Models

| Model | Description | Vision |
|-------|-------------|--------|
| `openai` | GPT-5 Nano | ✅ |
| `openai-fast` | GPT-4.1 Nano | ✅ |
| `bidara` | NASA Biomimetic Assistant | ✅ |
| `chickytutor` | AI Language Tutor | ❌ |
| `midijourney` | MIDIjourney | ❌ |

## Quick Start

```bash
deno run --allow-net server.ts
```

Server runs at `http://localhost:8000`

## Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/v1/models` | GET | List available models |
| `/v1/chat/completions` | POST | Chat completions |
| `/v1/images/generations` | POST | Generate images |

## Usage

### Chat Completion

```bash
curl -X POST http://localhost:8000/v1/chat/completions \
  -H "Authorization: Bearer 1" \
  -H "Content-Type: application/json" \
  -d '{"model":"openai","messages":[{"role":"user","content":"Hello"}]}'
```

### Image Generation

```bash
curl -X POST http://localhost:8000/v1/images/generations \
  -H "Authorization: Bearer 1" \
  -H "Content-Type: application/json" \
  -d '{"prompt":"a cute cat","size":"512x512"}'
```

## API Key

Default: `1`

## License

MIT
