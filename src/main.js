import "./style.css";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, onSnapshot, setDoc } from "firebase/firestore";

const STORAGE_KEY = "udhar_ledger_v4";
const SYNC_CFG_KEY = "udhar_firebase_cfg_v1";

// Paste your Firebase web config below (or save it inside the Sync tab) for live multi-device sync
const EMBEDDED_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDg9yDla0yrbyjGlmH4FqXR1IvTwcOF_ps",
  authDomain: "udhar-app-9c23e.firebaseapp.com",
  projectId: "udhar-app-9c23e",
  appId: "1:750033284553:web:27634be5d0452cb7dccc18"
};

const defaultState = {
  activeTab: "split",
  activeUserId: "u_vatsal",
  groupCode: "hostel-circle",
  members: [
    { id: "u_vatsal", name: "Vatsal", isAdmin: true },
    { id: "u_rahul", name: "Rahul", isAdmin: false },
    { id: "u_aman", name: "Aman", isAdmin: false },
    { id: "u_dev", name: "Dev", isAdmin: false },
  ],
  draftBill: {
    title: "Breakfast",
    payerId: "u_rahul",
    dueDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    items: [
      { id: "i_1", name: "Aloo Paratha", qty: 3, price: 60, participants: ["u_vatsal", "u_rahul", "u_aman"] },
      { id: "i_2", name: "Chaas", qty: 2, price: 30, participants: ["u_vatsal", "u_dev"] },
      { id: "i_3", name: "Dosa", qty: 1, price: 80, participants: ["u_dev"] },
    ],
  },
  debts: [],
};

const ADMIN_PIN_KEY = "udhar_admin_pin_v1";
const ADMIN_UNLOCK_KEY = "udhar_admin_unlocked_v1";

function getAdminPin() {
  return localStorage.getItem(ADMIN_PIN_KEY) || "1234";
}

function isAdminUnlocked() {
  return sessionStorage.getItem(ADMIN_UNLOCK_KEY) === "1";
}

function verifyAdminPin(promptText = "Enter 4-digit Admin PIN:") {
  if (isAdminUnlocked()) return true;
  const entered = window.prompt(promptText);
  if (entered === null) return false;
  if (entered.trim() === getAdminPin()) {
    sessionStorage.setItem(ADMIN_UNLOCK_KEY, "1");
    return true;
  }
  window.alert("Incorrect Admin PIN.");
  return false;
}

let state = loadState();
let cloudDocRef = null;
let syncMode = "local"; // "local" | "cloud"
let unsubscribeCloud = null;

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    return { ...structuredClone(defaultState), ...JSON.parse(raw) };
  } catch {
    return structuredClone(defaultState);
  }
}

function getSavedFirebaseConfig() {
  if (EMBEDDED_FIREBASE_CONFIG && EMBEDDED_FIREBASE_CONFIG.apiKey) {
    return EMBEDDED_FIREBASE_CONFIG;
  }
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  if (cloudDocRef && syncMode === "cloud") {
    const { activeTab, activeUserId, ...sharedData } = state;
    setDoc(cloudDocRef, { ...sharedData, updatedAt: Date.now() }, { merge: true }).catch(() => {});
  }
}

function connectCloudIfConfigured() {
  if (unsubscribeCloud) {
    unsubscribeCloud();
    unsubscribeCloud = null;
  }
  const cfg = getSavedFirebaseConfig();
  if (!cfg || !cfg.apiKey || !cfg.projectId) {
    cloudDocRef = null;
    syncMode = "local";
    return;
  }

  try {
    const app = initializeApp(cfg, "udhar-shared");
    const db = getFirestore(app);
    const code = (state.groupCode || "hostel-circle").trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-") || "hostel-circle";
    cloudDocRef = doc(db, "udhar_groups", code);
    syncMode = "cloud";

    unsubscribeCloud = onSnapshot(cloudDocRef, (snap) => {
      if (snap.exists()) {
        const remote = snap.data();
        state = {
          ...state,
          members: Array.isArray(remote.members) ? remote.members : state.members,
          debts: Array.isArray(remote.debts) ? remote.debts : state.debts,
          draftBill: remote.draftBill ? { ...state.draftBill, ...remote.draftBill } : state.draftBill,
        };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        render();
      } else {
        const { activeTab, activeUserId, ...sharedData } = state;
        setDoc(cloudDocRef, { ...sharedData, updatedAt: Date.now() }).catch(() => {});
      }
    });
  } catch {
    cloudDocRef = null;
    syncMode = "local";
  }
}

function getMemberName(id) {
  return state.members.find((m) => m.id === id)?.name || "Friend";
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function computeItemizedShares(items) {
  const totals = {};
  const breakdowns = {};

  for (const m of state.members) {
    totals[m.id] = 0;
    breakdowns[m.id] = [];
  }

  for (const item of items) {
    const lineTotal = round2((Number(item.qty) || 1) * (Number(item.price) || 0));
    const list = item.participants || [];
    if (lineTotal <= 0 || list.length === 0) continue;

    const share = round2(lineTotal / list.length);
    const label = item.name.trim() || "Item";
    for (const uid of list) {
      if (!(uid in totals)) continue;
      totals[uid] = round2(totals[uid] + share);
      breakdowns[uid].push(`${label} (â‚¹${share})`);
    }
  }

  return { totals, breakdowns };
}

function createDebtsFromDraft() {
  const { title, payerId, dueDate, items } = state.draftBill;
  const { totals, breakdowns } = computeItemizedShares(items);
  const createdAt = new Date().toISOString().slice(0, 10);

  let created = 0;
  for (const m of state.members) {
    if (m.id === payerId) continue;
    const amt = totals[m.id] || 0;
    if (amt <= 0) continue;

    state.debts.unshift({
      id: "d_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      title: title.trim() || "Group Expense",
      payerId,
      debtorId: m.id,
      amount: amt,
      itemsBreakdown: breakdowns[m.id],
      dueDate: dueDate || "",
      createdAt,
      method: "qr",
      status: "pending",
      fixedQrDataUrl: "",
    });
    created++;
  }

  if (created === 0) {
    alert("Pick at least one friend on an item with a price above â‚¹0.");
    return;
  }

  state.draftBill.items = [
    {
      id: "i_" + Date.now(),
      name: "",
      qty: 1,
      price: 0,
      participants: state.members.map((m) => m.id),
    },
  ];
  state.activeTab = "debts";
  saveState();
  render();
}

function compressImageToDataUrl(file, maxSize = 320) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(maxSize / img.width, maxSize / img.height, 1);
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.75));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function statusLabel(status) {
  if (status === "settled") return "Settled";
  if (status === "verification_requested") return "Pending Check";
  return "Unpaid";
}

function renderLogo() {
  return `
    <svg class="logo-mark" viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <rect x="2" y="2" width="36" height="36" rx="11" fill="#1C2541" stroke="#5BC0DE" stroke-width="1.5"/>
      <path d="M12 12v9a8 8 0 0 0 16 0v-9" stroke="#F4D6B0" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="20" cy="28" r="2.5" fill="#D97706"/>
    </svg>
  `;
}

function render() {
  const root = document.getElementById("app");
  const activeUser = state.members.find((m) => m.id === state.activeUserId) || state.members[0];
  const isAdmin = Boolean(activeUser?.isAdmin) && isAdminUnlocked();

  const openDebts = state.debts.filter((d) => d.status !== "settled");
  const myOwe = openDebts
    .filter((d) => d.debtorId === activeUser.id)
    .reduce((sum, d) => sum + d.amount, 0);
  const owedToMe = openDebts
    .filter((d) => d.payerId === activeUser.id)
    .reduce((sum, d) => sum + d.amount, 0);

  const { totals: previewTotals } = computeItemizedShares(state.draftBill.items);
  const syncLabel = syncMode === "cloud" ? `Live Â· ${state.groupCode}` : "Local Mode";

  root.innerHTML = `
    <div class="page">
      <header class="site-header">
        <div class="logo-lockup">
          ${renderLogo()}
          <div>
            <div class="logo-title">UDHAR</div>
            <div class="logo-sub">${isAdmin ? "Admin" : "Member"} Â· ${syncLabel}</div>
          </div>
        </div>
        <div class="who-box">
          <span>User:</span>
          <select id="userSelect" aria-label="Switch active user">
            ${state.members
              .map((m) => `<option value="${m.id}" ${m.id === activeUser.id ? "selected" : ""}>${m.name}</option>`)
              .join("")}
          </select>
        </div>
      </header>

      <div class="summary-strip">
        <div class="sum-col owe">
          <div class="label">You Owe</div>
          <div class="num">â‚¹${round2(myOwe)}</div>
        </div>
        <div class="sum-col get">
          <div class="label">Owed to You</div>
          <div class="num">â‚¹${round2(owedToMe)}</div>
        </div>
      </div>

      ${state.activeTab === "split" ? renderSplitView(previewTotals) : ""}
      ${state.activeTab === "debts" ? renderDebtsView(activeUser.id, isAdmin) : ""}
      ${state.activeTab === "admin" ? renderAdminView(isAdmin) : ""}
    </div>

    <nav class="bottom-bar">
      <button type="button" class="tab-btn ${state.activeTab === "split" ? "active" : ""}" data-tab="split">Split Bill</button>
      <button type="button" class="tab-btn ${state.activeTab === "debts" ? "active" : ""}" data-tab="debts">Dues (${openDebts.length})</button>
      <button type="button" class="tab-btn ${state.activeTab === "admin" ? "active" : ""}" data-tab="admin">People & Sync</button>
    </nav>
  `;

  bindEvents(isAdmin);
}

function renderSplitView(previewTotals) {
  if (state.members.length && !state.members.some((m) => m.id === state.draftBill.payerId)) {
    state.draftBill.payerId = state.members[0].id;
  }
  const b = state.draftBill;
  const grandTotal = b.items.reduce(
    (sum, it) => sum + round2((Number(it.qty) || 1) * (Number(it.price) || 0)),
    0
  );

  return `
    <div>
      <div class="section-head">
        <h2>New Bill Split</h2>
        <span>Total â‚¹${round2(grandTotal)}</span>
      </div>

      <div class="field-row">
        <label class="fld field-span-2">
          Bill note
          <input id="billTitle" type="text" placeholder="Breakfast, Chai, Canteen" value="${b.title}" />
        </label>
        <label class="fld">
          Paid by
          <select id="billPayer">
            ${state.members
              .map((m) => `<option value="${m.id}" ${m.id === b.payerId ? "selected" : ""}>${m.name}</option>`)
              .join("")}
          </select>
        </label>
        <label class="fld">
          Due date
          <input id="billDue" type="date" value="${b.dueDate}" />
        </label>
      </div>

      ${b.items
        .map((item, idx) => {
          const lineTotal = round2((Number(item.qty) || 1) * (Number(item.price) || 0));
          const perHead = item.participants.length ? round2(lineTotal / item.participants.length) : 0;
          const allSelected = item.participants.length === state.members.length;
          return `
            <div class="line-entry">
              <div class="line-top">
                <label class="fld">
                  Item name
                  <input type="text" data-item-name="${idx}" placeholder="Aloo Paratha, Chaas, Dosa" value="${item.name}" />
                </label>
                ${
                  b.items.length > 1
                    ? `<button type="button" class="act act-warn act-sm" data-remove-item="${idx}">Remove</button>`
                    : ""
                }
              </div>

              <div class="line-nums">
                <label class="fld">
                  Quantity
                  <input type="number" min="1" data-item-qty="${idx}" value="${item.qty}" />
                </label>
                <label class="fld">
                  Rate each (â‚¹)
                  <input type="number" min="0" step="1" data-item-price="${idx}" value="${item.price}" />
                </label>
              </div>

              <div class="pick-bar">
                <span>Who had this?</span>
                <button type="button" class="ghost-link" data-toggle-all="${idx}">
                  ${allSelected ? "Clear all" : "Select all"}
                </button>
              </div>

              <div class="chips">
                ${state.members
                  .map((m) => {
                    const active = item.participants.includes(m.id);
                    return `<span class="chip ${active ? "on" : ""}" data-toggle-p="${idx}:${m.id}">${m.name}</span>`;
                  })
                  .join("")}
              </div>

              <div class="line-meta">
                <span>Subtotal: <b>â‚¹${lineTotal}</b></span>
                <span>Share: <b>â‚¹${perHead}</b> each</span>
              </div>
            </div>
          `;
        })
        .join("")}

      <button type="button" class="act" id="addItemBtn" style="width:100%; margin-top:6px;">+ Add Item</button>

      <div class="split-total-line">
        <div class="bill-grand-total">
          <span>Bill Total</span>
          <span>â‚¹${round2(grandTotal)}</span>
        </div>
        ${state.members
          .map((m) => {
            const amt = previewTotals[m.id] || 0;
            const note = m.id === b.payerId ? "paid" : `owes ${getMemberName(b.payerId)}`;
            return `
              <div class="share-row">
                <span>${m.name} (${note})</span>
                <b>â‚¹${amt}</b>
              </div>
            `;
          })
          .join("")}
      </div>

      <button type="button" class="act act-primary" id="createDebtsBtn">Create Dues</button>
    </div>
  `;
}

function renderDebtsView(currentUserId, isAdmin) {
  if (!state.debts.length) {
    return `
      <div style="padding:24px 4px; color:var(--text-muted);">
        No dues right now. Split a bill to generate individual amounts.
      </div>
    `;
  }

  return `
    <div>
      <div class="section-head">
        <h2>Dues & Fixed QR</h2>
        <span>${state.debts.length} entries</span>
      </div>
      ${state.debts
        .map((d) => {
          const isReceiver = isAdmin || d.payerId === currentUserId;
          const isDebtor = d.debtorId === currentUserId;
          return `
            <div class="debt-row">
              <div class="debt-head">
                <div>
                  <div style="font-weight:700;">${getMemberName(d.debtorId)} â†’ ${getMemberName(d.payerId)}</div>
                  <div style="font-size:0.82rem; color:var(--text-muted);">
                    ${d.title}${d.dueDate ? ` Â· Due ${d.dueDate}` : ""}
                  </div>
                </div>
                <div>
                  <div class="debt-amt">â‚¹${d.amount}</div>
                  <span class="tag ${d.status}">${statusLabel(d.status)}</span>
                </div>
              </div>

              <div style="font-size:0.82rem; color:var(--text-soft); margin-top:6px;">
                ${(d.itemsBreakdown || []).join(" Â· ")}
              </div>

              ${
                d.fixedQrDataUrl
                  ? `
                    <div class="qr-strip">
                      <img src="${d.fixedQrDataUrl}" alt="Fixed â‚¹${d.amount} QR" />
                      <div style="font-size:0.82rem; color:var(--text-soft);">
                        Fixed QR for <b>â‚¹${d.amount}</b> to <b>${getMemberName(d.payerId)}</b>.
                      </div>
                    </div>
                  `
                  : ""
              }

              <div class="btn-group">
                ${
                  isReceiver && d.status !== "settled"
                    ? `
                      <label class="act act-sky act-sm" style="cursor:pointer;">
                        ${d.fixedQrDataUrl ? "Replace QR" : `Upload â‚¹${d.amount} QR`}
                        <input type="file" accept="image/*" data-qr-upload="${d.id}" hidden />
                      </label>
                    `
                    : ""
                }
                ${
                  (isDebtor || isReceiver) && d.status === "pending"
                    ? `
                      <button type="button" class="act act-warn act-sm" data-mark-paid="${d.id}:qr">Paid via QR</button>
                      <button type="button" class="act act-warn act-sm" data-mark-paid="${d.id}:cash">Paid Cash</button>
                    `
                    : ""
                }
                ${
                  isReceiver && d.status !== "settled"
                    ? `<button type="button" class="act act-ok act-sm" data-settle="${d.id}">Mark Settled</button>`
                    : ""
                }
                ${
                  isAdmin
                    ? `<button type="button" class="act act-sm" data-delete-debt="${d.id}">Remove</button>`
                    : ""
                }
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderAdminView(isAdmin) {
  const savedCfg = getSavedFirebaseConfig();
  return `
    <div>
      <div class="section-head">
        <h2>Circle Members</h2>
        <span>${isAdmin ? "Admin control" : "View only"}</span>
      </div>

      ${
        isAdmin
          ? `
            <div style="display:flex; gap:8px; margin-bottom:12px;">
              <input id="newMemberName" type="text" placeholder="Add friend name" />
              <button type="button" class="act act-primary" id="addMemberBtn" style="width:auto; white-space:nowrap;">Add</button>
            </div>
          `
          : `<p style="font-size:0.84rem; color:var(--text-muted); margin-bottom:10px;">Switch to an admin account to add or remove people.</p>`
      }

      <div class="chips">
        ${state.members
          .map(
            (m) => `
            <span class="chip ${m.isAdmin ? "on" : ""}">
              ${m.name}${m.isAdmin ? " Â· Admin" : ""}
              ${
                isAdmin && !m.isAdmin
                  ? `<button type="button" class="ghost-link" style="color:inherit; padding:0 2px;" data-remove-member="${m.id}">\u2715</button>`
                  : ""
              }
            </span>
          `
          )
          .join("")}
      </div>

      <div class="block-gap">
        <div class="section-head">
          <h2>Multi-Device Sync</h2>
          <span>${syncMode === "cloud" ? "Connected" : "Local only"}</span>
        </div>
        <div class="field-row">
          <label class="fld field-span-2">
            Group room code (same code on friends' phones)
            <input id="groupCodeInput" type="text" value="${state.groupCode || "hostel-circle"}" />
          </label>
          <label class="fld">
            Firebase API Key
            <input id="fbApiKey" type="text" placeholder="AIza..." value="${savedCfg?.apiKey || ""}" />
          </label>
          <label class="fld">
            Firebase Project ID
            <input id="fbProjectId" type="text" placeholder="udhar-app" value="${savedCfg?.projectId || ""}" />
          </label>
          <label class="fld">
            Auth Domain
            <input id="fbAuthDomain" type="text" placeholder="udhar-app.firebaseapp.com" value="${savedCfg?.authDomain || ""}" />
          </label>
          <label class="fld">
            App ID
            <input id="fbAppId" type="text" placeholder="1:123:web:abc" value="${savedCfg?.appId || ""}" />
          </label>
        </div>
        <div class="btn-group">
          <button type="button" class="act act-sky act-sm" id="saveCloudBtn">Save & Connect Sync</button>
          <button type="button" class="act act-sm" id="clearCloudBtn">Use Local Only</button>
        </div>
      </div>

      <div class="block-gap">
        <div class="section-head">
          <h2>Admin PIN Lock</h2>
          <span>${isAdminUnlocked() ? "Unlocked" : "Locked (Default 1234)"}</span>
        </div>
        <div class="btn-group">
          ${
            !isAdminUnlocked()
              ? `<button type="button" class="act act-sky act-sm" id="unlockPinBtn">Unlock Admin</button>`
              : `
                <button type="button" class="act act-sm" id="changePinBtn">Change PIN</button>
                <button type="button" class="act act-warn act-sm" id="lockPinBtn">Lock Admin</button>
              `
          }
        </div>
      </div>

      <div class="block-gap">
        <div class="section-head">
          <h2>JSON Backup</h2>
          <span>Local file</span>
        </div>
        <div class="btn-group">
          <button type="button" class="act act-sm" id="exportJsonBtn">Export JSON</button>
          <label class="act act-sm" style="cursor:pointer;">
            Import JSON
            <input type="file" accept="application/json" id="importJsonInput" hidden />
          </label>
          <button type="button" class="act act-warn act-sm" id="resetDemoBtn">Reset Demo</button>
        </div>
      </div>
    </div>
  `;
}

function bindEvents(isAdmin) {
  document.getElementById("userSelect")?.addEventListener("change", (e) => {
    const nextId = e.target.value;
    const targetMember = state.members.find((m) => m.id === nextId);
    if (targetMember?.isAdmin && !isAdminUnlocked()) {
      const ok = verifyAdminPin(`Enter 4-digit PIN to switch to ${targetMember.name} (Admin):`);
      if (!ok) {
        e.target.value = state.activeUserId;
        return;
      }
    }
    state.activeUserId = nextId;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    render();
  });

  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      render();
    });
  });

  document.getElementById("billTitle")?.addEventListener("input", (e) => {
    state.draftBill.title = e.target.value;
    saveState();
  });

  document.getElementById("billPayer")?.addEventListener("change", (e) => {
    state.draftBill.payerId = e.target.value;
    saveState();
    render();
  });

  document.getElementById("billDue")?.addEventListener("change", (e) => {
    state.draftBill.dueDate = e.target.value;
    saveState();
  });

  document.querySelectorAll("[data-item-name]").forEach((inp) => {
    inp.addEventListener("input", (e) => {
      state.draftBill.items[Number(e.target.dataset.itemName)].name = e.target.value;
      saveState();
    });
  });

  document.querySelectorAll("[data-item-qty]").forEach((inp) => {
    inp.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.itemQty);
      state.draftBill.items[idx].qty = Math.max(1, Number(e.target.value) || 1);
      saveState();
      render();
    });
  });

  document.querySelectorAll("[data-item-price]").forEach((inp) => {
    inp.addEventListener("change", (e) => {
      const idx = Number(e.target.dataset.itemPrice);
      state.draftBill.items[idx].price = Math.max(0, Number(e.target.value) || 0);
      saveState();
      render();
    });
  });

  document.querySelectorAll("[data-toggle-p]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const [idxStr, uid] = chip.dataset.toggleP.split(":");
      const idx = Number(idxStr);
      const list = state.draftBill.items[idx].participants;
      state.draftBill.items[idx].participants = list.includes(uid)
        ? list.filter((id) => id !== uid)
        : [...list, uid];
      saveState();
      render();
    });
  });

  document.querySelectorAll("[data-toggle-all]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.toggleAll);
      const all = state.members.map((m) => m.id);
      const current = state.draftBill.items[idx].participants;
      state.draftBill.items[idx].participants = current.length === all.length ? [] : all;
      saveState();
      render();
    });
  });

  document.querySelectorAll("[data-remove-item]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.draftBill.items.splice(Number(btn.dataset.removeItem), 1);
      saveState();
      render();
    });
  });

  document.getElementById("addItemBtn")?.addEventListener("click", () => {
    state.draftBill.items.push({
      id: "i_" + Date.now(),
      name: "",
      qty: 1,
      price: 0,
      participants: state.members.map((m) => m.id),
    });
    saveState();
    render();
  });

  document.getElementById("createDebtsBtn")?.addEventListener("click", createDebtsFromDraft);

  document.querySelectorAll("[data-qr-upload]").forEach((input) => {
    input.addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const debt = state.debts.find((d) => d.id === input.dataset.qrUpload);
      if (!debt) return;
      debt.fixedQrDataUrl = await compressImageToDataUrl(file);
      saveState();
      render();
    });
  });

  document.querySelectorAll("[data-mark-paid]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const [id, method] = btn.dataset.markPaid.split(":");
      const debt = state.debts.find((d) => d.id === id);
      if (!debt) return;
      debt.method = method;
      debt.status = "verification_requested";
      saveState();
      render();
    });
  });

  document.querySelectorAll("[data-settle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const debt = state.debts.find((d) => d.id === btn.dataset.settle);
      if (!debt) return;
      debt.status = "settled";
      saveState();
      render();
    });
  });

  document.querySelectorAll("[data-delete-debt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.debts = state.debts.filter((d) => d.id !== btn.dataset.deleteDebt);
      saveState();
      render();
    });
  });

  document.getElementById("addMemberBtn")?.addEventListener("click", () => {
    if (!isAdmin) return;
    const inp = document.getElementById("newMemberName");
    const name = inp?.value.trim();
    if (!name) return;
    state.members.push({
      id: "u_" + Date.now().toString(36),
      name,
      isAdmin: false,
    });
    saveState();
    render();
  });

  document.querySelectorAll("[data-remove-member]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!isAdmin) return;
      const mid = btn.dataset.removeMember;
      state.members = state.members.filter((m) => m.id !== mid);
      state.draftBill.items.forEach((it) => {
        it.participants = it.participants.filter((id) => id !== mid);
      });
      if (state.activeUserId === mid) state.activeUserId = "u_vatsal";
      saveState();
      render();
    });
  });

  document.getElementById("saveCloudBtn")?.addEventListener("click", () => {
    const code = document.getElementById("groupCodeInput")?.value.trim() || "hostel-circle";
    const apiKey = document.getElementById("fbApiKey")?.value.trim();
    const projectId = document.getElementById("fbProjectId")?.value.trim();
    const authDomain = document.getElementById("fbAuthDomain")?.value.trim() || (projectId ? `${projectId}.firebaseapp.com` : "");
    const appId = document.getElementById("fbAppId")?.value.trim();

    state.groupCode = code;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));

    if (apiKey && projectId) {
      localStorage.setItem(SYNC_CFG_KEY, JSON.stringify({ apiKey, projectId, authDomain, appId }));
    }
    connectCloudIfConfigured();
    render();
  });

  document.getElementById("clearCloudBtn")?.addEventListener("click", () => {
    localStorage.removeItem(SYNC_CFG_KEY);
    connectCloudIfConfigured();
    render();
  });

    document.getElementById("unlockPinBtn")?.addEventListener("click", () => {
    if (verifyAdminPin()) render();
  });

  document.getElementById("changePinBtn")?.addEventListener("click", () => {
    if (!isAdminUnlocked()) return;
    const nextPin = window.prompt("Set new 4-digit Admin PIN:", getAdminPin());
    if (!nextPin) return;
    const clean = nextPin.trim();
    if (!/^\d{4}$/.test(clean)) {
      window.alert("Please enter exactly 4 digits (e.g. 2580).");
      return;
    }
    localStorage.setItem(ADMIN_PIN_KEY, clean);
    window.alert("Admin PIN updated.");
    render();
  });

  document.getElementById("lockPinBtn")?.addEventListener("click", () => {
    sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
    render();
  });

  document.getElementById("exportJsonBtn")?.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `udhar-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  document.getElementById("importJsonInput")?.addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        state = { ...structuredClone(defaultState), ...JSON.parse(reader.result) };
        saveState();
        render();
      } catch {
        alert("Invalid backup file.");
      }
    };
    reader.readAsText(file);
  });

  document.getElementById("resetDemoBtn")?.addEventListener("click", () => {
    state = structuredClone(defaultState);
    saveState();
    render();
  });
}

connectCloudIfConfigured();
render();