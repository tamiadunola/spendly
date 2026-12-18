# Spendly 💗

**Save smarter: goals, groceries, bills & subscriptions — in one calm dashboard.**

Spendly helps you hit a savings goal by keeping an eye on the small things that leak money:
takeout creep, forgotten subscriptions, food that goes bad, and bills that sneak up on you.

## Features

- 🎯 **Savings goal**: set a target and a date. Spendly works out how much to save each week, tracks your progress and gives tips based on your real spending.
- 💸 **Spending breakdown**: a chart of the last 30 days by category, a transaction list, and trend alerts (e.g. "Takeout is up 40%").
- 📎 **Receipt & statement scanning**: upload a photo. Text is read in your browser (Tesseract.js), then purchases, groceries and subscriptions are pulled out for you to **review before saving**. You can also paste statement text.
- 🍓 **Fridge & pantry**: shelf life is estimated automatically, and items are flagged *Use soon* / *Expired*.
- 📅 **Bills**: *Due soon* / *Overdue* flags. *Mark paid* logs the payment and rolls monthly bills forward.
- 🧾 **Subscriptions**: monthly and yearly totals, and anything unused for 30+ days is flagged.
- ✨ **Optional AI parsing**: add a Gemini API key for smarter receipt understanding. Without it, a built-in parser is used.

All data stays in your browser (localStorage). Use the ⚙︎ menu to load demo data or clear everything.

## Run it

Requires Node.js 18+.

```bash
cd backend
npm install
npm start
```

Open <http://localhost:5000>.

You can also just open `frontend/index.html` directly in a browser. Everything works except AI parsing.

### Optional: AI receipt parsing

```bash
cp backend/.env.example backend/.env
# then put your key from https://aistudio.google.com/apikey in GEMINI_API_KEY
```

Restart the server. The header pill switches to **✨ AI parsing on**. If the AI call fails, Spendly falls back to the built-in parser.

## Project layout

```
frontend/
  index.html     UI
  style.css      styles
  dashboard.js   app logic (state, rendering, forms, upload flow)
  parser.js      receipt / statement text → transactions, pantry items, subscriptions
backend/
  server.js      Express: serves the frontend, /api/health, /api/analyze (Gemini)
tests/
  parser.test.cjs
```

## Tests

```bash
cd backend && npm test
```
