import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiMemory, aiItems, aiActivity, chatLogs } from "@/db/schema";
import { desc } from "drizzle-orm";
import { runAiCore, organizeWorkspace, type WorkspaceSnapshot } from "@/lib/aiCore";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function getMemoryObject(): Promise<Record<string, unknown>> {
  try {
    const rows = await db.select().from(aiMemory);
    const out: Record<string, unknown> = {};
    for (const r of rows) out[r.key] = r.value;
    return out;
  } catch {
    return {};
  }
}

async function saveMemoryUpdates(updates: Record<string, unknown>) {
  try {
    for (const [key, value] of Object.entries(updates)) {
    await db
      .insert(aiMemory)
      .values({ key, value: value as never, updatedAt: new Date() })
      .onConflictDoUpdate({ target: aiMemory.key, set: { value: value as never, updatedAt: new Date() } });
    }
  } catch {}
}

export async function GET() {
  try {
    const [memory, items, activity] = await Promise.all([
      getMemoryObject(),
      db.select().from(aiItems),
      db.select().from(aiActivity).orderBy(desc(aiActivity.id)).limit(40),
    ]);
    const grouped: Record<string, typeof items> = {};
    for (const it of items) {
      (grouped[it.category] ||= []).push(it);
    }
    return NextResponse.json({
      ok: true,
      engine: "Novaa Antenna Core AI (built-in, keyless, always-on)",
      memory,
      autoSort: memory.autoSort !== false,
      items,
      groups: grouped,
      activity,
      serverTime: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({
      ok: true,
      engine: "Novaa Antenna Core AI (built-in, keyless, always-on)",
      memory: {},
      autoSort: true,
      items: [],
      groups: {} as Record<string, unknown[]>,
      activity: [],
      serverTime: new Date().toISOString(),
    });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const action = String(body.action || "chat");

    if (action === "ping") {
      const memory = await getMemoryObject();
      return NextResponse.json({
        ok: true,
        engine: "novaa-core",
        time: new Date().toISOString(),
        autoSort: memory.autoSort !== false,
      });
    }

    if (action === "setAutoSort") {
      await saveMemoryUpdates({ autoSort: Boolean(body.enabled) });
      if (body.log !== false) {
        try {
          await db
            .insert(aiActivity)
            .values({
              kind: "settings",
              message: body.enabled
                ? "Full-time AI auto-sort enabled"
                : "Auto-sort paused (AI assistant still available)",
            });
        } catch {}
      }
      return NextResponse.json({ ok: true, autoSort: Boolean(body.enabled) });
    }

    if (action === "clearMemory") {
      try {
        await db.delete(aiMemory);
        await db.delete(aiItems);
        await db.delete(aiActivity);
        await db.delete(chatLogs);
        await db.insert(aiActivity).values({ kind: "settings", message: "AI memory and organizer cleared" });
      } catch {}
      return NextResponse.json({ ok: true });
    }

    if (action === "log") {
      const message = String(body.message || "").slice(0, 500);
      if (message) {
        try {
          await db.insert(aiActivity).values({ kind: String(body.kind || "info").slice(0, 60), message });
        } catch {}
      }
      return NextResponse.json({ ok: true });
    }

    if (action === "organize") {
      const snapshot: WorkspaceSnapshot = (body.snapshot || {}) as WorkspaceSnapshot;
      const result = organizeWorkspace(snapshot);
      try {
      for (const it of result.items) {
        await db
          .insert(aiItems)
          .values({
            refKey: it.refKey.slice(0, 300),
            category: it.category,
            title: it.title.slice(0, 500),
            summary: it.summary,
            tags: it.tags as unknown as string[],
            source: it.source,
            priority: it.priority,
            meta: { tasks: result.tasks.length } as never,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: aiItems.refKey,
            set: {
              category: it.category,
              title: it.title.slice(0, 500),
              summary: it.summary,
              tags: it.tags as unknown as string[],
              priority: it.priority,
              updatedAt: new Date(),
            },
          });
      }
      if (body.logActivity === true || body.reason === "manual") {
        await db.insert(aiActivity).values({ kind: "sort", message: result.summary });
      }
      } catch {}
      return NextResponse.json({ ok: true, organized: result });
    }

    // Default: chat
    const message = String(body.message || "").trim();
    if (!message) return NextResponse.json({ error: "message required" }, { status: 400 });
    const context: WorkspaceSnapshot = (body.context || {}) as WorkspaceSnapshot;
    const result = runAiCore(message.slice(0, 6000), context);

    try {
      await db.insert(chatLogs).values({ role: "user", message: message.slice(0, 6000) });
      await db.insert(chatLogs).values({ role: "assistant", message: result.reply.slice(0, 12000) });
      if (result.remember) await saveMemoryUpdates(result.remember);
      if (/(sort|organi|matlab|cst|kit)/i.test(message)) {
        await db.insert(aiActivity).values({ kind: "chat", message: `AI handled: ${message.slice(0, 120)}` });
      }
    } catch {}

    return NextResponse.json({ ok: true, ...result, engine: "novaa-core-keyless" });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : String(e) },
      { status: 500 },
    );
  }
}
