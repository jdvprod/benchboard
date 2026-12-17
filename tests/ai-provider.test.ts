import { test } from "node:test";
import assert from "node:assert/strict";
import { provider, shaped, Provider } from "../supabase/functions/ai/index";

const env = (o: Record<string, string>) => (k: string) => o[k];
const img = [{ media_type: "image/jpeg", data: "QUJD" }];
const P = (x: ReturnType<typeof provider>) => { assert.ok(!("error" in x), (x as any).error); return x as Provider; };

test("Claude by default: same request as before", () => {
  const p = P(provider(env({ ANTHROPIC_API_KEY: "k" }), "claude-haiku-5-5", "hi", img, 500));
  assert.equal(p.url, "https://api.anthropic.com/v1/messages"); assert.equal(p.headers["x-api-key"], "k");
  const b: any = p.body; assert.equal(b.model, "claude-haiku-5-5"); assert.equal(b.messages[0].content[0].source.data, "QUJD"); assert.equal(b.messages[0].content[1].text, "hi");
  assert.deepEqual(p.parse({ content: [{ type: "text", text: "ok" }], stop_reason: "max_tokens" }), { text: "ok", truncated: true });
  assert.ok("error" in provider(env({}), "", "x", [], 100), "no key, no AI");
});

test("OpenAI (Astra): Responses API, pictures as data URLs, tiers can use different models", () => {
  const e = env({ AI_PROVIDER: "openai", OPENAI_API_KEY: "sk", AI_MODEL_FAST: "gpt-small" });
  const p = P(provider(e, "claude-sonnet-5-5", "read jerseys", img, 800)), b: any = p.body;
  assert.equal(p.url, "https://api.openai.com/v1/responses"); assert.equal(p.headers.authorization, "Bearer sk");
  assert.equal(b.model, "gpt-6.3-astra"); assert.equal(b.max_output_tokens, 800);
  assert.equal(b.input[0].content[0].image_url, "data:image/jpeg;base64,QUJD"); assert.equal(b.input[0].content[1].text, "read jerseys");
  assert.equal((P(provider(e, "claude-haiku-5-5", "x", [], 100)).body as any).model, "gpt-small");
  assert.deepEqual(p.parse({ output: [{ type: "message", content: [{ type: "output_text", text: "A" }, { type: "output_text", text: "B" }] }], status: "completed" }), { text: "AB", truncated: false });
  assert.deepEqual(p.parse({ output_text: "C", status: "incomplete", incomplete_details: { reason: "max_output_tokens" } }), { text: "C", truncated: true });
});

test("your own model: any OpenAI-compatible server (Ollama, vLLM, LM Studio)", () => {
  assert.match((provider(env({ AI_PROVIDER: "local" }), "", "x", [], 100) as any).error, /AI_BASE_URL and AI_MODEL/);
  assert.match((provider(env({ AI_PROVIDER: "local", AI_BASE_URL: "http://192.168.1.5:11434/v1", AI_MODEL: "m" }), "", "x", [], 100) as any).error, /https/);
  const p = P(provider(env({ AI_PROVIDER: "local", AI_BASE_URL: "https://ai.myclub.com/v1/", AI_MODEL: "floorcall-vb", AI_API_KEY: "t" }), "claude-opus-5-5", "plan practice", [], 900)), b: any = p.body;
  assert.equal(p.url, "https://ai.myclub.com/v1/chat/completions"); assert.equal(p.headers.authorization, "Bearer t");
  assert.equal(b.model, "floorcall-vb"); assert.equal(b.messages[0].content, "plan practice");
  assert.equal((P(provider(env({ AI_PROVIDER: "local", AI_BASE_URL: "https://a/v1", AI_MODEL: "m" }), "", "x", img, 100)).body as any).messages[0].content[0].image_url.url, "data:image/jpeg;base64,QUJD");
  assert.deepEqual(p.parse({ choices: [{ message: { content: "Warm up" }, finish_reason: "length" }] }), { text: "Warm up", truncated: true });
  assert.match((provider(env({ AI_PROVIDER: "gemini" }), "", "x", [], 100) as any).error, /anthropic, openai or local/);
});

test("the app always gets Claude's answer shape back", () => {
  assert.deepEqual(shaped("hi", false), { content: [{ type: "text", text: "hi" }], stop_reason: "end_turn" });
  assert.equal(shaped("hi", true).stop_reason, "max_tokens");
});
