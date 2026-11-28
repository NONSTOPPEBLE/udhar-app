import QRCode from "qrcode";
import "./style.css";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, onSnapshot, setDoc } from "firebase/firestore";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "firebase/auth";

const STORAGE_KEY = "udhar_ledger_v6";
const SYNC_CFG_KEY = "udhar_firebase_cfg_v1";
const ADMIN_PIN_KEY = "udhar_admin_pin_v1";
const ADMIN_UNLOCK_KEY = "udhar_admin_unlocked_v1";

const EMBEDDED_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDg9yDla0yrbyjGlmH4FqXR1IvTwcOF_ps",
  authDomain: "udhar-app-9c23e.firebaseapp.com",
  projectId: "udhar-app-9c23e",
  appId: "1:750033284553:web:27634be5d0452cb7dccc18"
};

const defaultState = {
  isLoggedIn: false,
  needsInviteCode: false,
  activeTab: "split",
  activeUserId: "u_vatsal",
  groupCode: "hostel-circle",
  inviteCodes: [],
  members: [
    { id: "u_vatsal", name: "Vatsal", isAdmin: true, approved: true },
    { id: "u_manav", name: "Manav", isAdmin: false, approved: false },
    { id: "u_darshan", name: "Darshan", isAdmin: false, approved: false },
    { id: "u_henil", name: "Henil", isAdmin: false, approved: false },
    { id: "u_chintan", name: "Chintan", isAdmin: false, approved: false },
    { id: "u_hem", name: "Hem", isAdmin: false, approved: false },
    { id: "u_yash", name: "Yash", isAdmin: false, approved: false },
    { id: "u_ansh", name: "Ansh", isAdmin: false, approved: false },
  ],
  draftBill: {
    title: "Evening Snacks",
    payerId: "u_vatsal",
    dueDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    items: [
      { id: "i_1", name: "Samosa", qty: 4, price: 20, participants: ["u_vatsal", "u_manav", "u_darshan", "u_henil"] },
      { id: "i_2", name: "Chai", qty: 4, price: 15, participants: ["u_vatsal", "u_chintan", "u_hem", "u_yash", "u_ansh"] },
    ],
  },
  debts: [],
};

let state = loadState();
let cloudDocRef = null;
let syncMode = "local";
let unsubscribeCloud = null;
let firebaseAuth = null;
let googleUser = null;
let authMode = "signin"; // "signin" | "signup"

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(defaultState),
      ...parsed,
      inviteCodes: Array.isArray(parsed.inviteCodes) ? parsed.inviteCodes : [],
      members: Array.isArray(parsed.members) && parsed.members.length ? parsed.members : structuredClone(defaultState.members),
      draftBill: parsed.draftBill ? { ...structuredClone(defaultState.draftBill), ...parsed.draftBill } : structuredClone(defaultState.draftBill),
      debts: Array.isArray(parsed.debts) ? parsed.debts : [],
    };
  } catch {
    return structuredClone(defaultState);
  }
}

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
  window.alert("Wrong PIN. Try again.");
  return false;
}

function generateRandomInviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let part = "";
  for (let i = 0; i < 6; i++) {
    part += chars[Math.floor(Math.random() * chars.length)];
  }
  return part;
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

function saveLocalOnly() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function saveState() {
  saveLocalOnly();
  if (cloudDocRef && syncMode === "cloud") {
    const { isLoggedIn, needsInviteCode, activeTab, activeUserId, ...sharedData } = state;
    setDoc(cloudDocRef, { ...sharedData, updatedAt: Date.now() }, { merge: true }).catch(() => {});
  }
}

function findApprovedMemberByGoogle(user) {
  if (!user || !user.email) return null;
  const email = user.email.toLowerCase().trim();
  return state.members.find(
    (m) => m.approved && (m.googleEmail || "").toLowerCase().trim() === email
  ) || null;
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
    firebaseAuth = getAuth(app);
    const db = getFirestore(app);
    const code = (state.groupCode || "hostel-circle").trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-") || "hostel-circle";
    cloudDocRef = doc(db, "udhar_groups", code);
    syncMode = "cloud";

    onAuthStateChanged(firebaseAuth, (u) => {
      googleUser = u || null;
      if (googleUser && !state.isLoggedIn && !state.needsInviteCode) {
        const approved = findApprovedMemberByGoogle(googleUser);
        if (approved && !approved.isAdmin) {
          state.activeUserId = approved.id;
          state.isLoggedIn = true;
    touchMemberPresence();
          saveLocalOnly();
        }
      }
      render();
    });

    unsubscribeCloud = onSnapshot(cloudDocRef, (snap) => {
      if (snap.exists()) {
        const remote = snap.data();
        const nextMembers = Array.isArray(remote.members) && remote.members.length ? remote.members : state.members;
        const validUser = nextMembers.some((m) => m.id === state.activeUserId)
          ? state.activeUserId
          : nextMembers[0].id;

        state = {
          ...state,
          activeUserId: validUser,
          inviteCodes: Array.isArray(remote.inviteCodes) ? remote.inviteCodes : state.inviteCodes,
          members: nextMembers,
          debts: Array.isArray(remote.debts) ? remote.debts : state.debts,
          draftBill: remote.draftBill ? { ...state.draftBill, ...remote.draftBill } : state.draftBill,
        };
        saveLocalOnly();
        render();
      } else {
        const { isLoggedIn, needsInviteCode, activeTab, activeUserId, ...sharedData } = state;
        setDoc(cloudDocRef, { ...sharedData, updatedAt: Date.now() }).catch(() => {});
      }
    });
  } catch {
    cloudDocRef = null;
    syncMode = "local";
  }
}

let presenceTimer = null;

function touchMemberPresence() {
  if (!state.isLoggedIn || !state.activeUserId) return;
  const now = Date.now();
  state.members = state.members.map((m) =>
    m.id === state.activeUserId ? { ...m, lastSeen: now } : m
  );
  saveState();
}

function getPresenceLabel(member) {
  if (!member?.lastSeen) return "Offline";
  const diffSec = Math.floor((Date.now() - Number(member.lastSeen)) / 1000);
  if (diffSec < 45) return "Online";
  if (diffSec < 3600) return `${Math.max(1, Math.floor(diffSec / 60))}m ago`;
  const hrs = Math.floor(diffSec / 3600);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function startPresenceHeartbeat() {
  if (presenceTimer) clearInterval(presenceTimer);
  touchMemberPresence();
  presenceTimer = setInterval(() => {
    if (document.visibilityState === "visible" && state.isLoggedIn) {
      touchMemberPresence();
    }
  }, 20000);
}

function getMemberName(id) {
  return state.members.find((m) => m.id === id)?.name || state.members[0]?.name || "Member";
}

function getMemberUpi(id) {
  return (state.members.find((m) => m.id === id)?.upiId || "").trim();
}

function buildUpiUri(debt) {
  const pa = getMemberUpi(debt.payerId);
  if (!pa) return "";
  const pn = encodeURIComponent(getMemberName(debt.payerId));
  const tn = encodeURIComponent(`Udhar: ${debt.title || "Bill"}`);
  const am = Number(debt.amount || 0).toFixed(2);
  return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${pn}&am=${am}&cu=INR&tn=${tn}`;
}

const qrCache = new Map();
async function hydrateAutoQrs() {
  for (const d of state.debts) {
    if (d.status === "settled" || d.fixedQrDataUrl) continue;
    const uri = buildUpiUri(d);
    if (!uri) continue;
    const imgEl = document.querySelector(`[data-auto-qr="${d.id}"]`);
    if (!imgEl) continue;
    if (qrCache.has(uri)) {
      imgEl.src = qrCache.get(uri);
      continue;
    }
    try {
      const dataUrl = await QRCode.toDataURL(uri, { width: 220, margin: 1 });
      qrCache.set(uri, dataUrl);
      imgEl.src = dataUrl;
    } catch {}
  }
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
      breakdowns[uid].push(`${label} (\u20B9${share})`);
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
      title: title.trim() || "Group Bill",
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
    window.alert("Tap at least one person on an item with a price above \u20B90.");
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
  if (status === "settled") return "Paid";
  if (status === "verification_requested") return "Waiting Check";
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

function renderInviteGateScreen() {
  const defaultName = googleUser?.displayName
    ? googleUser.displayName.trim().split(/\s+/)[0]
    : "";

  return `
    <div class="login-wrap">
      <div class="login-hero">
        ${renderLogo()}
        <div>
          <div class="login-title">Enter Group Code</div>
          <div class="login-sub">
            ${googleUser ? `Signed in as ${googleUser.email}` : "Ask Admin for your 6-letter invite code"}
          </div>
        </div>
      </div>

      <div class="field-row">
        <label class="fld field-span-2">
          Your Name (shown on bills)
          <input id="gateNameInput" type="text" placeholder="Enter your name" value="${defaultName}" />
        </label>
        <label class="fld field-span-2">
          Admin Invite Code
          <input id="gateCodeInput" type="text" maxlength="10" placeholder="e.g. A7K9P2" style="text-transform:uppercase; letter-spacing:0.14em; font-weight:700;" />
        </label>
      </div>

      <button type="button" class="act act-primary" id="verifyInviteBtn">
        Verify Code & Enter
      </button>

      <div style="margin-top:14px;">
        <button type="button" class="ghost-link" id="backToAuthBtn">\u2190 Back to Sign In / Sign Up</button>
      </div>
    </div>
  `;
}

function renderLoginScreen() {
  if (state.needsInviteCode) {
    return renderInviteGateScreen();
  }

  return `
    <div class="login-wrap">
      <div class="login-hero">
        ${renderLogo()}
        <div>
          <div class="login-title">UDHAR</div>
          <div class="login-sub">Private hostel group expense ledger</div>
        </div>
      </div>

      <div class="auth-switch">
        <button type="button" class="auth-tab ${authMode === "signin" ? "active" : ""}" data-auth-mode="signin">
          Sign In
        </button>
        <button type="button" class="auth-tab ${authMode === "signup" ? "active" : ""}" data-auth-mode="signup">
          Sign Up
        </button>
      </div>

      ${
        authMode === "signin"
          ? `
            <button type="button" class="act act-primary" id="googleAuthBtn">
              Sign In with Google
            </button>
            <p style="font-size:0.84rem; color:var(--text-muted); margin-top:12px;">
              Sign in with your Google account. First-time members will enter an invite code from the Admin.
            </p>
          `
          : `
            <button type="button" class="act act-primary" id="googleAuthBtn">
              Sign Up with Google
            </button>
            <p style="font-size:0.84rem; color:var(--text-muted); margin-top:12px;">
              Create your account with Google, then enter the invite code provided by your Admin to join the group.
            </p>
          `
      }

      <div class="block-gap" style="display:flex; justify-content:space-between; align-items:center;">
        <span style="font-size:0.82rem; color:var(--text-muted);">Group Admin?</span>
        <button type="button" class="act act-sky act-sm" id="adminDirectLoginBtn">Admin PIN Login</button>
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById("app");
  if (!state.isLoggedIn) {
    root.innerHTML = renderLoginScreen();
    bindLoginEvents();
    return;
  }

  if (state.members.length && !state.members.some((m) => m.id === state.activeUserId)) {
    state.activeUserId = state.members[0].id;
  }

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
  const syncLabel = syncMode === "cloud" ? `Live \u00B7 ${state.groupCode}` : "Offline";

  root.innerHTML = `
    <div class="page">
      <header class="site-header">
        <div class="logo-lockup">
          ${renderLogo()}
          <div>
            <div class="logo-title">UDHAR</div>
            <div class="logo-sub">${isAdmin ? "Admin" : "Member"} \u00B7 ${syncLabel}</div>
          </div>
        </div>
        <div class="header-right">
          <span class="who-pill">${activeUser.name}</span>
          <button type="button" class="act act-sm" id="logoutBtn">Log Out</button>
        </div>
      </header>

      <div class="summary-strip">
        <div class="sum-col owe">
          <div class="label">You Need to Pay</div>
          <div class="num">\u20B9${round2(myOwe)}</div>
        </div>
        <div class="sum-col get">
          <div class="label">Friends Owe You</div>
          <div class="num">\u20B9${round2(owedToMe)}</div>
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

  bindAppEvents(isAdmin);
  if (state.isLoggedIn && !presenceTimer) startPresenceHeartbeat();
  hydrateAutoQrs();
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
        <h2>Split a Bill</h2>
        <span>Total \u20B9${round2(grandTotal)}</span>
      </div>

      <div class="field-row">
        <label class="fld field-span-2">
          What was this bill for?
          <input id="billTitle" type="text" placeholder="Snacks, Chai, Dinner" value="${b.title}" />
        </label>
        <label class="fld">
          Who paid?
          <select id="billPayer">
            ${state.members
              .map((m) => `<option value="${m.id}" ${m.id === b.payerId ? "selected" : ""}>${m.name}</option>`)
              .join("")}
          </select>
        </label>
        <label class="fld">
          Pay back by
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
                  <input type="text" data-item-name="${idx}" placeholder="Samosa, Chai, Paratha" value="${item.name}" />
                </label>
                ${
                  b.items.length > 1
                    ? `<button type="button" class="act act-warn act-sm" data-remove-item="${idx}">Remove</button>`
                    : ""
                }
              </div>

              <div class="line-nums">
                <label class="fld">
                  How many
                  <input type="number" min="1" data-item-qty="${idx}" value="${item.qty}" />
                </label>
                <label class="fld">
                  Price for 1 (\u20B9)
                  <input type="number" min="0" step="1" data-item-price="${idx}" value="${item.price}" />
                </label>
              </div>

              <div class="pick-bar">
                <span>Who had this?</span>
                <button type="button" class="ghost-link" data-toggle-all="${idx}">
                  ${allSelected ? "Uncheck all" : "Check everyone"}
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
                <span>Item total: <b>\u20B9${lineTotal}</b></span>
                <span>Each share: <b>\u20B9${perHead}</b></span>
              </div>
            </div>
          `;
        })
        .join("")}

      <button type="button" class="act" id="addItemBtn" style="width:100%; margin-top:6px;">+ Add Another Item</button>

      <div class="split-total-line">
        <div class="bill-grand-total">
          <span>Bill Total</span>
          <span>\u20B9${round2(grandTotal)}</span>
        </div>
        ${state.members
          .map((m) => {
            const amt = previewTotals[m.id] || 0;
            const note = m.id === b.payerId ? "paid bill" : `to ${getMemberName(b.payerId)}`;
            return `
              <div class="share-row">
                <span>${m.name} (${note})</span>
                <b>\u20B9${amt}</b>
              </div>
            `;
          })
          .join("")}
      </div>

      <button type="button" class="act act-primary" id="createDebtsBtn">Save & Split Bill</button>
    </div>
  `;
}

function renderDebtsView(currentUserId, isAdmin) {
  if (!state.debts.length) {
    return `
      <div style="padding:24px 4px; color:var(--text-muted);">
        No dues right now. Split a bill to see who owes what.
      </div>
    `;
  }

  return `
    <div>
      <div class="section-head">
        <h2>Dues & QR</h2>
        <span>${state.debts.length} bills</span>
      </div>
      ${state.debts
        .map((d) => {
          const isReceiver = isAdmin || d.payerId === currentUserId;
          const isDebtor = d.debtorId === currentUserId;
          return `
            <div class="debt-row">
              <div class="debt-head">
                <div>
                  <div style="font-weight:700;">${getMemberName(d.debtorId)} \u2192 ${getMemberName(d.payerId)}</div>
                  <div style="font-size:0.82rem; color:var(--text-muted);">
                    ${d.title}${d.dueDate ? ` \u00B7 By ${d.dueDate}` : ""}
                  </div>
                </div>
                <div>
                  <div class="debt-amt">\u20B9${d.amount}</div>
                  <span class="tag ${d.status}">${statusLabel(d.status)}</span>
                </div>
              </div>

              <div style="font-size:0.82rem; color:var(--text-soft); margin-top:6px;">
                ${(d.itemsBreakdown || []).join(" \u00B7 ")}
              </div>

              ${(() => {
                const upiUri = buildUpiUri(d);
                if (d.fixedQrDataUrl) {
                  return `
                    <div class="qr-strip">
                      <img src="${d.fixedQrDataUrl}" alt="Fixed \u20B9${d.amount} QR" />
                      <div style="font-size:0.82rem; color:var(--text-soft);">
                        Pay exact <b>\u20B9${d.amount}</b> to <b>${getMemberName(d.payerId)}</b>.
                      </div>
                    </div>
                  `;
                }
                if (upiUri && d.status !== "settled") {
                  return `
                    <div class="qr-strip">
                      <img data-auto-qr="${d.id}" alt="UPI QR \u20B9${d.amount}" />
                      <div style="font-size:0.82rem; color:var(--text-soft);">
                        <div>Scan or tap below to pay exact <b>\u20B9${d.amount}</b> to <b>${getMemberName(d.payerId)}</b> (${getMemberUpi(d.payerId)}).</div>
                        <a href="${upiUri}" class="act act-primary act-sm" style="margin-top:8px; text-decoration:none; display:inline-flex;">
                          Pay \u20B9${d.amount} in UPI App
                        </a>
                      </div>
                    </div>
                  `;
                }
                return "";
              })()}

              <div class="btn-group">
                ${
                  isReceiver && d.status !== "settled"
                    ? `
                      <label class="act act-sky act-sm" style="cursor:pointer;">
                        ${d.fixedQrDataUrl ? "Change QR" : `Add \u20B9${d.amount} QR`}
                        <input type="file" accept="image/*" data-qr-upload="${d.id}" hidden />
                      </label>
                    `
                    : ""
                }
                ${
                  (isDebtor || isReceiver) && d.status === "pending"
                    ? `
                      <button type="button" class="act act-warn act-sm" data-mark-paid="${d.id}:qr">Paid by QR</button>
                      <button type="button" class="act act-warn act-sm" data-mark-paid="${d.id}:cash">Paid Cash</button>
                    `
                    : ""
                }
                ${
                  isReceiver && d.status !== "settled"
                    ? `<button type="button" class="act act-ok act-sm" data-settle="${d.id}">Confirm Money Got</button>`
                    : ""
                }
                ${
                  isAdmin
                    ? `<button type="button" class="act act-sm" data-delete-debt="${d.id}">Delete</button>`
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
  const activeUser = state.members.find((m) => m.id === state.activeUserId);
  const canUnlockAdmin = Boolean(activeUser?.isAdmin) && !isAdmin;

  return `
    <div>
      <div class="section-head">
        <h2>My UPI ID (Receive Payments)</h2>
        <span>${getMemberUpi(state.activeUserId) ? "Saved" : "Not set"}</span>
      </div>
      <div style="display:flex; gap:8px; margin-bottom:18px;">
        <input id="myUpiInput" type="text" placeholder="e.g. yourname@okicici or 9876543210@ybl" value="${getMemberUpi(state.activeUserId)}" />
        <button type="button" class="act act-sky" id="saveMyUpiBtn" style="width:auto; white-space:nowrap;">Save UPI</button>
      </div>

      <div class="section-head">
        <h2>Group People</h2>
        <span>${state.members.length} members</span>
      </div>

      ${
        isAdmin
          ? `
            <div style="display:flex; gap:8px; margin-bottom:12px;">
              <input id="newMemberName" type="text" placeholder="Type a friend's name" />
              <button type="button" class="act act-primary" id="addMemberBtn" style="width:auto; white-space:nowrap;">Add</button>
            </div>
          `
          : ""
      }

      <div class="chips">
        ${state.members
          .map(
            (m) => `
            <span class="chip ${m.isAdmin ? "on" : ""}">
              ${m.name} \u00B7 ${getPresenceLabel(m)}${m.isAdmin ? " \u00B7 Admin" : ""}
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

      ${
        canUnlockAdmin
          ? `
            <div class="block-gap">
              <button type="button" class="act act-sky act-sm" id="unlockPinBtn">Unlock Admin Controls</button>
            </div>
          `
          : ""
      }

      ${
        isAdmin
          ? `
            <div class="block-gap">
              <div class="section-head">
                <h2>Invite Codes for Friends</h2>
                <span>${state.inviteCodes.length} active</span>
              </div>
              <p style="font-size:0.82rem; color:var(--text-muted); margin-bottom:10px;">
                Generate a random code and send it to a friend so they can enter after Google Sign-In.
              </p>
              <div class="btn-group" style="margin-bottom:12px;">
                <button type="button" class="act act-primary" id="generateInviteBtn" style="width:auto;">
                  + Generate Random Code
                </button>
              </div>
              ${
                state.inviteCodes.length
                  ? `
                    <div class="chips">
                      ${state.inviteCodes
                        .map(
                          (item) => `
                          <span class="chip on" style="font-family:monospace; letter-spacing:0.08em;">
                            ${item.code}
                            <button type="button" class="ghost-link" style="color:inherit; padding:0 4px;" data-copy-code="${item.code}">Copy</button>
                            <button type="button" class="ghost-link" style="color:inherit; padding:0 2px;" data-revoke-code="${item.code}">\u2715</button>
                          </span>
                        `
                        )
                        .join("")}
                    </div>
                  `
                  : `<div style="font-size:0.82rem; color:var(--text-muted);">No active codes yet. Tap Generate Random Code.</div>`
              }
            </div>

            <div class="block-gap">
              <div class="section-head">
                <h2>Admin PIN</h2>
                <span>Unlocked</span>
              </div>
              <div class="btn-group">
                <button type="button" class="act act-sm" id="changePinBtn">Change PIN</button>
                <button type="button" class="act act-warn act-sm" id="lockPinBtn">Lock Admin</button>
              </div>
            </div>

            <div class="block-gap">
              <div class="section-head">
                <h2>Live Room Sync</h2>
                <span>${syncMode === "cloud" ? "Connected" : "Offline"}</span>
              </div>
              <div class="field-row">
                <label class="fld field-span-2">
                  Room code
                  <input id="groupCodeInput" type="text" value="${state.groupCode || "hostel-circle"}" />
                </label>
                <label class="fld">
                  Firebase API Key
                  <input id="fbApiKey" type="text" placeholder="AIza..." value="${savedCfg?.apiKey || ""}" />
                </label>
                <label class="fld">
                  Project ID
                  <input id="fbProjectId" type="text" placeholder="udhar-app-9c23e" value="${savedCfg?.projectId || ""}" />
                </label>
                <label class="fld">
                  Auth Domain
                  <input id="fbAuthDomain" type="text" placeholder="udhar-app-9c23e.firebaseapp.com" value="${savedCfg?.authDomain || ""}" />
                </label>
                <label class="fld">
                  App ID
                  <input id="fbAppId" type="text" placeholder="1:...:web:..." value="${savedCfg?.appId || ""}" />
                </label>
              </div>
              <div class="btn-group">
                <button type="button" class="act act-sky act-sm" id="saveCloudBtn">Save & Connect</button>
                <button type="button" class="act act-sm" id="clearCloudBtn">Use Offline Only</button>
              </div>
            </div>

            <div class="block-gap">
              <div class="section-head">
                <h2>Backup & Reset</h2>
                <span>Admin only</span>
              </div>
              <div class="btn-group">
                <button type="button" class="act act-sm" id="exportJsonBtn">Download Backup</button>
                <label class="act act-sm" style="cursor:pointer;">
                  Restore Backup
                  <input type="file" accept="application/json" id="importJsonInput" hidden />
                </label>
                <button type="button" class="act act-warn act-sm" id="resetDemoBtn">Reset Demo</button>
              </div>
            </div>
          `
          : ""
      }
    </div>
  `;
}

function bindLoginEvents() {
  document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      authMode = btn.dataset.authMode;
      render();
    });
  });

  document.getElementById("googleAuthBtn")?.addEventListener("click", async () => {
    if (!firebaseAuth) {
      window.alert("Google authentication is starting up. Please try again in a second.");
      return;
    }
    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(firebaseAuth, provider);
      googleUser = result.user;

      const approved = findApprovedMemberByGoogle(googleUser);
      if (approved) {
        if (approved.isAdmin && !isAdminUnlocked()) {
          const ok = verifyAdminPin(`Enter 4-digit PIN for ${approved.name} (Admin):`);
          if (!ok) return;
        }
        state.activeUserId = approved.id;
        state.isLoggedIn = true;
    touchMemberPresence();
        state.needsInviteCode = false;
        saveLocalOnly();
        render();
      } else {
        state.needsInviteCode = true;
        saveLocalOnly();
        render();
      }
    } catch (err) {
      if (err?.code !== "auth/popup-closed-by-user") {
        window.alert(err?.message || "Google sign-in failed.");
      }
    }
  });

  document.getElementById("adminDirectLoginBtn")?.addEventListener("click", () => {
    const adminMember = state.members.find((m) => m.isAdmin) || state.members[0];
    if (!adminMember) return;
    if (!verifyAdminPin(`Enter 4-digit Admin PIN for ${adminMember.name}:`)) return;
    state.activeUserId = adminMember.id;
    state.isLoggedIn = true;
    touchMemberPresence();
    state.needsInviteCode = false;
    saveLocalOnly();
    render();
  });

  document.getElementById("verifyInviteBtn")?.addEventListener("click", () => {
    const rawCode = (document.getElementById("gateCodeInput")?.value || "").trim().toUpperCase();
    const typedName = (document.getElementById("gateNameInput")?.value || "").trim();

    if (!rawCode) {
      window.alert("Please enter the invite code from your Admin.");
      return;
    }

    const matchIndex = state.inviteCodes.findIndex((c) => c.code === rawCode);
    if (matchIndex === -1) {
      window.alert("Invalid or expired invite code. Ask your Admin for a new code.");
      return;
    }

    const fallbackName = googleUser?.displayName
      ? googleUser.displayName.trim().split(/\s+/)[0]
      : "Friend";
    const finalName = typedName || fallbackName;
    const email = (googleUser?.email || "").toLowerCase().trim();

    // Consume the one-time invite code
    state.inviteCodes.splice(matchIndex, 1);

    // Match an existing unapproved member by name or create a new member
    const existingByName = state.members.find(
      (m) => !m.isAdmin && m.name.toLowerCase().trim() === finalName.toLowerCase()
    );

    let memberId;
    if (existingByName) {
      existingByName.approved = true;
      if (email) existingByName.googleEmail = email;
      memberId = existingByName.id;
    } else {
      memberId = "u_" + Date.now().toString(36);
      state.members.push({
        id: memberId,
        name: finalName,
        isAdmin: false,
        approved: true,
        googleEmail: email,
      });
    }

    state.activeUserId = memberId;
    state.needsInviteCode = false;
    state.isLoggedIn = true;
    touchMemberPresence();
    saveState();
    render();
  });

  document.getElementById("backToAuthBtn")?.addEventListener("click", async () => {
    if (firebaseAuth && googleUser) {
      await signOut(firebaseAuth).catch(() => {});
    }
    googleUser = null;
    state.needsInviteCode = false;
    saveLocalOnly();
    render();
  });
}

function bindAppEvents(isAdmin) {
  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    if (firebaseAuth && googleUser) {
      await signOut(firebaseAuth).catch(() => {});
    }
    googleUser = null;
    state.isLoggedIn = false;
    state.needsInviteCode = false;
    saveLocalOnly();
    render();
  });

  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      saveLocalOnly();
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
      if (!isAdmin) return;
      state.debts = state.debts.filter((d) => d.id !== btn.dataset.deleteDebt);
      saveState();
      render();
    });
  });

  document.getElementById("saveMyUpiBtn")?.addEventListener("click", () => {
    const val = (document.getElementById("myUpiInput")?.value || "").trim();
    if (val && !val.includes("@")) {
      window.alert("Enter a valid UPI ID containing '@' (for example: name@okicici).");
      return;
    }
    state.members = state.members.map((m) =>
      m.id === state.activeUserId ? { ...m, upiId: val } : m
    );
    saveState();
    window.alert(val ? "UPI ID saved! Friends can now pay you directly." : "UPI ID cleared.");
    render();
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
      approved: false,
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
      if (state.activeUserId === mid) state.activeUserId = state.members[0]?.id || "u_vatsal";
      saveState();
      render();
    });
  });

  document.getElementById("generateInviteBtn")?.addEventListener("click", () => {
    if (!isAdmin) return;
    const code = generateRandomInviteCode();
    state.inviteCodes.unshift({ code, createdAt: Date.now() });
    saveState();
    render();
  });

  document.querySelectorAll("[data-copy-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.copyCode;
      navigator.clipboard?.writeText(code);
      window.alert(`Copied invite code: ${code}`);
    });
  });

  document.querySelectorAll("[data-revoke-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!isAdmin) return;
      const code = btn.dataset.revokeCode;
      state.inviteCodes = state.inviteCodes.filter((c) => c.code !== code);
      saveState();
      render();
    });
  });

  document.getElementById("unlockPinBtn")?.addEventListener("click", () => {
    if (verifyAdminPin()) render();
  });

  document.getElementById("changePinBtn")?.addEventListener("click", () => {
    if (!isAdminUnlocked()) return;
    const nextPin = window.prompt("New 4-digit Admin PIN:", getAdminPin());
    if (!nextPin) return;
    const clean = nextPin.trim();
    if (!/^\d{4}$/.test(clean)) {
      window.alert("Enter 4 digits like 2580.");
      return;
    }
    localStorage.setItem(ADMIN_PIN_KEY, clean);
    window.alert("PIN saved.");
    render();
  });

  document.getElementById("lockPinBtn")?.addEventListener("click", () => {
    sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
    render();
  });

  document.getElementById("saveCloudBtn")?.addEventListener("click", () => {
    const code = document.getElementById("groupCodeInput")?.value.trim() || "hostel-circle";
    const apiKey = document.getElementById("fbApiKey")?.value.trim();
    const projectId = document.getElementById("fbProjectId")?.value.trim();
    const authDomain = document.getElementById("fbAuthDomain")?.value.trim() || (projectId ? `${projectId}.firebaseapp.com` : "");
    const appId = document.getElementById("fbAppId")?.value.trim();

    state.groupCode = code;
    saveLocalOnly();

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
        window.alert("Invalid backup file.");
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