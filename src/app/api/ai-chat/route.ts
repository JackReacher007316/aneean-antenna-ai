import { runAiCore } from "@/lib/aiCore";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const message = String(body?.message || "")
    .trim()
    .slice(0, 4000);
  if (!message) return Response.json({ error: "Enter a question." }, { status: 400 });
  const result = runAiCore(message, body.context || {});
  return Response.json({ reply: result.reply, actions: result.actions, model: "Novaa Antenna Core" });
}
