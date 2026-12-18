// dashboard.js — Spendly app logic. All data lives in localStorage.
(function () {
  "use strict";

  const P = window.SpendlyParser;
  const STORAGE_KEY = "spendly_state_v2";
  const DAY = 86400000;
  const API_BASE = location.protocol.startsWith("http") ? "" : "http://localhost:5000";

  // -------------------- DATE / FORMAT HELPERS --------------------
  const todayISO = () => P.iso(new Date());
  const daysUntil = (isoDate) => Math.round((P.fromISO(isoDate) - P.fromISO(todayISO())) / DAY);
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

  function money(n, cents = false) {
    const v = Number(n) || 0;
    return v.toLocaleString(undefined, {
      style: "currency", currency: "USD",
      minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0,
    });
  }

  function niceDate(isoDate) {
    if (!isoDate) return "—";
    const d = P.fromISO(isoDate);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
  }

  function relDays(n) {
    if (n === 0) return "today";
    if (n === 1) return "tomorrow";
    if (n === -1) return "yesterday";
    return n > 0 ? `in ${n} days` : `${-n} days ago`;
  }

  function addMonths(isoDate, n) {
    const d = P.fromISO(isoDate);
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
    return P.iso(d);
  }

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (id) => document.getElementById(id);
  const setText = (id, v) => { const el = $(id); if (el) el.textContent = v; };

  function badge(color, label) {
    return `<span class="badge"><span class="dot ${color}"></span>${esc(label)}</span>`;
  }

  // -------------------- STATE --------------------
  function demoState() {
    const t = todayISO();
    const d = (n) => P.addDays(t, n);
    const txn = (days, description, amount, category) => ({ id: uid(), date: d(-days), description, amount, category });
    return {
      version: 2,
      goal: { target: 500, saved: 180, deadline: d(84) },
      transactions: [
        txn(1, "No Frills", 46.2, "Grocery"),
        txn(2, "DoorDash", 28.5, "Takeout"),
        txn(4, "Uber", 14.75, "Transport"),
        txn(6, "Starbucks", 7.1, "Takeout"),
        txn(9, "Walmart", 62.4, "Grocery"),
        txn(11, "Netflix", 17.99, "Subscriptions"),
        txn(13, "Pizza Pizza", 24.0, "Takeout"),
        txn(15, "Spotify", 11.99, "Subscriptions"),
        txn(18, "Presto top-up", 20.0, "Transport"),
        txn(22, "Amazon", 34.99, "Shopping"),
        txn(26, "Uber Eats", 31.2, "Takeout"),
        txn(40, "Costco", 88.0, "Grocery"),
        txn(45, "DoorDash", 19.5, "Takeout"),
      ],
      food: [
        { id: uid(), name: "Milk", qty: 1, expires: d(2) },
        { id: uid(), name: "Spinach", qty: 1, expires: d(1) },
        { id: uid(), name: "Eggs", qty: 12, expires: d(14) },
        { id: uid(), name: "Rice", qty: 1, expires: d(150) },
      ],
      bills: [
        { id: uid(), name: "Credit Card", amount: 120, due: d(3), recurring: true },
        { id: uid(), name: "Phone Plan", amount: 55, due: d(9), recurring: true },
        { id: uid(), name: "Rent", amount: 950, due: d(13), recurring: true },
      ],
      subs: [
        { id: uid(), name: "Netflix", cost: 17.99, lastUsed: d(-2) },
        { id: uid(), name: "Spotify", cost: 11.99, lastUsed: d(-44) },
        { id: uid(), name: "Gym", cost: 30, lastUsed: d(-36) },
      ],
    };
  }

  function emptyState() {
    return { version: 2, goal: { target: 0, saved: 0, deadline: P.addDays(todayISO(), 90) }, transactions: [], food: [], bills: [], subs: [] };
  }

  function loadState() {
    try {
      const s = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (s && s.version === 2) return s;
    } catch (_) { /* corrupted → fall through */ }
    // Carry over the goal from the original hackathon version if present.
    const s = demoState();
    const oldGoal = parseFloat(localStorage.getItem("spendly_goal"));
    const oldSaved = parseFloat(localStorage.getItem("spendly_manualSaved"));
    if (Number.isFinite(oldGoal)) s.goal.target = oldGoal;
    if (Number.isFinite(oldSaved)) s.goal.saved = oldSaved;
    return s;
  }

  let state = loadState();
  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

  // -------------------- DERIVED DATA --------------------
  function spendBetween(fromDaysAgo, toDaysAgo) {
    const totals = {};
    P.CATEGORIES.forEach(c => { totals[c] = 0; });
    state.transactions.forEach(t => {
      const ago = -daysUntil(t.date);
      if (ago >= toDaysAgo && ago < fromDaysAgo) totals[t.category] = (totals[t.category] || 0) + Number(t.amount);
    });
    return totals;
  }
  const last30 = () => spendBetween(30, 0);
  const prev30 = () => spendBetween(60, 30);
  const sum = (obj) => Object.values(obj).reduce((a, b) => a + b, 0);

  const foodStatus = (f) => {
    const n = daysUntil(f.expires);
    if (n < 0) return { color: "red", label: "Expired", n };
    if (n <= 3) return { color: "amber", label: "Use soon", n };
    return { color: "green", label: "Good", n };
  };
  const billStatus = (b) => {
    const n = daysUntil(b.due);
    if (n < 0) return { color: "red", label: "Overdue", n };
    if (n <= 3) return { color: "amber", label: "Due soon", n };
    return { color: "green", label: "Upcoming", n };
  };
  const subStatus = (s) => {
    if (!s.lastUsed) return { color: "amber", label: "Not tracked", n: null };
    const n = -daysUntil(s.lastUsed);
    return n >= 30 ? { color: "red", label: "Unused", n } : { color: "green", label: "Active", n };
  };

  function goalStats() {
    const target = Number(state.goal.target) || 0;
    const saved = Number(state.goal.saved) || 0;
    const remaining = Math.max(0, target - saved);
    const percent = target > 0 ? Math.min(100, (saved / target) * 100) : 0;
    const daysLeft = state.goal.deadline ? daysUntil(state.goal.deadline) : null;
    const weeksLeft = daysLeft != null ? Math.max(daysLeft / 7, 0) : null;
    const weekly = remaining === 0 ? 0 : (weeksLeft && weeksLeft >= 1 ? remaining / weeksLeft : remaining);
    return { target, saved, remaining, percent, daysLeft, weeklyNeeded: weekly };
  }

  // -------------------- RENDER: GOALS --------------------
  function renderGoals() {
    const g = goalStats();
    setText("goalValue", money(g.target));
    setText("savedValue", money(g.saved));
    setText("weeklyValue", g.remaining === 0 && g.target > 0 ? "Done! 🎉" : `${money(g.weeklyNeeded)}/wk`);
    $("goalBar").style.width = `${g.percent}%`;
    setText("goalText", `${g.percent.toFixed(0)}% complete · ${money(g.remaining)} to go`);

    // Compare progress to time elapsed to see if the user is on pace.
    let status = "Healthy", color = "green", pace = "On track";
    const weeklyDiscretionary = (last30().Takeout + last30().Shopping) / (30 / 7);
    let tip;

    if (g.target <= 0) {
      status = "Set a goal"; color = "amber"; pace = "No goal yet";
      tip = "Type a goal amount above to start tracking your savings.";
    } else if (g.remaining === 0) {
      status = "Goal reached"; pace = "Complete";
      tip = "You did it! Set a new, bigger goal to keep the momentum going.";
    } else if (g.daysLeft != null && g.daysLeft < 0) {
      status = "Past due"; color = "red"; pace = "Target date passed";
      tip = `Your target date passed with ${money(g.remaining)} left. Pick a new date to get a fresh weekly target.`;
    } else {
      const weeksLeft = Math.max(1, (g.daysLeft ?? 0) / 7);
      if (g.weeklyNeeded > 0 && weeklyDiscretionary > 0 && g.weeklyNeeded > weeklyDiscretionary * 0.75) {
        status = "Needs focus"; color = "amber"; pace = "Stretch target";
      }
      if (g.weeklyNeeded > weeklyDiscretionary * 1.5 && g.weeklyNeeded > 50) {
        status = "Off track"; color = "red"; pace = "Consider a later date";
      }
      const takeoutWeekly = last30().Takeout / (30 / 7);
      const unused = state.subs.filter(s => subStatus(s).label === "Unused");
      if (unused.length) {
        const amt = unused.reduce((a, s) => a + Number(s.cost), 0);
        tip = `Save ${money(g.weeklyNeeded)} a week for ${Math.round(weeksLeft)} weeks. Pausing ${unused.map(s => s.name).join(" & ")} frees up ${money(amt)}/month.`;
      } else if (takeoutWeekly > 10) {
        tip = `Save ${money(g.weeklyNeeded)} a week. Halving takeout (${money(takeoutWeekly)}/wk lately) would cover ${Math.min(100, Math.round((takeoutWeekly / 2) / g.weeklyNeeded * 100))}% of that.`;
      } else {
        tip = `Save ${money(g.weeklyNeeded)} a week for ${Math.round(weeksLeft)} weeks to hit your goal on time.`;
      }
    }

    setText("statusText", status);
    setText("paceHint", pace);
    setText("tipText", `💡 ${tip}`);
    const dot = $("statusDot");
    dot.className = `dot ${color}`;
  }

  // -------------------- RENDER: SPENDING --------------------
  let chart = null;
  function renderSpending() {
    const totals = last30();
    const cats = P.CATEGORIES.filter(c => totals[c] > 0);
    const total = sum(totals);
    setText("spendTotal", `${money(total, true)} in the last 30 days`);
    $("chartEmpty").hidden = cats.length > 0;

    if (window.Chart) {
      const css = getComputedStyle(document.documentElement);
      const cfgData = {
        labels: cats,
        datasets: [{
          label: "Spend ($)",
          data: cats.map(c => Math.round(totals[c] * 100) / 100),
          backgroundColor: css.getPropertyValue("--bar").trim(),
          borderColor: css.getPropertyValue("--barBorder").trim(),
          borderWidth: 1, borderRadius: 10,
        }],
      };
      if (chart) { chart.data = cfgData; chart.update(); }
      else {
        chart = new Chart($("spendingChart"), {
          type: "bar",
          data: cfgData,
          options: {
            responsive: true, maintainAspectRatio: false,
            plugins: { legend: { display: false }, tooltip: { callbacks: { label: (c) => money(c.parsed.y, true) } } },
            scales: {
              x: { ticks: { color: "#3b0a22" }, grid: { display: false } },
              y: { beginAtZero: true, ticks: { color: "#3b0a22", callback: (v) => "$" + v }, grid: { color: "rgba(255,192,203,0.35)" } },
            },
          },
        });
      }
    } else if (cats.length) {
      $("chartEmpty").hidden = false;
      $("chartEmpty").textContent = "Chart unavailable offline — see transactions below.";
    }

    const rows = [...state.transactions].sort((a, b) => b.date.localeCompare(a.date));
    const wrap = $("txnTable").closest(".tableWrap");
    wrap.classList.toggle("scroll", rows.length > 8);
    $("txnTable").innerHTML = rows.length ? rows.map(t => `
      <tr>
        <td>${esc(niceDate(t.date))}</td>
        <td>${esc(t.description)}</td>
        <td>${esc(t.category)}</td>
        <td class="num">${money(t.amount, true)}</td>
        <td class="actions"><button class="btn ghost tiny" data-action="del-txn" data-id="${esc(t.id)}" aria-label="Delete">✕</button></td>
      </tr>`).join("") : `<tr class="emptyRow"><td colspan="5">No transactions yet — add one or upload a receipt.</td></tr>`;
  }

  // -------------------- RENDER: FOOD / BILLS / SUBS --------------------
  function renderFood() {
    const rows = [...state.food].sort((a, b) => a.expires.localeCompare(b.expires));
    const soon = rows.filter(f => foodStatus(f).n <= 3).length;
    setText("foodSummary", rows.length ? `${rows.length} item${rows.length > 1 ? "s" : ""}${soon ? ` · ${soon} to use soon` : ""}` : "");
    $("foodTable").innerHTML = rows.length ? rows.map(f => {
      const st = foodStatus(f);
      return `<tr>
        <td>${esc(f.name)}</td>
        <td>${esc(f.qty)}</td>
        <td>${esc(niceDate(f.expires))} <span class="muted small">(${relDays(st.n)})</span></td>
        <td>${badge(st.color, st.label)}</td>
        <td class="actions">
          <button class="btn ghost tiny" data-action="use-food" data-id="${esc(f.id)}">Used 1</button>
          <button class="btn ghost tiny" data-action="del-food" data-id="${esc(f.id)}" aria-label="Remove">✕</button>
        </td>
      </tr>`;
    }).join("") : `<tr class="emptyRow"><td colspan="5">Your fridge is empty. Add items or upload a grocery receipt.</td></tr>`;
  }

  function renderBills() {
    const rows = [...state.bills].sort((a, b) => a.due.localeCompare(b.due));
    const next30 = rows.filter(b => daysUntil(b.due) <= 30).reduce((a, b) => a + Number(b.amount), 0);
    setText("billsSummary", rows.length ? `${money(next30, true)} due in the next 30 days` : "");
    $("billsTable").innerHTML = rows.length ? rows.map(b => {
      const st = billStatus(b);
      return `<tr>
        <td>${esc(b.name)}${b.recurring ? ' <span class="muted small">↻</span>' : ""}</td>
        <td>${esc(niceDate(b.due))} <span class="muted small">(${relDays(st.n)})</span></td>
        <td class="num">${money(b.amount, true)}</td>
        <td>${badge(st.color, st.label)}</td>
        <td class="actions">
          <button class="btn ghost tiny" data-action="pay-bill" data-id="${esc(b.id)}">Mark paid</button>
          <button class="btn ghost tiny" data-action="del-bill" data-id="${esc(b.id)}" aria-label="Remove">✕</button>
        </td>
      </tr>`;
    }).join("") : `<tr class="emptyRow"><td colspan="5">No bills tracked yet.</td></tr>`;
  }

  function renderSubs() {
    const rows = [...state.subs].sort((a, b) => b.cost - a.cost);
    const monthly = rows.reduce((a, s) => a + Number(s.cost), 0);
    const unusedAmt = rows.filter(s => subStatus(s).label === "Unused").reduce((a, s) => a + Number(s.cost), 0);
    setText("subsSummary", rows.length ? `${money(monthly, true)}/mo · ${money(monthly * 12)}/yr${unusedAmt ? ` · ${money(unusedAmt, true)}/mo unused` : ""}` : "");
    $("subsTable").innerHTML = rows.length ? rows.map(s => {
      const st = subStatus(s);
      return `<tr>
        <td>${esc(s.name)}</td>
        <td class="num">${money(s.cost, true)}/mo</td>
        <td>${s.lastUsed ? `${esc(niceDate(s.lastUsed))} <span class="muted small">(${relDays(-st.n)})</span>` : "—"}</td>
        <td>${badge(st.color, st.label)}</td>
        <td class="actions">
          <button class="btn ghost tiny" data-action="use-sub" data-id="${esc(s.id)}">Used today</button>
          <button class="btn ghost tiny" data-action="del-sub" data-id="${esc(s.id)}" aria-label="Cancel">✕</button>
        </td>
      </tr>`;
    }).join("") : `<tr class="emptyRow"><td colspan="5">No subscriptions tracked yet.</td></tr>`;
  }

  // -------------------- INSIGHTS --------------------
  function renderInsights() {
    const insights = [];

    const overdue = state.bills.filter(b => billStatus(b).label === "Overdue");
    const dueSoon = state.bills.filter(b => billStatus(b).label === "Due soon");
    if (overdue.length) {
      insights.push({ level: "alert", tag: "Bills", tone: "Overdue", text: `${overdue.map(b => b.name).join(", ")} ${overdue.length > 1 ? "are" : "is"} overdue — pay soon to avoid late fees.` });
    } else if (dueSoon.length) {
      const b = dueSoon[0];
      insights.push({ level: "warn", tag: "Bills", tone: "Due soon", text: `${b.name} (${money(b.amount, true)}) is due ${relDays(daysUntil(b.due))}.` });
    }

    const unused = state.subs.filter(s => subStatus(s).label === "Unused");
    if (unused.length) {
      const amt = unused.reduce((a, s) => a + Number(s.cost), 0);
      insights.push({ level: "warn", tag: "Subscriptions", tone: "Sneaky cost", text: `You haven't used ${unused.map(s => s.name).join(" or ")} in 30+ days. Pausing saves ${money(amt * 12)}/year.` });
    }

    const expiring = state.food.filter(f => foodStatus(f).n <= 3);
    if (expiring.length) {
      const expired = expiring.filter(f => foodStatus(f).n < 0).length;
      insights.push({ level: expired ? "alert" : "warn", tag: "Food", tone: "Use it up", text: `${expiring.slice(0, 3).map(f => f.name).join(", ")}${expiring.length > 3 ? ` +${expiring.length - 3} more` : ""} ${expired ? "need attention" : "should be used in the next 3 days"}.` });
    }

    const now = last30(), before = prev30();
    let bestUp = null, bestDown = null;
    P.CATEGORIES.forEach(c => {
      if (before[c] >= 20) {
        const ch = (now[c] - before[c]) / before[c];
        if (ch >= 0.25 && (!bestUp || ch > bestUp.ch)) bestUp = { c, ch };
        if (ch <= -0.2 && (!bestDown || ch < bestDown.ch)) bestDown = { c, ch };
      }
    });
    if (bestUp) {
      insights.push({ level: "warn", tag: bestUp.c, tone: "Trending up", text: `${bestUp.c} spending is up ${Math.round(bestUp.ch * 100)}% vs the previous 30 days (${money(before[bestUp.c])} → ${money(now[bestUp.c])}).` });
    }

    const row = $("insightRow");
    const top = insights.slice(0, 3);
    if (!top.length) top.push({ level: "good", tag: "All good", tone: "Steady month", text: "No overdue bills, unused subscriptions or expiring food. Keep going!" });
    row.innerHTML = top.map(i => `
      <div class="insightChip ${i.level}">
        <div class="insightMeta"><span class="insightTag">${esc(i.tag)}</span><span class="insightTone">${esc(i.tone)}</span></div>
        <div class="insightText">${esc(i.text)}</div>
      </div>`).join("");

    const g = goalStats();
    let good;
    if (bestDown) good = `✨ Good news: ${bestDown.c} spending is down ${Math.round(-bestDown.ch * 100)}% compared to the previous 30 days.`;
    else if (g.target > 0 && g.percent >= 50) good = `✨ Good news: you're ${g.percent.toFixed(0)}% of the way to your goal.`;
    else if (g.saved > 0) good = `✨ Good news: you've already saved ${money(g.saved)}. Consistency beats perfection.`;
    else good = "✨ Small steps count: set a goal and log your first savings.";
    setText("goodNews", good);
  }

  function renderAll() {
    renderGoals();
    renderSpending();
    renderFood();
    renderBills();
    renderSubs();
    renderInsights();
  }

  function commit() { save(); renderAll(); }

  // -------------------- GOAL INPUTS --------------------
  function syncGoalInputs() {
    $("goalInput").value = state.goal.target || "";
    $("savedInput").value = state.goal.saved || "";
    $("deadlineInput").value = state.goal.deadline || "";
  }

  $("goalInput").addEventListener("input", (e) => { state.goal.target = Math.max(0, parseFloat(e.target.value) || 0); commit(); });
  $("savedInput").addEventListener("input", (e) => { state.goal.saved = Math.max(0, parseFloat(e.target.value) || 0); commit(); });
  $("deadlineInput").addEventListener("change", (e) => { state.goal.deadline = e.target.value || null; commit(); });
  $("depositForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const v = parseFloat($("depositAmount").value);
    if (!(v > 0)) return;
    state.goal.saved = Math.round(((Number(state.goal.saved) || 0) + v) * 100) / 100;
    $("depositAmount").value = "";
    syncGoalInputs();
    commit();
  });

  // -------------------- ADD FORMS --------------------
  $("txnCategory").innerHTML = P.CATEGORIES.map(c => `<option>${c}</option>`).join("");
  $("txnDate").value = todayISO();
  $("txnDesc").addEventListener("change", (e) => {
    const c = P.categorize(e.target.value);
    if (c !== "Other") $("txnCategory").value = c;
  });
  $("txnForm").addEventListener("submit", (e) => {
    e.preventDefault();
    state.transactions.push({
      id: uid(),
      description: $("txnDesc").value.trim(),
      amount: Math.round(parseFloat($("txnAmount").value) * 100) / 100,
      category: $("txnCategory").value,
      date: $("txnDate").value || todayISO(),
    });
    e.target.reset();
    $("txnDate").value = todayISO();
    commit();
  });

  $("foodForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const name = $("foodName").value.trim();
    state.food.push({
      id: uid(), name,
      qty: Math.max(1, parseInt($("foodQty").value, 10) || 1),
      expires: $("foodExpires").value || P.addDays(todayISO(), P.estimateExpiryDays(name)),
    });
    e.target.reset();
    commit();
  });

  $("billDue").value = P.addDays(todayISO(), 7);
  $("billForm").addEventListener("submit", (e) => {
    e.preventDefault();
    state.bills.push({
      id: uid(),
      name: $("billName").value.trim(),
      amount: Math.round(parseFloat($("billAmount").value) * 100) / 100,
      due: $("billDue").value,
      recurring: $("billRecurring").checked,
    });
    e.target.reset();
    $("billDue").value = P.addDays(todayISO(), 7);
    commit();
  });

  $("subLastUsed").value = todayISO();
  $("subForm").addEventListener("submit", (e) => {
    e.preventDefault();
    state.subs.push({
      id: uid(),
      name: $("subName").value.trim(),
      cost: Math.round(parseFloat($("subCost").value) * 100) / 100,
      lastUsed: $("subLastUsed").value || todayISO(),
    });
    e.target.reset();
    $("subLastUsed").value = todayISO();
    commit();
  });

  // -------------------- ROW ACTIONS (event delegation) --------------------
  const byId = (list, id) => list.find(x => x.id === id);
  const without = (list, id) => list.filter(x => x.id !== id);

  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const id = btn.dataset.id;
    switch (btn.dataset.action) {
      case "del-txn": state.transactions = without(state.transactions, id); break;
      case "del-food": state.food = without(state.food, id); break;
      case "use-food": {
        const f = byId(state.food, id);
        if (f && --f.qty <= 0) state.food = without(state.food, id);
        break;
      }
      case "del-bill":
        if (!confirm("Stop tracking this bill?")) return;
        state.bills = without(state.bills, id);
        break;
      case "pay-bill": {
        const b = byId(state.bills, id);
        if (!b) return;
        state.transactions.push({ id: uid(), date: todayISO(), description: b.name, amount: Number(b.amount), category: "Bills" });
        if (b.recurring) {
          // Roll forward until the next due date is in the future.
          do { b.due = addMonths(b.due, 1); } while (daysUntil(b.due) < 0);
        } else {
          state.bills = without(state.bills, id);
        }
        break;
      }
      case "use-sub": { const s = byId(state.subs, id); if (s) s.lastUsed = todayISO(); break; }
      case "del-sub":
        if (!confirm("Remove this subscription? (Remember to cancel it with the provider too.)")) return;
        state.subs = without(state.subs, id);
        break;
      default: return;
    }
    commit();
  });

  // -------------------- DATA MENU --------------------
  $("resetDemoBtn").addEventListener("click", () => {
    if (!confirm("Replace your data with demo data?")) return;
    state = demoState(); syncGoalInputs(); commit();
    btnCloseMenu();
  });
  $("clearAllBtn").addEventListener("click", () => {
    if (!confirm("Delete all Spendly data in this browser?")) return;
    state = emptyState(); syncGoalInputs(); commit();
    btnCloseMenu();
  });
  function btnCloseMenu() { document.querySelector(".menu").removeAttribute("open"); }

  // -------------------- RECEIPT / STATEMENT UPLOAD --------------------
  let aiAvailable = false;
  let pending = null;

  async function checkBackend() {
    try {
      const r = await fetch(`${API_BASE}/api/health`, { signal: AbortSignal.timeout(2500) });
      const j = await r.json();
      aiAvailable = !!j.ai;
    } catch (_) { aiAvailable = false; }
    const pill = $("aiPill");
    pill.textContent = aiAvailable ? "✨ AI parsing on" : "Local parsing";
    pill.classList.toggle("ai", aiAvailable);
    pill.title = aiAvailable ? "Receipts are parsed with Gemini via the Spendly server" : "Receipts are parsed in your browser. Run the Spendly server with a Gemini key for smarter parsing.";
  }

  async function analyze(text) {
    const status = $("ocrStatus");
    if (!text.trim()) { status.textContent = "No text detected — try a clearer, well-lit photo, or paste the text below."; return; }

    let result = null;
    if (aiAvailable) {
      status.textContent = "Asking AI to read the details…";
      try {
        const r = await fetch(`${API_BASE}/api/analyze`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, today: todayISO() }),
        });
        if (r.ok) result = await r.json();
      } catch (_) { /* fall back to local */ }
    }
    if (!result) result = P.analyzeText(text, todayISO());
    showReview(result);
  }

  function showReview(result) {
    // Hide subscriptions we already track.
    const known = new Set(state.subs.map(s => s.name.toLowerCase()));
    result.subscriptions = (result.subscriptions || []).filter(s => !known.has(s.name.toLowerCase()));
    pending = result;

    const groups = [
      ["transactions", "Spending", t => `${esc(t.description)} <span class="muted small">· ${esc(t.category)} · ${esc(niceDate(t.date))}</span>`, t => money(t.amount, true)],
      ["pantry", "Add to fridge & pantry", f => `${esc(f.name)} <span class="muted small">× ${esc(f.qty)} · expires ~${esc(niceDate(f.expires))}</span>`, () => ""],
      ["subscriptions", "Track as subscription", s => esc(s.name), s => `${money(s.cost, true)}/mo`],
    ];
    let html = "";
    let count = 0;
    groups.forEach(([key, title, label, right]) => {
      const list = result[key] || [];
      if (!list.length) return;
      html += `<h4>${title}</h4>`;
      list.forEach((item, i) => {
        count++;
        html += `<label class="reviewItem"><input type="checkbox" checked data-group="${key}" data-index="${i}" /><span>${label(item)}</span><span>${right(item)}</span></label>`;
      });
    });
    (result.notes || []).forEach(n => { html += `<p class="muted small">${esc(n)}</p>`; });

    $("ocrStatus").textContent = count
      ? `Found ${count} thing${count > 1 ? "s" : ""}${result.source === "ai" ? " (AI)" : ""} — review below.`
      : "Couldn't find any purchases in that text. You can edit the text below and try again.";
    $("reviewContent").innerHTML = html;
    $("reviewBox").hidden = count === 0;
    $("reviewAccept").hidden = count === 0;
    if (count) $("reviewBox").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  $("reviewAccept").addEventListener("click", () => {
    if (!pending) return;
    let added = 0;
    document.querySelectorAll("#reviewContent input[type=checkbox]:checked").forEach(cb => {
      const item = pending[cb.dataset.group][Number(cb.dataset.index)];
      if (!item) return;
      added++;
      if (cb.dataset.group === "transactions") {
        state.transactions.push({ id: uid(), date: item.date, description: item.description, amount: Number(item.amount), category: P.CATEGORIES.includes(item.category) ? item.category : "Other" });
      } else if (cb.dataset.group === "pantry") {
        const existing = state.food.find(f => f.name.toLowerCase() === item.name.toLowerCase());
        if (existing) { existing.qty += Number(item.qty) || 1; existing.expires = item.expires; }
        else state.food.push({ id: uid(), name: item.name, qty: Number(item.qty) || 1, expires: item.expires });
      } else if (cb.dataset.group === "subscriptions") {
        state.subs.push({ id: uid(), name: item.name, cost: Number(item.cost), lastUsed: item.lastUsed || todayISO() });
      }
    });
    pending = null;
    $("reviewBox").hidden = true;
    $("ocrStatus").textContent = `Added ${added} item${added === 1 ? "" : "s"} to your dashboard ✅`;
    commit();
  });

  $("reviewDiscard").addEventListener("click", () => {
    pending = null;
    $("reviewBox").hidden = true;
    $("ocrStatus").textContent = "Discarded.";
  });

  $("analyzeTextBtn").addEventListener("click", () => analyze($("ocrText").value));

  $("receiptInput").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";            // allow re-uploading the same file
    if (!file) return;
    const status = $("ocrStatus");
    $("reviewBox").hidden = true;

    if (!window.Tesseract) {
      status.textContent = "The OCR library couldn't load (are you offline?). Paste the text below instead.";
      $("ocrText").closest("details").open = true;
      return;
    }

    try {
      status.textContent = "Reading image…";
      const result = await Tesseract.recognize(file, "eng", {
        logger: m => { if (m.status === "recognizing text") status.textContent = `Reading image… ${Math.round(m.progress * 100)}%`; },
      });
      const text = (result && result.data && result.data.text) || "";
      $("ocrText").value = text.trim();
      await analyze(text);
    } catch (err) {
      console.error(err);
      status.textContent = "Couldn't read that image — try a clearer photo, or paste the text below.";
    }
  });

  // -------------------- NAV + HEADER --------------------
  setText("todayPill", new Date().toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }));

  const links = document.querySelectorAll(".sectionLink");
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      links.forEach(a => a.classList.toggle("active", a.dataset.target === entry.target.id));
    });
  }, { rootMargin: "-40% 0px -55% 0px" });
  links.forEach(a => { const s = $(a.dataset.target); if (s) observer.observe(s); });

  // -------------------- INIT --------------------
  syncGoalInputs();
  save();
  renderAll();
  checkBackend();
})();
