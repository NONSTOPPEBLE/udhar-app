export function slugHandle(raw) {
  const clean = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9._]/g, "");
  return clean ? `@${clean}` : "";
}

export function formatINR(amount) {
  const n = Number(amount) || 0;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(n);
}

export async function hashPin(pin) {
  const data = new TextEncoder().encode(`udhar_pin_v2:${String(pin).trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Computes net balance per memberId:
 * Positive = should receive money; Negative = owes money.
 */
export function computeBalances(members = [], expenses = [], settlements = []) {
  const net = {};
  for (const m of members) net[m.id] = 0;

  for (const exp of expenses) {
    const amount = Number(exp.amount) || 0;
    if (amount <= 0) continue;
    const splits = exp.splits || {};
    if (net[exp.payerId] === undefined) net[exp.payerId] = 0;
    net[exp.payerId] += amount;

    for (const [memberId, share] of Object.entries(splits)) {
      if (net[memberId] === undefined) net[memberId] = 0;
      net[memberId] -= Number(share) || 0;
    }
  }

  for (const st of settlements) {
    const amt = Number(st.amount) || 0;
    if (amt <= 0) continue;
    if (net[st.fromId] === undefined) net[st.fromId] = 0;
    if (net[st.toId] === undefined) net[st.toId] = 0;
    // fromId paid toId, reducing fromId's debt and toId's receivable
    net[st.fromId] += amt;
    net[st.toId] -= amt;
  }

  for (const id of Object.keys(net)) {
    net[id] = Math.round(net[id] * 100) / 100;
  }
  return net;
}

/**
 * Greedy minimum-transaction settlement graph:
 * Returns [{ fromId, toId, amount }]
 */
export function simplifyDebts(members = [], expenses = [], settlements = []) {
  const net = computeBalances(members, expenses, settlements);
  const debtors = [];
  const creditors = [];

  for (const m of members) {
    const bal = net[m.id] || 0;
    if (bal < -0.01) debtors.push({ id: m.id, amt: -bal });
    else if (bal > 0.01) creditors.push({ id: m.id, amt: bal });
  }

  debtors.sort((a, b) => b.amt - a.amt);
  creditors.sort((a, b) => b.amt - a.amt);

  const transfers = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const d = debtors[i];
    const c = creditors[j];
    const pay = Math.round(Math.min(d.amt, c.amt) * 100) / 100;

    if (pay > 0.01) {
      transfers.push({ fromId: d.id, toId: c.id, amount: pay });
    }

    d.amt = Math.round((d.amt - pay) * 100) / 100;
    c.amt = Math.round((c.amt - pay) * 100) / 100;

    if (d.amt <= 0.01) i++;
    if (c.amt <= 0.01) j++;
  }

  return transfers;
}
