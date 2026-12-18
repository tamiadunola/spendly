// Spendly server: serves the frontend and (optionally) uses Gemini to turn
// receipt / bank-statement text into structured data. Without a GEMINI_API_KEY
// the app still works — the browser falls back to its built-in parser.
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND_DIR = path.resolve(__dirname, "../frontend");
const require = createRequire(import.meta.url);
const parser = require(path.join(FRONTEND_DIR, "parser.js"));

const PORT = Number(process.env.PORT) || 5000;
const API_KEY = process.env.GEMINI_API_KEY && !/YOUR_API_KEY/i.test(process.env.GEMINI_API_KEY) ? process.env.GEMINI_API_KEY : "";
const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (req, res) => {
  res.json({ ok: true, ai: Boolean(API_KEY), model: API_KEY ? MODEL : null });
});

// ---------- helpers to sanitise whatever the model returns ----------
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const num = (v) => {
  const n = Math.abs(parseFloat(String(v).replace(/[^0-9.\-]/g, "")));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};
const str = (v, max = 80) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const date = (v, fallback) => (ISO_RE.test(String(v)) ? String(v) : fallback);

function sanitize(raw, today) {
  const out = { kind: raw.kind === "statement" ? "statement" : "receipt", transactions: [], pantry: [], subscriptions: [], notes: [], source: "ai" };

  for (const t of Array.isArray(raw.transactions) ? raw.transactions : []) {
    const amount = num(t.amount);
    const description = str(t.description) || "Purchase";
    if (amount <= 0) continue;
    const category = parser.CATEGORIES.includes(t.category) ? t.category : parser.categorize(description);
    out.transactions.push({ date: date(t.date, today), description, amount, category });
  }
  for (const f of Array.isArray(raw.pantry) ? raw.pantry : []) {
    const name = str(f.name, 60);
    if (!name) continue;
    const qty = Math.max(1, Math.round(Number(f.qty) || 1));
    const days = Number.isFinite(Number(f.shelfLifeDays)) && Number(f.shelfLifeDays) > 0
      ? Math.min(365, Math.round(Number(f.shelfLifeDays)))
      : parser.estimateExpiryDays(name);
    out.pantry.push({ name, qty, expires: parser.addDays(today, days) });
  }
  for (const s of Array.isArray(raw.subscriptions) ? raw.subscriptions : []) {
    const name = str(s.name, 60);
    const cost = num(s.cost);
    if (name && cost > 0) out.subscriptions.push({ name, cost, lastUsed: date(s.lastUsed, today) });
  }
  if (Array.isArray(raw.notes)) out.notes = raw.notes.slice(0, 3).map((n) => str(n, 200)).filter(Boolean);
  return out;
}

function buildPrompt(text, today) {
  return `You are the parser for Spendly, a personal budgeting app. Today is ${today}.
The text below was produced by OCR from a photo of either a shopping RECEIPT or a BANK/CARD STATEMENT. It may contain OCR errors; correct obvious ones.

Return ONLY JSON with this shape:
{
  "kind": "receipt" | "statement",
  "transactions": [{ "date": "YYYY-MM-DD", "description": string, "amount": number, "category": one of ${JSON.stringify(parser.CATEGORIES)} }],
  "pantry": [{ "name": string, "qty": integer, "shelfLifeDays": integer }],
  "subscriptions": [{ "name": string, "cost": number, "lastUsed": "YYYY-MM-DD" }],
  "notes": [string]
}

Rules:
- RECEIPT: exactly one transaction for the final total paid (including tax), described by the store name. Use the receipt date or ${today}.
- STATEMENT: one transaction per purchase/debit. Skip deposits, payroll, refunds and transfers in.
- amounts are positive numbers.
- pantry: only perishable or pantry FOOD items bought on a receipt, with a clean human name (e.g. "Milk", "Chicken breast") and typical shelf life in days once home.
- subscriptions: recurring services (streaming, music, software, gym, etc.) that appear.
- notes: at most 2 short, friendly observations (optional).

TEXT:
"""
${text}
"""`;
}

app.post("/api/analyze", async (req, res) => {
  const text = str(req.body?.text, 20000);
  const today = date(req.body?.today, parser.iso(new Date()));
  if (!text) return res.status(400).json({ error: "text is required" });
  if (!API_KEY) return res.status(503).json({ error: "AI parsing is not configured (set GEMINI_API_KEY)" });

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`;
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: buildPrompt(text, today) }] }],
        generationConfig: { temperature: 0, responseMimeType: "application/json" },
      }),
      signal: AbortSignal.timeout(30000),
    });
    const body = await r.json();
    if (!r.ok) throw new Error(body?.error?.message || `Gemini returned ${r.status}`);

    const out = body?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    const json = JSON.parse(out.replace(/^```(?:json)?\s*|\s*```$/g, ""));
    res.json(sanitize(json, today));
  } catch (err) {
    console.error("Gemini error:", err.message);
    res.status(502).json({ error: err.message });
  }
});

// Serve the app itself.
app.use(express.static(FRONTEND_DIR));

app.listen(PORT, () => {
  console.log(`Spendly running at http://localhost:${PORT}`);
  console.log(API_KEY ? `AI parsing: on (${MODEL})` : "AI parsing: off (no GEMINI_API_KEY) — using the built-in parser");
});
