import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { emailSchema, emailPointsInput } from "@/lib/email-points";

const hits = new Map<string, number[]>();
function rateLimit() {
  const req = getRequest();
  const ip =
    req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "anon";
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (list.length >= 12) return false;
  list.push(now);
  hits.set(ip, list);
  return true;
}

function extractText(res: unknown): string {
  const r = res as { output_text?: string; output?: Array<{ content?: Array<{ type?: string; text?: string }> }> };
  if (typeof r.output_text === "string" && r.output_text) return r.output_text;
  return (r.output ?? [])
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === "output_text" && c.text)
    .map((c) => c.text)
    .join("\n")
    .trim();
}

async function callGemini(apiKey: string, instructions: string, input: string): Promise<{ text?: string; error?: string }> {
  try {
    const cleanKey = apiKey.trim();
    // Using gemini-1.5-flash for stable production usage on Google AI Studio keys
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${cleanKey}`;
    
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: {
          parts: [{ text: instructions }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: input }],
          },
        ],
      }),
    });

    if (!response.ok) {
      const errBody = await response.text();
      console.error(`Gemini API Error [HTTP ${response.status}]:`, errBody);
      
      try {
        const parsed = JSON.parse(errBody);
        const errorMsg = parsed?.error?.message;
        if (errorMsg) {
          return { error: `Gemini API Error: ${errorMsg}` };
        }
      } catch {
        // fallback to status
      }
      return { error: `Gemini service returned error (${response.status}). Please verify your GEMINI_API_KEY.` };
    }

    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const candidates = data.candidates;
    const firstCandidate = candidates && candidates.length > 0 ? candidates[0] : undefined;
    const parts = firstCandidate?.content?.parts;
    const firstPart = parts && parts.length > 0 ? parts[0] : undefined;
    const text = firstPart?.text?.trim();
    if (!text) {
      return { error: "The AI returned an empty answer. Please try again." };
    }
    return { text };
  } catch (err) {
    console.error("Gemini connection error:", err);
    return { error: "Could not reach Gemini service. Please check your internet or API key." };
  }
}

async function ask(instructions: string, input: string): Promise<{ text?: string; error?: string }> {
  if (!rateLimit()) return { error: "You're going a little fast. Please wait a minute and try again." };

  const env = process.env as Record<string, string | undefined>;
  const geminiKey = env["GEMINI_API_KEY"] ?? env["Gemini API key"] ?? env["VITE_GEMINI_API_KEY"];
  
  if (geminiKey) {
    return callGemini(geminiKey, instructions, input);
  }

  // Fallback to Lovable AI Gateway if running on Lovable hosting
  try {
    const { generateResponse } = await import("@lovable.dev/ai-gateway");
    const res = await generateResponse({ model: "openai/gpt-6-astra", instructions, input });
    const text = extractText(res);
    if (!text) return { error: "The AI returned an empty answer. Please try again." };
    return { text };
  } catch (e) {
    console.error("AI gateway error", e);
    const status = (e as { httpStatus?: number }).httpStatus;
    if (status === 429) return { error: "Too many requests right now. Please try again shortly." };
    if (status === 402) return { error: "The AI service is temporarily unavailable. Please try later." };
    return { error: "Something went wrong while writing. Please try again." };
  }
}

export const generateEmail = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => emailSchema.parse(d))
  .handler(async ({ data }) =>
    ask(
      "You are an expert business writer. Write one complete, ready-to-send email in natural American English. Output format exactly:\nSubject: <subject line>\n\n<email body with greeting and sign-off>\nNo commentary, no markdown, no placeholders in square brackets unless information is truly missing.",
      `Email type: ${data.type}\nTone: ${data.tone}\nLength: ${data.length} (Short ≈ 80 words, Medium ≈ 150 words, Detailed ≈ 250 words)\nRecipient name: ${data.recipient || "not given (use a suitable generic greeting)"}\nSender name: ${data.sender || "not given (end with a sign-off only)"}\nKey points:\n${emailPointsInput(data.points)}`,
    ),
  );

export const generateSubjects = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ topic: z.string().min(3).max(800), style: z.string().max(30) }).parse(d))
  .handler(async ({ data }) =>
    ask(
      "You write email subject lines. Return exactly 10 subject lines, one per line, no numbering, no quotes, each under 60 characters.",
      `Email is about: ${data.topic}\nStyle: ${data.style}`,
    ),
  );

export const checkTone = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ email: z.string().min(10).max(4000) }).parse(d))
  .handler(async ({ data }) =>
    ask(
      "You are an email tone coach. Analyze the email. Respond in plain text with these sections:\nOverall tone: <one or two words>\nScores (1-10): Formality, Friendliness, Confidence, Clarity\nWhat works: 2-3 bullet points starting with '- '\nWhat to improve: 2-4 bullet points starting with '- '\nSuggested rewrite of the weakest sentence: <sentence>",
      data.email,
    ),
  );
