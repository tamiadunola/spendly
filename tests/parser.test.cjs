const test = require("node:test");
const assert = require("node:assert");
const P = require("../frontend/parser.js");

const today = "2026-12-18";

test("parses a grocery receipt into one transaction + pantry items", () => {
  const r = P.analyzeText(`NO FRILLS
123 Main St
12/14/2026 10:42
2 x BANANAS 1.98
MILK 2% 4L 5.49
WHOLE WHEAT BREAD 2.99
DISH SOAP 3.49
SUBTOTAL 13.95
HST 0.45
TOTAL 14.40
VISA ****1234 14.40`, today);
  assert.equal(r.kind, "receipt");
  assert.deepEqual(r.transactions, [{ date: "2026-12-14", description: "No Frills", amount: 14.4, category: "Grocery" }]);
  assert.deepEqual(r.pantry.map(p => [p.name, p.qty]), [["Bananas", 2], ["Milk 2%", 1], ["Whole Wheat Bread", 1]]);
});

test("receipt without a TOTAL line sums the items", () => {
  const r = P.analyzeText("Corner Store\nApples 3.00\nCheese 4.50", today);
  assert.equal(r.transactions[0].amount, 7.5);
});

test("parses a bank statement, skipping deposits", () => {
  const r = P.analyzeText(`2026-12-01 NETFLIX.COM 17.99 1,234.56
2026-12-02 UBER *TRIP 23.10 1,211.46
12/05/2026 PAYROLL DEPOSIT +1,500.00 2,711.46
Dec 07 WALMART SUPERCENTER 84.12 2,627.34`, today);
  assert.equal(r.kind, "statement");
  assert.deepEqual(r.transactions.map(t => [t.date, t.category, t.amount]), [
    ["2026-12-01", "Subscriptions", 17.99],
    ["2026-12-02", "Transport", 23.1],
    ["2026-12-07", "Grocery", 84.12],
  ]);
  assert.deepEqual(r.subscriptions.map(s => s.name), ["Netflix"]);
  assert.equal(r.notes.length, 1);
});

test("dates without a year are never in the future", () => {
  assert.equal(P.findDate("Dec 30 coffee 3.00", today).date, "2025-12-30");
  assert.equal(P.findDate("Dec 01 coffee 3.00", today).date, "2026-12-01");
});

test("keywords match on word boundaries", () => {
  assert.equal(P.categorize("Payment to current account"), "Other");
  assert.equal(P.categorize("Monthly rent"), "Bills");
  assert.equal(P.categorize("UBER EATS order"), "Takeout");
  assert.equal(P.estimateExpiryDays("Green tea"), 180);
  assert.equal(P.estimateExpiryDays("Steak"), 2);
});

test("empty input is handled", () => {
  assert.equal(P.analyzeText("", today).kind, "empty");
});
