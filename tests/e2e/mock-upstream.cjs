/** Loaded into the e2e server before Next.js: a fixed upstream model list, and no other outside requests. */
const model = (id, perMillion) => ({
  id,
  name: id,
  context_length: 200000,
  pricing: { prompt: String(perMillion / 1e6), completion: String(perMillion / 1e6) },
  supported_parameters: ["tools", "reasoning"],
});
const models = [model("lab-a/smart", 3), model("lab-b/strong", 5), model("lab-c/gift:free", 0), model("lab-d/present:free", 0)];

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === "object" && "url" in input ? input.url : String(input));
  if (url.href === "https://openrouter.ai/api/v1/models") return Response.json({ data: models });
  if (url.hostname === "localhost" || url.hostname === "127.0.0.1") return realFetch(input, init);
  throw new Error(`The e2e server tried to reach ${url.host}`);
};
