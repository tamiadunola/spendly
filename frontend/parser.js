// parser.js — turns OCR / pasted text from a receipt or bank statement into
// structured data. Pure functions, no DOM: works in the browser (window.SpendlyParser)
// and in Node (module.exports) so it can be tested.
(function (root) {
  "use strict";

  const CATEGORIES = ["Grocery", "Takeout", "Transport", "Subscriptions", "Shopping", "Bills", "Other"];

  // Keyword → category. Checked in order, first hit wins.
  const CATEGORY_KEYWORDS = [
    ["Takeout", ["doordash", "uber eats", "ubereats", "skip the dishes", "skipthedishes", "grubhub", "restaurant", "cafe", "coffee", "starbucks", "tim hortons", "mcdonald", "burger", "pizza", "subway", "kfc", "chipotle", "taco", "sushi", "wendy", "domino", "bar & grill"]],
    ["Transport", ["uber", "lyft", "transit", "metro", "presto", "parking", "shell", "esso", "petro", "chevron", "exxon", "gas station", "fuel", "taxi", "train", "bus "]],
    ["Subscriptions", ["netflix", "spotify", "disney", "hulu", "apple.com", "icloud", "youtube", "prime video", "amazon prime", "crave", "hbo", "max.com", "paramount", "audible", "xbox", "playstation", "patreon", "chatgpt", "adobe"]],
    ["Bills", ["hydro", "electric", "utility", "rogers", "bell ", "telus", "verizon", "at&t", "t-mobile", "comcast", "internet", "insurance", "rent", "mortgage", "phone plan", "water bill"]],
    ["Grocery", ["walmart", "costco", "loblaw", "no frills", "nofrills", "sobeys", "metro inc", "food basics", "freshco", "kroger", "safeway", "whole foods", "trader joe", "aldi", "lidl", "grocery", "supermarket", "market", "save-on", "superstore", "fortinos", "zehrs"]],
    ["Shopping", ["amazon", "target", "best buy", "ikea", "shein", "zara", "h&m", "winners", "shoppers", "cvs", "walgreens", "dollarama", "etsy", "ebay"]],
  ];

  // Subscription services we can suggest adding to the subscriptions list.
  const SUBSCRIPTION_NAMES = {
    netflix: "Netflix", spotify: "Spotify", disney: "Disney+", hulu: "Hulu",
    "youtube": "YouTube Premium", "prime video": "Prime Video", "amazon prime": "Amazon Prime",
    crave: "Crave", hbo: "HBO Max", "max.com": "Max", paramount: "Paramount+",
    audible: "Audible", icloud: "iCloud+", "apple.com": "Apple", patreon: "Patreon",
    xbox: "Xbox Game Pass", playstation: "PlayStation Plus", chatgpt: "ChatGPT", adobe: "Adobe",
  };

  // Shelf life in days, by keyword (first hit wins).
  const EXPIRY_RULES = [
    [["chicken", "beef", "pork", "fish", "salmon", "shrimp", "ground", "turkey", "meat", "steak", "bacon", "sausage", "ham"], 2],
    [["berries", "strawberr", "raspberr", "blueberr", "spinach", "lettuce", "salad", "herbs", "cilantro"], 4],
    [["banana", "avocado", "tomato", "peach", "pear"], 5],
    [["bread", "bagel", "bun", "tortilla"], 5],
    [["milk", "cream"], 7],
    [["apple", "orange", "grape", "carrot", "pepper", "cucumber", "broccoli", "mushroom", "zucchini", "celery"], 7],
    [["yogurt", "yoghurt", "tofu", "hummus", "juice"], 10],
    [["cheese", "butter", "egg"], 21],
    [["potato", "onion", "garlic"], 30],
    [["rice", "pasta", "beans", "flour", "sugar", "oats", "cereal", "canned", "noodle", "lentil", "coffee", "tea"], 180],
  ];

  const FOOD_WORDS = EXPIRY_RULES.flatMap(([words]) => words);

  // Keywords must start at a word boundary ("rent" should not match "current").
  const kwCache = new Map();
  function hasWord(text, word) {
    let re = kwCache.get(word);
    if (!re) {
      re = new RegExp("(^|[^a-z0-9])" + word.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      kwCache.set(word, re);
    }
    return re.test(text);
  }

  // Receipt lines that hold an amount but are not purchased items.
  const NON_ITEM = /\b(sub\s*-?total|total|tax|hst|gst|pst|vat|change|cash|visa|master\s*card|mastercard|amex|debit|credit|tender|balance|saving|savings|discount|coupon|tip|gratuity|points|rounding|approved|auth|card|payment|you saved)\b/i;
  const INCOME = /\b(deposit|payroll|salary|direct dep|e-?transfer (in|received|from)|transfer (in|from)|refund|interest paid|interest earned|reimburse)/i;

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const MONTH_RE = "(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?";

  // Amounts like 12.34, $12.34, -12.34, 1,234.56, (12.34). OCR often turns "." into ","
  // so "12,34" at the end of a line is accepted too.
  const AMOUNT_RE = /(?:^|[\s$(+-])(\$?\s?-?\d{1,3}(?:,\d{3})*[.,]\d{2}|\$?\s?-?\d+[.,]\d{2})(?=$|[\s)A-Za-z*])/g;

  function pad(n) { return String(n).padStart(2, "0"); }
  function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
  function fromISO(s) { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, m - 1, d); }
  function addDays(isoDate, n) { const d = fromISO(isoDate); d.setDate(d.getDate() + n); return iso(d); }
  function round2(n) { return Math.round(n * 100) / 100; }

  function validDate(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null;
    const dt = new Date(y, m - 1, d);
    return dt.getMonth() === m - 1 ? iso(dt) : null;
  }

  // A date with no year is assumed to be the most recent such date not in the future.
  function guessYear(m, d, today) {
    const t = fromISO(today);
    let y = t.getFullYear();
    if (new Date(y, m - 1, d) > t) y -= 1;
    return y;
  }

  // Returns { date, match } for the first date found in a line, or null.
  function findDate(line, today) {
    let m;
    if ((m = line.match(/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/))) {
      const v = validDate(+m[1], +m[2], +m[3]); if (v) return { date: v, match: m[0] };
    }
    if ((m = line.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b/))) {
      let y = +m[3]; if (y < 100) y += 2000;
      // Prefer month/day; fall back to day/month when the first part can't be a month.
      const v = validDate(y, +m[1], +m[2]) || validDate(y, +m[2], +m[1]); if (v) return { date: v, match: m[0] };
    }
    if ((m = line.match(new RegExp(`\\b${MONTH_RE}\\s+(\\d{1,2})(?:,?\\s+(20\\d{2}))?\\b`, "i")))) {
      const mo = MONTHS[m[1].toLowerCase().slice(0, 3)], d = +m[2];
      const v = validDate(m[3] ? +m[3] : guessYear(mo, d, today), mo, d); if (v) return { date: v, match: m[0] };
    }
    if ((m = line.match(new RegExp(`\\b(\\d{1,2})\\s+${MONTH_RE}(?:\\s+(20\\d{2}))?\\b`, "i")))) {
      const mo = MONTHS[m[2].toLowerCase().slice(0, 3)], d = +m[1];
      const v = validDate(m[3] ? +m[3] : guessYear(mo, d, today), mo, d); if (v) return { date: v, match: m[0] };
    }
    if ((m = line.match(/^\s*(\d{1,2})\/(\d{1,2})\b(?![/.\d])/))) {
      const v = validDate(guessYear(+m[1], +m[2], today), +m[1], +m[2]); if (v) return { date: v, match: m[0] };
    }
    return null;
  }

  function findAmounts(line) {
    const out = [];
    AMOUNT_RE.lastIndex = 0;
    let m;
    while ((m = AMOUNT_RE.exec(line))) {
      const rawTok = m[1];
      let s = rawTok.replace(/[$\s]/g, "");
      // "1,234.56" → thousands separator; "12,34" → decimal comma
      s = /,\d{2}$/.test(s) && !/\./.test(s) ? s.replace(/,(\d{2})$/, ".$1") : s.replace(/,/g, "");
      const v = Math.abs(parseFloat(s));
      if (Number.isFinite(v) && v > 0 && v < 100000) out.push({ value: v, text: rawTok });
    }
    return out;
  }

  function categorize(text) {
    const t = String(text).toLowerCase();
    for (const [cat, words] of CATEGORY_KEYWORDS) {
      if (words.some(w => hasWord(t, w))) return cat;
    }
    return "Other";
  }

  function subscriptionName(text) {
    const t = String(text).toLowerCase();
    const key = Object.keys(SUBSCRIPTION_NAMES).find(k => hasWord(t, k));
    return key ? SUBSCRIPTION_NAMES[key] : null;
  }

  function estimateExpiryDays(name) {
    const t = String(name).toLowerCase();
    for (const [words, days] of EXPIRY_RULES) {
      if (words.some(w => hasWord(t, w))) return days;
    }
    return 10;
  }

  function isFood(name) {
    const t = String(name).toLowerCase();
    return FOOD_WORDS.some(w => hasWord(t, w));
  }

  function titleCase(s) {
    return s.toLowerCase().replace(/\b([a-z])/g, c => c.toUpperCase());
  }

  function cleanLabel(s) {
    return s
      .replace(/[|_*#=~<>{}[\]\\]/g, " ")
      .replace(/\b\d{6,}\b/g, " ")          // long codes / card numbers / UPCs
      .replace(/\s{2,}/g, " ")
      .replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, "")
      .trim();
  }

  function stripAmounts(line, amounts) {
    let s = line;
    amounts.forEach(a => { s = s.replace(a.text, " "); });
    return s.replace(/[$]/g, " ");
  }

  function parseStatement(lines, today) {
    const transactions = [];
    const subs = new Map();
    let skippedIncome = 0, skippedIncomeTotal = 0;

    lines.forEach(line => {
      const d = findDate(line, today);
      const amounts = findAmounts(d ? line.replace(d.match, " ") : line);
      if (!d || !amounts.length) return;

      // Statements often show "amount  balance": the first amount is the transaction.
      const amt = amounts[0];
      const desc = cleanLabel(stripAmounts(line.replace(d.match, " "), amounts)) || "Transaction";

      if (INCOME.test(line) || /\+\s?\$?\d/.test(line)) {
        skippedIncome++; skippedIncomeTotal += amt.value;
        return;
      }
      const category = categorize(desc);
      transactions.push({ date: d.date, description: titleCase(desc).slice(0, 80), amount: round2(amt.value), category });

      const sub = subscriptionName(desc);
      if (sub && !subs.has(sub)) subs.set(sub, { name: sub, cost: round2(amt.value), lastUsed: d.date });
    });

    return {
      kind: "statement",
      transactions,
      pantry: [],
      subscriptions: [...subs.values()],
      notes: skippedIncome ? [`Skipped ${skippedIncome} deposit${skippedIncome > 1 ? "s" : ""} ($${skippedIncomeTotal.toFixed(2)}) — log savings in your goal if you set some aside.`] : [],
    };
  }

  function parseReceipt(lines, rawText, today) {
    const lower = rawText.toLowerCase();

    // Merchant: first line with real letters and no price.
    const merchantLine = lines.find(l => /[a-z]{3,}/i.test(l) && !findAmounts(l).length && !findDate(l, today));
    const merchant = merchantLine ? titleCase(cleanLabel(merchantLine)).slice(0, 60) : "Receipt";

    let date = today;
    for (const l of lines) { const d = findDate(l, today); if (d) { date = d.date; break; } }
    if (date > today) date = today;

    let total = null;
    const items = [];
    lines.forEach(line => {
      const amounts = findAmounts(line);
      if (!amounts.length) return;
      const l = line.toLowerCase();
      if (/\b(grand\s*)?total\b/.test(l) && !/sub\s*-?total/.test(l)) {
        total = amounts[amounts.length - 1].value;       // keep the last "TOTAL" line
        return;
      }
      if (total == null && /\b(amount|balance)\s+due\b/.test(l)) {
        total = amounts[amounts.length - 1].value;
        return;
      }
      if (NON_ITEM.test(line)) return;

      let label = stripAmounts(line, amounts);
      let qty = 1;
      const q = label.match(/^\s*(\d{1,2})\s*(?:x|@|\s)\s*(?=[a-z])/i) || label.match(/\b(\d{1,2})\s*@/);
      if (q) { qty = Math.max(1, +q[1]); label = label.replace(q[0], " "); }
      label = cleanLabel(label.replace(/\b\d+(\.\d+)?\s*(kg|lb|g|ml|l|oz)\b/gi, " "));
      if (!/[a-z]{2,}/i.test(label)) return;
      items.push({ name: titleCase(label).slice(0, 60), qty, price: amounts[amounts.length - 1].value });
    });

    const itemSum = round2(items.reduce((s, i) => s + i.price, 0));
    if (total == null) total = itemSum || null;

    const pantry = items
      .filter(i => isFood(i.name))
      .map(i => ({ name: i.name, qty: i.qty, expires: addDays(today, estimateExpiryDays(i.name)) }));

    let category = categorize(merchant);
    if (category === "Other") category = pantry.length >= 2 ? "Grocery" : categorize(lower);
    if (category === "Other" && pantry.length) category = "Grocery";

    const sub = subscriptionName(lower);
    return {
      kind: "receipt",
      merchant,
      transactions: total ? [{ date, description: merchant, amount: round2(total), category }] : [],
      pantry,
      subscriptions: sub && total ? [{ name: sub, cost: round2(total), lastUsed: date }] : [],
      notes: items.length ? [`Found ${items.length} line item${items.length > 1 ? "s" : ""}${pantry.length ? `, ${pantry.length} of them food` : ""}.`] : [],
    };
  }

  function analyzeText(rawText, today) {
    today = today || iso(new Date());
    const raw = String(rawText || "");
    const lines = raw.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!lines.length) return { kind: "empty", transactions: [], pantry: [], subscriptions: [], notes: ["No text found."] };

    // Statement = several lines that each have both a date and an amount.
    const datedLines = lines.filter(l => {
      const d = findDate(l, today);
      return d && findAmounts(l.replace(d.match, " ")).length;
    }).length;

    return datedLines >= 2 ? parseStatement(lines, today) : parseReceipt(lines, raw, today);
  }

  const api = { CATEGORIES, analyzeText, categorize, estimateExpiryDays, isFood, findDate, findAmounts, iso, fromISO, addDays };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SpendlyParser = api;
})(typeof window !== "undefined" ? window : globalThis);
