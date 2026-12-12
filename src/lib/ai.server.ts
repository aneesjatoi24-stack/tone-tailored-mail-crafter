export class AiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

const GROQ_ENDPOINT = "https://api.groq.com/openai/v1/chat/completions";
const MODEL = "llama-3.3-70b-versatile";

/** Sends a prompt to Groq chat completions API and returns clean plain text. */
export async function runPrompt(instructions: string, prompt: string): Promise<string> {
  const apiKey = process.env["GROQ_API_KEY"];
  if (!apiKey) {
    throw new AiError("The GROQ_API_KEY environment variable is not configured.", 500);
  }

  const response = await fetch(GROQ_ENDPOINT, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: "system", content: instructions },
        { role: "user", content: prompt },
      ],
      temperature: 0.7,
      max_tokens: 1500,
    }),
  });

  if (!response.ok) {
    const errorBody = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    const message = errorBody?.error?.message;

    if (response.status === 429) {
      throw new AiError("Too many requests right now. Please wait a minute and try again.", 429);
    }
    if (response.status === 401) {
      throw new AiError("Invalid GROQ_API_KEY. Please verify your key in Vercel settings.", 401);
    }
    throw new AiError(message || "Groq AI generation failed. Please try again.", response.status);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) {
    throw new AiError("No response received from Groq. Please try again.", 500);
  }

  return cleanText(text);
}

/** Strips markdown code fences, backticks and stray formatting so output is clean plain text. */
export function cleanText(raw: string): string {
  let text = raw.trim();
  text = text.replace(/```[a-zA-Z]*\s*\n?([\s\S]*?)```/g, "$1");
  text = text.replace(/`([^`]*)`/g, "$1");
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\*([^*]+)\*/g, "$1");
  text = text.replace(/^#{1,6}\s+/gm, "");
  return text.trim();
}

// Simple in-memory rate limit: 10 requests per minute per visitor.
const hits = new Map<string, number[]>();
export function checkRateLimit(key: string, limit = 10, windowMs = 60_000) {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= limit) {
    throw new AiError("You're going a bit fast. Please wait a minute and try again.", 429);
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
}
