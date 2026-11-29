import QRCode from "qrcode";
import "./style.css";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";

const STORAGE_KEY = "udhar_ledger_v8";
const ADMIN_EMAIL = "vatsalgame28@gmail.com";
const DRAFT_PREFIX = "udhar_draft_v8_";
const SYNC_CFG_KEY = "udhar_firebase_cfg_v1";
const ADMIN_PIN_KEY = "udhar_admin_pin_v1";
const ADMIN_UNLOCK_KEY = "udhar_admin_unlocked_v1";

const EMBEDDED_FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDg9yDla0yrbyjGlmH4FqXR1IvTwcOF_ps",
  authDomain: "udhar-app-9c23e.firebaseapp.com",
  databaseURL: "https://udhar-app-9c23e-default-rtdb.firebaseio.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "udhar-app-9c23e",
  storageBucket: "udhar-app-9c23e.firebasestorage.app",
  messagingSenderId: "750033284553",
  appId: "1:750033284553:web:27634be5d0452cb7dccc18",
  measurementId: "G-QDK3PR64KJ",
};

function getItemSharesMap(item, members = state.members) {
  const raw = item?.participants;
  const map = {};
  if (Array.isArray(raw)) {
    for (const uid of raw) {
      if (members.some((m) => m.id === uid)) {
        map[uid] = (map[uid] || 0) + 1;
      }
    }
    return map;
  }
  if (raw && typeof raw === "object") {
    for (const [uid, count] of Object.entries(raw)) {
      const n = Math.max(0, Math.floor(Number(count) || 0));
      if (n > 0 && members.some((m) => m.id === uid)) {
        map[uid] = n;
      }
    }
  }
  return map;
}

function makeEmptyDraft(members) {
  return {
    title: "",
    payerId: members[0]?.id || "u_vatsal",
    dueDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    items: [
      {
        id: "i_" + Date.now(),
        name: "",
        qty: 1,
        price: 0,
        showQty: false,
        participants: Object.fromEntries(members.map((m) => [m.id, 1])),
      },
    ],
  };
}

const defaultMembers = [
  {
    id: "u_vatsal",
    userId: "vatsal",
    name: "Vatsal",
    email: ADMIN_EMAIL,
    role: "admin",
    approved: true,
    upiId: "",
    avatarDataUrl: "",
  },
];

const defaultState = {
  session: {
    loggedIn: false,
    userId: null,
    role: "member",
    stage: "auth",
    pendingEmail: "",
    pendingName: "",
    pendingAvatarUrl: "",
    pendingRole: "member",
  },
  activeTab: "split",
  groupCode: "hostel-circle",
  inviteCodes: [],
  members: defaultMembers,
  debts: [],
};

let state = loadState();
let localDraft = loadUserDraft(state.session.userId, state.members);
let issuedOtpCode = "";
let cloudDocRef = null;
let syncMode = "local";
let unsubscribeCloud = null;
let presenceTimer = null;
let menuOpen = false;
let subtleAlertText = "";
let subtleAlertTimer = null;
const qrCache = new Map();

let lastSyncError = "";
let hasLoadedRemoteOnce = false;
let isSubmittingInvite = false;

function mergeById(localArr = [], remoteArr = [], key = "id") {
  const map = new Map();
  for (const item of Array.isArray(localArr) ? localArr : []) {
    if (item && item[key] !== undefined) map.set(String(item[key]), { ...item });
  }
  for (const item of Array.isArray(remoteArr) ? remoteArr : []) {
    if (!item || item[key] === undefined) continue;
    const id = String(item[key]);
    const prev = map.get(id);
    if (!prev) {
      map.set(id, { ...item });
    } else {
      const prevTs = Number(prev.updatedAt || prev.createdAt || 0);
      const nextTs = Number(item.updatedAt || item.createdAt || 0);
      map.set(id, nextTs >= prevTs ? { ...prev, ...item } : { ...item, ...prev });
    }
  }
  return Array.from(map.values());
}

function mergeInviteCodes(localInv = [], remoteInv = []) {
  const map = new Map();
  for (const c of Array.isArray(localInv) ? localInv : []) {
    const code = typeof c === "string" ? c : c?.code;
    if (!code) continue;
    map.set(code.toUpperCase(), typeof c === "string" ? { code: c.toUpperCase(), createdAt: 0 } : { ...c, code: c.code.toUpperCase() });
  }
  for (const c of Array.isArray(remoteInv) ? remoteInv : []) {
    const code = typeof c === "string" ? c : c?.code;
    if (!code) continue;
    const upper = code.toUpperCase();
    const prev = map.get(upper);
    const obj = typeof c === "string" ? { code: upper, createdAt: 0 } : { ...c, code: upper };
    if (!prev || Number(obj.createdAt || 0) >= Number(prev.createdAt || 0)) {
      map.set(upper, obj);
    }
  }
  return Array.from(map.values());
}



function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function sanitizeHandle(raw) {
  return String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9._]/g, "");
}

function enforceAdminEmail(members) {
  let hasAdmin = false;
  const updated = members.map((m) => {
    const isTarget = m.id === "u_vatsal" || (m.email || "").toLowerCase().trim() === ADMIN_EMAIL;
    if (isTarget) {
      hasAdmin = true;
      return { ...m, email: ADMIN_EMAIL, role: "admin", approved: true };
    }
    return m.role === "admin" ? { ...m, role: "member" } : m;
  });
  if (!hasAdmin) {
    updated.unshift({
      id: "u_vatsal",
      userId: "vatsal",
      name: "Vatsal",
      email: ADMIN_EMAIL,
      role: "admin",
      approved: true,
      upiId: "",
      avatarDataUrl: "",
    });
  }
  return updated;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(defaultState),
      ...parsed,
      session: { ...structuredClone(defaultState.session), ...(parsed.session || {}) },
      inviteCodes: Array.isArray(parsed.inviteCodes) ? parsed.inviteCodes : [],
      members: enforceAdminEmail(
        Array.isArray(parsed.members) && parsed.members.length ? parsed.members : structuredClone(defaultMembers)
      ),
      debts: Array.isArray(parsed.debts) ? parsed.debts : [],
    };
  } catch {
    return structuredClone(defaultState);
  }
}

function loadUserDraft(uid, members) {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + (uid || "guest"));
    if (!raw) return makeEmptyDraft(members);
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed.items) || !parsed.items.length) return makeEmptyDraft(members);
    return parsed;
  } catch {
    return makeEmptyDraft(members);
  }
}

function saveUserDraft() {
  localStorage.setItem(DRAFT_PREFIX + (state.session.userId || "guest"), JSON.stringify(localDraft));
}

function saveLocalOnly() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function saveState() {
  saveLocalOnly();
  if (cloudDocRef && syncMode === "cloud") {
    const payload = {
      groupCode: state.groupCode || "hostel-circle",
      inviteCodes: state.inviteCodes,
      members: state.members,
      debts: state.debts,
      updatedAt: Date.now(),
    };
    setDoc(cloudDocRef, payload, { merge: true })
      .then(() => {
        lastSyncError = "";
      })
      .catch((err) => {
        lastSyncError = err?.code || err?.message || "Firestore write failed";
        console.warn("Udhar Firestore sync error:", err);
      });
  }
}

function normalizeUserId(raw) {
  return sanitizeHandle(raw);
}

function isUserIdTaken(candidate, excludeId = "") {
  const clean = normalizeUserId(candidate);
  if (!clean) return true;
  return state.members.some((m) => m.id !== excludeId && normalizeUserId(m.userId) === clean);
}

function getAdminPin() {
  return localStorage.getItem(ADMIN_PIN_KEY) || "1234";
}

function setAdminPin(nextPin) {
  localStorage.setItem(ADMIN_PIN_KEY, String(nextPin).trim());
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

function generateSixDigitOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function generateInviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function getSavedFirebaseConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (raw) {
      const custom = JSON.parse(raw);
      if (custom?.apiKey && custom?.projectId) {
        return { ...EMBEDDED_FIREBASE_CONFIG, ...custom };
      }
    }
  } catch {}
  return EMBEDDED_FIREBASE_CONFIG?.apiKey && EMBEDDED_FIREBASE_CONFIG?.projectId ? EMBEDDED_FIREBASE_CONFIG : null;
}

function initCloudSync() {
  if (unsubscribeCloud) {
    unsubscribeCloud();
    unsubscribeCloud = null;
  }
  hasLoadedRemoteOnce = false;
  lastSyncError = "";

  const cfg = getSavedFirebaseConfig();
  if (!cfg?.apiKey || !cfg?.projectId) {
    cloudDocRef = null;
    syncMode = "local";
    return;
  }

  try {
    const app = initializeApp(cfg, "udhar-core");
    const db = getFirestore(app);
    const code =
      (state.groupCode || "hostel-circle")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, "-") || "hostel-circle";
    state.groupCode = code;
    cloudDocRef = doc(db, "udhar_groups", code);
    syncMode = "cloud";

    unsubscribeCloud = onSnapshot(
      cloudDocRef,
      (snap) => {
        lastSyncError = "";
        if (!snap.exists()) {
          if (!hasLoadedRemoteOnce) {
            hasLoadedRemoteOnce = true;
            saveState();
          }
          return;
        }
        const remote = snap.data() || {};
        hasLoadedRemoteOnce = true;

        const mergedMembers = enforceAdminEmail(mergeById(state.members, remote.members, "id"));
        const mergedDebts = mergeById(state.debts, remote.debts, "id");
        const mergedInvites = mergeInviteCodes(state.inviteCodes, remote.inviteCodes);

        const changed =
          JSON.stringify(mergedMembers) !== JSON.stringify(state.members) ||
          JSON.stringify(mergedDebts) !== JSON.stringify(state.debts) ||
          JSON.stringify(mergedInvites) !== JSON.stringify(state.inviteCodes);

        state.groupCode = remote.groupCode || state.groupCode;
        state.members = mergedMembers.length ? mergedMembers : state.members;
        state.debts = mergedDebts;
        state.inviteCodes = mergedInvites;
        saveLocalOnly();

        if (changed) {
          render();
        }
      },
      (err) => {
        lastSyncError = err?.code || err?.message || "Sync blocked";
        syncMode = "local";
        render();
      }
    );
  } catch (err) {
    lastSyncError = err?.message || "Failed to initialize Firestore";
    cloudDocRef = null;
    syncMode = "local";
  }
}

function touchPresence() {
  if (!state.session.loggedIn || !state.session.userId) return;
  const now = Date.now();
  state.members = state.members.map((m) => (m.id === state.session.userId ? { ...m, lastSeen: now } : m));
  saveState();
}

function presenceText(member) {
  if (!member?.lastSeen) return "Offline";
  const sec = Math.floor((Date.now() - Number(member.lastSeen)) / 1000);
  if (sec < 45) return "Online";
  if (sec < 3600) return Math.max(1, Math.floor(sec / 60)) + "m ago";
  if (sec < 86400) return Math.floor(sec / 3600) + "h ago";
  return Math.floor(sec / 86400) + "d ago";
}

function getMember(id) {
  return state.members.find((m) => m.id === id) || state.members[0];
}

function getMemberName(id) {
  return getMember(id)?.name || "Member";
}

function getMemberUpi(id) {
  return (getMember(id)?.upiId || "").trim();
}

/**
 * Resolves profile picture (pfp) depending on available profile data:
 * 1) Uploaded/saved custom pfp (`avatarDataUrl`)
 * 2) External/provider pfp URL (`avatarUrl` or `photoURL`)
 * 3) Fallback initial badge
 */
function resolveAvatarSource(member) {
  const custom = (member?.avatarDataUrl || "").trim();
  if (custom) return custom;
  const external = (member?.avatarUrl || member?.photoURL || "").trim();
  if (external) return external;
  return "";
}

function renderAvatar(member) {
  const src = resolveAvatarSource(member);
  if (src) {
    return `<img class="avatar" src="${src}" alt="${member?.name || "User"}" referrerpolicy="no-referrer" />`;
  }
  const initial = (member?.name || "U").trim().charAt(0).toUpperCase();
  return `<span class="avatar">${initial}</span>`;
}

function buildUpiLink(debt) {
  const pa = getMemberUpi(debt.payerId);
  if (!pa) return "";
  const pn = encodeURIComponent(getMemberName(debt.payerId));
  const tn = encodeURIComponent("Udhar: " + (debt.title || "Bill"));
  const am = Number(debt.amount || 0).toFixed(2);
  return "upi://pay?pa=" + encodeURIComponent(pa) + "&pn=" + pn + "&am=" + am + "&cu=INR&tn=" + tn;
}

async function hydrateQrs() {
  for (const d of state.debts) {
    if (d.status === "settled" || d.fixedQrDataUrl) continue;
    const uri = buildUpiLink(d);
    if (!uri) continue;
    const el = document.querySelector('[data-qr-img="' + d.id + '"]');
    if (!el) continue;
    if (qrCache.has(uri)) {
      el.src = qrCache.get(uri);
      continue;
    }
    try {
      const url = await QRCode.toDataURL(uri, { width: 200, margin: 1 });
      qrCache.set(uri, url);
      el.src = url;
    } catch {}
  }
}

function computeShares(items) {
  const totals = {};
  const breakdowns = {};
  for (const m of state.members) {
    totals[m.id] = 0;
    breakdowns[m.id] = [];
  }
  for (const item of items) {
    const lineTotal = round2((Number(item.qty) || 1) * (Number(item.price) || 0));
    const sharesMap = getItemSharesMap(item, state.members);
    const totalPortions = Object.values(sharesMap).reduce((sum, c) => sum + c, 0);
    if (lineTotal <= 0 || totalPortions <= 0) continue;

    const unitCost = lineTotal / totalPortions;
    const label = (item.name || "").trim() || "Item";
    let allocated = 0;
    const entries = Object.entries(sharesMap);

    entries.forEach(([uid, count], idx) => {
      if (!(uid in totals)) return;
      const share =
        idx === entries.length - 1
          ? round2(lineTotal - allocated)
          : round2(unitCost * count);
      allocated = round2(allocated + share);
      totals[uid] = round2(totals[uid] + share);
      const multTag = count > 1 ? ` ${count}x` : "";
      breakdowns[uid].push(`${label}${multTag} (\u20B9${share})`);
    });
  }
  return { totals, breakdowns };
}

function computeUserInsights(userId) {
  let paidWholeTotal = 0;
  let receivedFromOthers = 0;
  let awaitingFromOthers = 0;
  let currentDebt = 0;

  for (const d of state.debts) {
    const amt = Number(d.amount) || 0;
    if (d.payerId === userId) {
      paidWholeTotal = round2(paidWholeTotal + amt);
      if (d.status === "settled") {
        receivedFromOthers = round2(receivedFromOthers + amt);
      } else {
        awaitingFromOthers = round2(awaitingFromOthers + amt);
      }
    }
    if (d.debtorId === userId && d.payerId !== userId && d.status !== "settled") {
      currentDebt = round2(currentDebt + amt);
    }
  }

  return {
    paidWholeTotal,
    receivedFromOthers,
    awaitingFromOthers,
    currentDebt,
  };
}

function triggerSubtleSplitNotice(message) {
  subtleAlertText = message;
  if (subtleAlertTimer) clearTimeout(subtleAlertTimer);
  subtleAlertTimer = setTimeout(() => {
    subtleAlertText = "";
    render();
  }, 5000);

  if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
    try {
      new Notification("Udhar", { body: message, silent: true });
    } catch {}
  }
}

function createDebts() {
  const { title, payerId, dueDate, items } = localDraft;
  const { totals, breakdowns } = computeShares(items);
  const createdAt = new Date().toISOString().slice(0, 10);
  let created = 0;

  for (const m of state.members) {
    if (m.id === payerId) continue;
    const amt = totals[m.id] || 0;
    if (amt <= 0) continue;
    state.debts.unshift({
      id: "d_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      title: (title || "").trim() || "Shared Bill",
      payerId,
      debtorId: m.id,
      amount: amt,
      itemsBreakdown: breakdowns[m.id],
      dueDate: dueDate || "",
      createdAt,
      status: "pending",
      fixedQrDataUrl: "",
    });
    created++;
  }

  if (!created) {
    window.alert("Select at least one person on an item with price above \u20B90.");
    return;
  }

  triggerSubtleSplitNotice(
    "Split created: " + ((title || "").trim() || "Shared Bill") + " (" + created + " share" + (created > 1 ? "s" : "") + ")"
  );
  localDraft = makeEmptyDraft(state.members);
  saveUserDraft();
  state.activeTab = "dues";
  saveState();
  render();
}

function requestCashPayment(debtId) {
  const d = state.debts.find((x) => x.id === debtId);
  if (!d) return;
  d.status = "cash_requested";
  persistAndSync("Marked as cash payment requested");
}

function settleDebt(debtId) {
  const d = state.debts.find((x) => x.id === debtId);
  if (!d) return;
  d.status = "settled";
  persistAndSync("Settled \u20B9" + d.amount);
}

function deleteDebt(debtId) {
  state.debts = state.debts.filter((x) => x.id !== debtId);
  persistAndSync("Deleted entry");
}

function compressImage(file, maxSize = 260) {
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
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function renderAuthContactBlock() {
  return `
    <div class="auth-contact-block">
      <div class="dev-credit">Developed by Vatsal Gavit</div>
      <div class="contact-links">
        <a href="https://github.com/NONSTOPPEBLE" target="_blank" rel="noopener">GitHub</a>
        <a href="https://www.linkedin.com/in/vatsal-gavit-787608274" target="_blank" rel="noopener">LinkedIn</a>
        <a href="https://www.instagram.com/vatsal.gavitt/" target="_blank" rel="noopener">Instagram</a>
        <a href="mailto:support@udhar.app">Email Support</a>
      </div>
    </div>
  `;
}

function renderAuthScreen() {
  const s = state.session;

  if (s.stage === "otp") {
    return `
      <div class="auth-flow">
        <div class="auth-panel">
          <div class="auth-title">Verify Email OTP</div>
          <div class="auth-subtitle">Enter the 6-digit verification code sent to <b>${s.pendingEmail}</b>.</div>

          <div class="field-group">
            <label for="otpInput">6-Digit OTP</label>
            <input id="otpInput" type="text" inputmode="numeric" maxlength="6" placeholder="000000" style="letter-spacing:0.18em; font-weight:700;" />
          </div>

          <button type="button" class="btn btn-primary" id="verifyOtpBtn">Verify & Continue</button>

          <div class="otp-note">
            Demo OTP dispatch code: <span class="otp-code-chip">${issuedOtpCode}</span>
            <button type="button" class="btn btn-ghost btn-sm" id="resendOtpBtn" style="margin-left:8px;">Resend OTP</button>
          </div>

          <div style="margin-top:12px;">
            <button type="button" class="btn btn-ghost btn-sm" id="backToLoginBtn">Use Different Email</button>
          </div>

          ${renderAuthContactBlock()}
        </div>
      </div>
    `;
  }

  if (s.stage === "invite") {
    return `
      <div class="auth-flow">
        <div class="auth-panel">
          <div class="auth-title">Group Invite Code</div>
          <div class="auth-subtitle">Verified <b>${s.pendingEmail}</b>. Enter the invite code provided by the Admin.</div>

          <div class="field-group">
            <label for="inviteCodeInput">Admin Invite Code</label>
            <input id="inviteCodeInput" type="text" maxlength="10" placeholder="Enter 6-character code" style="text-transform:uppercase; letter-spacing:0.12em; font-weight:700;" />
          </div>

          <button type="button" class="btn btn-primary" id="submitInviteBtn">Join Group</button>

          <div style="margin-top:12px;">
            <button type="button" class="btn btn-ghost btn-sm" id="backToLoginBtn">Cancel</button>
          </div>

          ${renderAuthContactBlock()}
        </div>
      </div>
    `;
  }

  if (s.stage === "username") {
    return `
      <div class="auth-flow">
        <div class="auth-panel">
          <div class="auth-title">Create Your @userId</div>
          <div class="auth-subtitle">Choose a unique username so no two accounts collide.</div>

          <div class="field-group">
            <label for="setupNameInput">Full Name</label>
            <input id="setupNameInput" type="text" value="${s.pendingName || ""}" placeholder="Your name" />
          </div>

          <div class="field-group">
            <label for="setupHandleInput">Unique @userId</label>
            <input id="setupHandleInput" type="text" placeholder="e.g. rohan.patel" style="text-transform:lowercase;" />
          </div>

          <button type="button" class="btn btn-primary" id="completeAccountBtn">Complete Account Setup</button>

          ${renderAuthContactBlock()}
        </div>
      </div>
    `;
  }

  const isAdminTab = s.pendingRole === "admin";

  return `
    <div class="auth-flow">
      <div class="auth-panel">
        <div class="auth-title">Udhar</div>
        <div class="auth-subtitle">Sign in or create an account with email OTP verification.${lastSyncError ? '<div style="margin-top:6px; color:#f9a8d4; font-size:0.78rem;">Sync status: ' + lastSyncError + '</div>' : ''}</div>

        <div class="mode-bar">
          <button type="button" class="mode-btn ${!isAdminTab ? "active" : ""}" data-role-mode="member">User Sign In / Sign Up</button>
          <button type="button" class="mode-btn ${isAdminTab ? "active" : ""}" data-role-mode="admin">Admin Sign In</button>
        </div>

        ${
          !isAdminTab
            ? `
              <div class="field-group">
                <label for="authEmailInput">Email Address</label>
                <input id="authEmailInput" type="email" value="${s.pendingEmail || ""}" placeholder="name@example.com" />
              </div>

              <div class="field-group">
                <label for="authNameInput">Display Name (for new sign-up)</label>
                <input id="authNameInput" type="text" value="${s.pendingName || ""}" placeholder="Your name" />
              </div>

              <button type="button" class="btn btn-primary" id="sendOtpBtn">Send Email OTP</button>
            `
            : `
              <div class="field-group">
                <label for="adminEmailInput">Admin Email</label>
                <input id="adminEmailInput" type="email" value="${s.pendingEmail || ""}" placeholder="admin@example.com" />
              </div>

              <div class="field-group">
                <label for="adminPinInput">4-Digit Admin PIN</label>
                <input id="adminPinInput" type="password" inputmode="numeric" maxlength="4" placeholder="1234" />
              </div>

              <button type="button" class="btn btn-primary" id="adminSignInBtn">Sign In as Admin</button>
            `
        }

        ${renderAuthContactBlock()}
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById("app");
  if (!state.session.loggedIn) {
    if (!state.session.stage || state.session.stage === "logout") state.session.stage = "auth";
    root.innerHTML = renderAuthScreen();
    bindAuthEvents();
    return;
  }

  const activeUser = state.members.find((m) => m.id === state.session.userId);
  if (!activeUser) {
    state.session = { ...defaultState.session, stage: "auth" };
    menuOpen = false;
    saveLocalOnly();
    root.innerHTML = renderAuthScreen();
    bindAuthEvents();
    return;
  }

  const isAdmin = activeUser.role === "admin" && isAdminUnlocked();
  const visibleDebts = isAdmin
    ? state.debts
    : state.debts.filter((d) => d.debtorId === activeUser.id || d.payerId === activeUser.id);
  const openDebts = visibleDebts.filter((d) => d.status !== "settled");
  const myOwe = openDebts.filter((d) => d.debtorId === activeUser.id).reduce((sum, d) => sum + d.amount, 0);
  const owedToMe = openDebts.filter((d) => d.payerId === activeUser.id).reduce((sum, d) => sum + d.amount, 0);

  root.innerHTML = `
    <header class="app-header">
      <div class="app-header-inner">
        <div class="brand-mark" id="homeBrandBtn">
          <span class="brand-glyph">U</span>
          <div>
            <div class="brand-name">Udhar</div>
            <div class="brand-meta">@${activeUser.userId}</div>
          </div>
        </div>

        <nav class="desktop-nav">
          <button type="button" class="nav-link ${state.activeTab === "split" ? "active" : ""}" data-nav="split">Split</button>
          <button type="button" class="nav-link ${state.activeTab === "dues" ? "active" : ""}" data-nav="dues">Dues (${openDebts.length})</button>
          <button type="button" class="nav-link ${state.activeTab === "profile" ? "active" : ""}" data-nav="profile">Profile</button>
          <button type="button" class="nav-link ${state.activeTab === "settings" ? "active" : ""}" data-nav="settings">Settings</button>
        </nav>

        <div class="header-controls">
          <button type="button" class="btn btn-ghost btn-sm" id="headerLogoutBtn">Log Out</button>
          <button type="button" class="hamburger-btn" id="hamburgerBtn" aria-label="Toggle navigation menu" aria-expanded="${menuOpen}">
            ${menuOpen ? "\u2715" : "\u2630"}
          </button>
        </div>
      </div>
    </header>

    <div class="drawer-backdrop ${menuOpen ? "open" : ""}" id="drawerBackdrop"></div>
    <aside class="nav-drawer ${menuOpen ? "open" : ""}" id="navDrawer" aria-label="Menu">
      <div class="drawer-head">
        <div class="profile-row" style="border:none; padding:0; margin:0; gap:10px;">
          ${renderAvatar(activeUser)}
          <div>
            <div style="font-weight:700;">${activeUser.name}</div>
            <div style="font-size:0.78rem; color:var(--text-muted);">@${activeUser.userId}</div>
          </div>
        </div>
        <button type="button" class="hamburger-btn" id="closeDrawerBtn" aria-label="Close menu">\u2715</button>
      </div>
      <button type="button" class="drawer-link ${state.activeTab === "split" ? "active" : ""}" data-nav="split"><span>Split Bill</span><span>\u2192</span></button>
      <button type="button" class="drawer-link ${state.activeTab === "dues" ? "active" : ""}" data-nav="dues"><span>Dues & Settlements</span><span>${openDebts.length}</span></button>
      <button type="button" class="drawer-link ${state.activeTab === "profile" ? "active" : ""}" data-nav="profile"><span>Profile & UPI</span><span>\u2192</span></button>
      <button type="button" class="drawer-link ${state.activeTab === "settings" ? "active" : ""}" data-nav="settings"><span>Settings</span><span>\u2192</span></button>
      <div style="margin-top:auto; padding-top:14px; border-top:1px solid var(--border);">
        <button type="button" class="btn btn-ghost" style="width:100%; justify-content:flex-start;" id="signOutBtn">Log Out</button>
      </div>
    </aside>

    <main class="flow-wrap">
      ${subtleAlertText ? '<div class="subtle-notice"><span>' + subtleAlertText + '</span><button type="button" class="btn btn-ghost btn-sm" id="dismissNoticeBtn">\u2715</button></div>' : ""}

      <div class="summary-strip">
        <div class="stat-item">
          <div class="stat-label">You Owe</div>
          <div class="stat-value owe">\u20B9${round2(myOwe)}</div>
        </div>
        <div class="stat-item" style="text-align:right;">
          <div class="stat-label">Owed to You</div>
          <div class="stat-value get">\u20B9${round2(owedToMe)}</div>
        </div>
      </div>

      ${state.activeTab === "split" ? renderSplitTab() : ""}
      ${state.activeTab === "dues" ? renderDuesTab(activeUser.id, isAdmin) : ""}
      ${state.activeTab === "profile" ? renderProfileTab(activeUser) : ""}
      ${state.activeTab === "settings" ? renderSettingsTab(activeUser, isAdmin) : ""}
    </main>
  `;

  bindMainEvents(activeUser, isAdmin);
  hydrateQrs();
  if (!presenceTimer) {
    touchPresence();
    presenceTimer = setInterval(() => {
      if (document.visibilityState === "visible" && state.session.loggedIn) touchPresence();
    }, 20000);
  }
}

function renderSplitTab() {
  if (!state.members.some((m) => m.id === localDraft.payerId)) {
    localDraft.payerId = state.session.userId || state.members[0].id;
  }
  const { totals } = computeShares(localDraft.items);
  const grandTotal = localDraft.items.reduce(
    (sum, it) => sum + round2((Number(it.qty) || 1) * (Number(it.price) || 0)),
    0
  );

  const presets = ["Chai & Snacks", "Dinner", "Travel", "Groceries"];
  const segColors = ["#ec4899", "#10b981", "#38bdf8", "#f59e0b", "#a78bfa", "#fb7185"];

  return `
    <div>
      <div class="section-bar">
        <h2>Quick Split</h2>
        <span style="color:var(--text-primary); font-weight:700;">\u20B9${round2(grandTotal)}</span>
      </div>

      <div class="preset-row">
        ${presets.map((p) => '<button type="button" class="preset-pill ' + (localDraft.title === p ? "active" : "") + '" data-preset-title="' + p + '">' + p + "</button>").join("")}
      </div>

      <div class="grid-2" style="margin-bottom:8px;">
        <div class="field-group">
          <label for="billTitle">Bill Title</label>
          <input id="billTitle" type="text" value="${localDraft.title || ""}" placeholder="What was this for?" />
        </div>
        <div class="field-group">
          <label for="billPayer">Paid By</label>
          <select id="billPayer">
            ${state.members.map((m) => '<option value="' + m.id + '" ' + (m.id === localDraft.payerId ? "selected" : "") + '>' + m.name + "</option>").join("")}
          </select>
        </div>
      </div>

      <div class="field-group" style="max-width:210px;">
        <label for="billDue">Due Date</label>
        <input id="billDue" type="date" value="${localDraft.dueDate || ""}" />
      </div>

      ${localDraft.items
        .map((item, idx) => {
          const lineTotal = round2((Number(item.qty) || 1) * (Number(item.price) || 0));
          const sharesMap = getItemSharesMap(item, state.members);
          const totalPortions = Object.values(sharesMap).reduce((s, c) => s + c, 0);
          const perPortion = totalPortions > 0 ? round2(lineTotal / totalPortions) : 0;
          const allPicked =
            state.members.length > 0 &&
            state.members.every((m) => (sharesMap[m.id] || 0) === 1);
          const showQty = Boolean(item.showQty) || Number(item.qty) > 1;

          return `
            <div class="line-block">
              <div style="display:grid; grid-template-columns: ${showQty ? "1.4fr 0.6fr 0.9fr" : "1.6fr 1fr"}; gap:8px; align-items:end;">
                <div class="field-group" style="margin-bottom:6px;">
                  <label>Item #${idx + 1}</label>
                  <input type="text" data-item-name="${idx}" value="${item.name || ""}" placeholder="e.g. Samosa, Cab" />
                </div>
                ${
                  showQty
                    ? `
                      <div class="field-group" style="margin-bottom:6px;">
                        <label>Qty</label>
                        <input type="number" min="1" data-item-qty="${idx}" value="${item.qty}" />
                      </div>
                    `
                    : ""
                }
                <div class="field-group" style="margin-bottom:6px;">
                  <label>${showQty ? "Rate (\u20B9)" : "Amount (\u20B9)"}</label>
                  <input type="number" min="0" step="1" data-item-price="${idx}" value="${item.price}" />
                </div>
              </div>

              <div class="chips" style="margin:6px 0;">
                <button type="button" class="chip ${allPicked ? "selected" : ""}" data-toggle-all="${idx}">Everyone 1x</button>
                ${state.members
                  .map((m) => {
                    const count = sharesMap[m.id] || 0;
                    const badge = count > 1 ? ` <span class="portion-pill">${count}x</span>` : "";
                    return `<span class="chip ${count > 0 ? "selected" : ""}" data-toggle-p="${idx}:${m.id}">${m.name}${badge}</span>`;
                  })
                  .join("")}
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem; color:var(--text-secondary);">
                <span><b>\u20B9${lineTotal}</b> total · <b>\u20B9${perPortion}</b>/portion (${totalPortions}x) · <span style="color:var(--text-muted);">tap again for 2x</span></span>
                <div style="display:flex; gap:6px;">
                  ${totalPortions > 0 ? '<button type="button" class="btn btn-ghost btn-sm" data-reset-p="' + idx + '">Reset</button>' : ""}
                  ${!showQty ? '<button type="button" class="btn btn-ghost btn-sm" data-enable-qty="' + idx + '">\u00D7 Qty</button>' : ""}
                  ${localDraft.items.length > 1 ? '<button type="button" class="btn btn-ghost btn-sm" data-rm-item="' + idx + '">Remove</button>' : ""}
                </div>
              </div>
            </div>
          `;
        })
        .join("")}

      <div class="action-row" style="margin-bottom:16px;">
        <button type="button" class="btn btn-sm" id="addItemBtn">+ Add Another Item</button>
      </div>

      <div class="line-block" style="border-top:1px solid var(--border-strong);">
        <div style="display:flex; justify-content:space-between; font-size:0.84rem; color:var(--text-secondary);">
          <span>Live Split Distribution</span>
          <b>\u20B9${round2(grandTotal)}</b>
        </div>

        <div class="split-bar-track" aria-hidden="true">
          ${state.members
            .map((m, i) => {
              const share = totals[m.id] || 0;
              const pct = grandTotal > 0 ? (share / grandTotal) * 100 : 0;
              return pct > 0
                ? '<div class="split-bar-seg" style="width:' + pct + '%; background:' + segColors[i % segColors.length] + ';"></div>'
                : "";
            })
            .join("")}
        </div>

        ${state.members
          .map((m, i) => {
            const share = totals[m.id] || 0;
            const dot =
              '<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:' +
              segColors[i % segColors.length] +
              '; margin-right:6px;"></span>';
            return (
              '<div style="display:flex; justify-content:space-between; font-size:0.86rem; color:var(--text-secondary); padding:3px 0;"><span>' +
              dot +
              m.name +
              (m.id === localDraft.payerId ? " (paid)" : "") +
              "</span><b>\u20B9" +
              share +
              "</b></div>"
            );
          })
          .join("")}
      </div>

      <button type="button" class="btn btn-primary" id="saveSplitBtn">Create & Share Split</button>
    </div>
  `;
}

function renderDuesTab(currentUserId, isAdmin) {
  const debtsToShow = isAdmin
    ? state.debts
    : state.debts.filter((d) => d.debtorId === currentUserId || d.payerId === currentUserId);

  if (!debtsToShow.length) {
    return '<div class="line-block" style="color:var(--text-muted);">No dues involving you right now.</div>';
  }

  const totalVisible = round2(debtsToShow.reduce((s, d) => s + (Number(d.amount) || 0), 0));
  const settledVisible = round2(
    debtsToShow.filter((d) => d.status === "settled").reduce((s, d) => s + (Number(d.amount) || 0), 0)
  );
  const clearedPct = totalVisible > 0 ? Math.round((settledVisible / totalVisible) * 100) : 0;

  return `
    <div>
      <div class="section-bar">
        <h2>${isAdmin ? "All Group Balances" : "Your Balances & Settlements"}</h2>
        <span>${clearedPct}% cleared (\u20B9${settledVisible} / \u20B9${totalVisible})</span>
      </div>
      <div class="split-bar-track" style="margin-bottom:16px;">
        <div class="split-bar-seg" style="width:${clearedPct}%; background:var(--ok);"></div>
      </div>
      ${debtsToShow
        .map((d) => {
          const isPayer = d.payerId === currentUserId;
          const isDebtor = d.debtorId === currentUserId && d.payerId !== currentUserId;
          const canSettle = isPayer || isAdmin;
          const upiUri = isDebtor ? buildUpiLink(d) : "";
          const upiId = isDebtor ? getMemberUpi(d.payerId) : "";
          const statusText =
            d.status === "settled"
              ? "Settled"
              : d.status === "cash_requested"
              ? "Cash Requested"
              : "Pending";

          const lineClass =
            d.status === "settled"
              ? "debt-line"
              : d.debtorId === currentUserId
              ? "debt-line open-owe"
              : d.payerId === currentUserId
              ? "debt-line open-get"
              : "debt-line open-other";

          return `
            <div class="${lineClass}">
              <div class="debt-top">
                <div>
                  <div style="font-weight:700;">${getMemberName(d.debtorId)} \u2192 ${getMemberName(d.payerId)}</div>
                  <div style="font-size:0.8rem; color:var(--text-muted);">${d.title}${d.dueDate ? " \u00B7 Due " + d.dueDate : ""}</div>
                </div>
                <div>
                  <div class="debt-amount">\u20B9${d.amount}</div>
                  <span class="badge ${d.status}">${statusText}</span>
                </div>
              </div>

              <div style="font-size:0.8rem; color:var(--text-secondary); margin-top:6px;">
                ${(d.itemsBreakdown || []).join(" \u00B7 ")}
              </div>

              ${
                isDebtor && d.status !== "settled" && (upiUri || d.fixedQrDataUrl)
                  ? `
                    <div class="action-row">
                      ${upiUri ? '<a href="' + upiUri + '" class="btn btn-primary btn-sm">Pay \u20B9' + d.amount + ' using QR / UPI</a>' : ""}
                      ${upiId ? '<button type="button" class="btn btn-ghost btn-sm" data-copy-upi="' + upiId + '">Copy UPI ID</button>' : ""}
                    </div>
                    <div class="qr-line">
                      ${
                        d.fixedQrDataUrl
                          ? '<img src="' + d.fixedQrDataUrl + '" alt="Payment QR" />'
                          : '<img data-qr-img="' + d.id + '" alt="Auto UPI QR" />'
                      }
                      <div style="font-size:0.8rem; color:var(--text-secondary);">
                        Scan or tap pay link for exact <b>\u20B9${d.amount}</b> to <b>${getMemberName(d.payerId)}</b>${upiId ? " (<code>" + upiId + "</code>)" : ""}.
                      </div>
                    </div>
                  `
                  : ""
              }

              ${
                isPayer && d.status !== "settled"
                  ? `
                    <div style="font-size:0.8rem; color:var(--text-secondary); margin-top:8px;">
                      <b>${getMemberName(d.debtorId)}</b> owes you <b>\u20B9${d.amount}</b>${getMemberUpi(currentUserId) ? " \u00B7 Your UPI: <code>" + getMemberUpi(currentUserId) + "</code>" : " \u00B7 Set your UPI ID in Profile or Settings for instant QR pay"}.
                    </div>
                  `
                  : ""
              }

              <div class="action-row">
                ${isDebtor && d.status === "pending" ? '<button type="button" class="btn btn-sm" data-req-cash="' + d.id + '">Pay in Cash</button>' : ""}
                ${canSettle && d.status !== "settled" ? '<button type="button" class="btn btn-ok btn-sm" data-settle-debt="' + d.id + '">Mark Settled</button>' : ""}
                ${isPayer && d.status !== "settled" ? '<label class="btn btn-ghost btn-sm" style="cursor:pointer;">Upload QR<input type="file" accept="image/*" data-upload-qr="' + d.id + '" hidden /></label>' : ""}
                ${isAdmin ? '<button type="button" class="btn btn-ghost btn-sm" data-del-debt="' + d.id + '">Delete</button>' : ""}
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderProfileGraphs(userId) {
  const stats = computeUserInsights(userId);
  const maxVal = Math.max(stats.paidWholeTotal, stats.receivedFromOthers, stats.currentDebt, 1);
  const wPaid = Math.round((stats.paidWholeTotal / maxVal) * 100);
  const wRecv = Math.round((stats.receivedFromOthers / maxVal) * 100);
  const wDebt = Math.round((stats.currentDebt / maxVal) * 100);

  const history = state.debts.filter((d) => d.payerId === userId || d.debtorId === userId).slice(0, 12);

  return `
    <div class="line-block" style="margin-top:18px;">
      <div class="section-bar" style="margin-top:0;">
        <h2>Activity & Settlement Graph</h2>
        <span>Your history</span>
      </div>

      <div class="summary-strip" style="margin-bottom:14px;">
        <div class="stat-item">
          <div class="stat-label">Paid Whole Bills</div>
          <div class="stat-value">\u20B9${stats.paidWholeTotal}</div>
        </div>
        <div class="stat-item">
          <div class="stat-label">Sent to You</div>
          <div class="stat-value get">\u20B9${stats.receivedFromOthers}</div>
        </div>
        <div class="stat-item">
          <div class="stat-label">Your Debt</div>
          <div class="stat-value owe">\u20B9${stats.currentDebt}</div>
        </div>
      </div>

      <svg viewBox="0 0 360 108" width="100%" role="img" aria-label="Activity comparison bars" style="display:block; overflow:visible; margin-bottom:18px;">
        <text x="0" y="16" fill="#cbd5e1" font-size="12" font-weight="600">Paid Whole Bills (\u20B9${stats.paidWholeTotal})</text>
        <rect x="0" y="22" width="360" height="8" rx="4" fill="#1b222c" />
        <rect x="0" y="22" width="${Math.max(wPaid * 3.6, stats.paidWholeTotal > 0 ? 10 : 0)}" height="8" rx="4" fill="#f1f5f9" />

        <text x="0" y="52" fill="#cbd5e1" font-size="12" font-weight="600">Received From Others (\u20B9${stats.receivedFromOthers} settled \u00B7 \u20B9${stats.awaitingFromOthers} open)</text>
        <rect x="0" y="58" width="360" height="8" rx="4" fill="#1b222c" />
        <rect x="0" y="58" width="${Math.max(wRecv * 3.6, stats.receivedFromOthers > 0 ? 10 : 0)}" height="8" rx="4" fill="#10b981" />

        <text x="0" y="88" fill="#cbd5e1" font-size="12" font-weight="600">Your Active Debt (\u20B9${stats.currentDebt})</text>
        <rect x="0" y="94" width="360" height="8" rx="4" fill="#1b222c" />
        <rect x="0" y="94" width="${Math.max(wDebt * 3.6, stats.currentDebt > 0 ? 10 : 0)}" height="8" rx="4" fill="#ec4899" />
      </svg>

      <div class="section-bar" style="margin-top:8px;">
        <h2>Transaction History</h2>
        <span>${history.length} recent</span>
      </div>

      ${
        history.length
          ? history
              .map((h) => {
                const incoming = h.payerId === userId;
                const peer = incoming ? getMemberName(h.debtorId) : getMemberName(h.payerId);
                return `
                  <div class="history-item">
                    <div>
                      <div style="font-weight:600;">${h.title}</div>
                      <div style="font-size:0.76rem; color:var(--text-muted);">
                        ${incoming ? "From " + peer : "To " + peer} \u00B7 ${h.createdAt || "Recent"}
                      </div>
                    </div>
                    <div style="text-align:right;">
                      <div style="font-weight:700; color:${incoming ? "var(--ok)" : "var(--accent)"};">
                        ${incoming ? "+" : "-"}\u20B9${h.amount}
                      </div>
                      <div style="font-size:0.72rem; color:var(--text-muted);">${h.status === "settled" ? "Settled" : "Open"}</div>
                    </div>
                  </div>
                `;
              })
              .join("")
          : '<div style="font-size:0.84rem; color:var(--text-muted);">No split history yet.</div>'
      }
    </div>
  `;
}

function renderProfileTab(user) {
  const hasPhoto = Boolean(resolveAvatarSource(user));
  return `
    <div class="line-block">
      <div class="profile-row">
        ${renderAvatar(user)}
        <div>
          <div style="font-size:1.1rem; font-weight:700;">${user.name}</div>
          <div style="font-size:0.84rem; color:var(--accent); font-weight:600;">@${user.userId}</div>
          <div style="font-size:0.78rem; color:var(--text-muted);">${user.email || "Local Member Account"}</div>
          <div style="font-size:0.78rem; color:var(--text-secondary); margin-top:2px;">UPI: <b>${user.upiId || "Not set"}</b></div>
        </div>
      </div>

      <div class="field-group">
        <label>Profile Photo (PFP)</label>
        <div class="action-row" style="margin-top:0;">
          <label class="btn btn-sm" style="cursor:pointer;">
            Choose Photo
            <input type="file" accept="image/*" id="profileAvatarInput" hidden />
          </label>
          ${hasPhoto ? '<button type="button" class="btn btn-ghost btn-sm" id="clearAvatarBtn">Remove Photo</button>' : ""}
        </div>
      </div>

      <div class="field-group">
        <label for="profileNameInput">Display Name</label>
        <input id="profileNameInput" type="text" value="${user.name}" />
      </div>

      <div class="field-group">
        <label for="profileUserIdInput">Unique @userId</label>
        <input id="profileUserIdInput" type="text" value="${user.userId}" style="text-transform:lowercase;" />
      </div>

      <div class="field-group">
        <label for="profileUpiInput">UPI ID (for receiving payments)</label>
        <input id="profileUpiInput" type="text" value="${user.upiId || ""}" placeholder="username@bank" />
      </div>

      <button type="button" class="btn btn-primary" id="saveProfileBtn">Save Profile</button>
    </div>
    ${renderProfileGraphs(user.id)}
  `;
}

function renderSettingsTab(activeUser, isAdmin) {
  const savedCfg = getSavedFirebaseConfig();
  return `
    <div>
      <div class="section-bar">
        <h2>Your Payment & UPI Settings</h2>
        <span>@${activeUser.userId}</span>
      </div>
      <div class="line-block">
        <div class="field-group">
          <label for="settingsUpiInput">Your UPI ID (used for payment links & QR)</label>
          <input id="settingsUpiInput" type="text" value="${activeUser.upiId || ""}" placeholder="yourname@okaxis" />
        </div>
        <button type="button" class="btn btn-primary btn-sm" id="saveSettingsUpiBtn" style="width:auto;">Save UPI ID</button>
      </div>

      <div class="section-bar">
        <h2>Group Members</h2>
        <span>${state.members.length} active</span>
      </div>

      <div class="line-block">
        <div class="chips">
          ${state.members
            .map(
              (m) =>
                '<span class="chip ' +
                (m.id === activeUser.id ? "selected" : "") +
                '">' +
                m.name +
                " (@" +
                m.userId +
                ") \u00B7 " +
                presenceText(m) +
                (isAdmin && m.id !== activeUser.id
                  ? '<button type="button" class="btn-ghost" style="border:none; color:inherit; padding:0 2px; cursor:pointer;" data-rm-member="' +
                    m.id +
                    '">\u00D7</button>'
                  : "") +
                "</span>"
            )
            .join("")}
        </div>

        ${
          isAdmin
            ? `
              <div class="grid-2" style="margin-top:12px;">
                <input id="newMemberName" type="text" placeholder="Member name" />
                <button type="button" class="btn" id="addMemberBtn">Add Member</button>
              </div>
            `
            : ""
        }
      </div>

      ${!isAdmin ? '<div class="line-block"><button type="button" class="btn btn-primary" id="unlockAdminBtn">Verify PIN</button></div>' : ""}

      ${
        isAdmin
          ? `
            <div class="section-bar">
              <h2>Invite Codes</h2>
              <span>${state.inviteCodes.length} available</span>
            </div>
            <div class="line-block">
              <button type="button" class="btn btn-primary btn-sm" id="genInviteBtn" style="width:auto;">Generate Random Code</button>
              <div class="chips" style="margin-top:10px;">
                ${state.inviteCodes
                  .map(
                    (c) =>
                      '<span class="chip" style="font-family:monospace;">' +
                      c.code +
                      '<button type="button" class="btn-ghost" style="border:none; padding:0 4px; cursor:pointer;" data-copy-inv="' +
                      c.code +
                      '">Copy</button><button type="button" class="btn-ghost" style="border:none; padding:0 2px; cursor:pointer;" data-del-inv="' +
                      c.code +
                      '">\u00D7</button></span>'
                  )
                  .join("")}
              </div>
            </div>

            <div class="section-bar">
              <h2>Admin Security & Room Sync</h2>
              <span>${syncMode === "cloud" ? (lastSyncError ? "Sync Issue: " + lastSyncError : "Cloud Live") : "Local Only"}${lastSyncError ? " (" + lastSyncError + ")" : ""}</span>
            </div>
            <div class="line-block">
              <div class="action-row" style="margin-top:0; margin-bottom:12px;">
                <button type="button" class="btn btn-sm" id="changePinBtn">Change PIN</button>
                <button type="button" class="btn btn-ghost btn-sm" id="lockPinBtn">Lock Admin</button>
              </div>
              <div class="field-group">
                <label for="syncRoomInput">Room ID</label>
                <input id="syncRoomInput" type="text" value="${state.groupCode || "hostel-circle"}" />
              </div>
              <div class="grid-2">
                <div class="field-group">
                  <label for="syncApiKeyInput">API Key</label>
                  <input id="syncApiKeyInput" type="text" value="${savedCfg?.apiKey || ""}" />
                </div>
                <div class="field-group">
                  <label for="syncProjectIdInput">Project ID</label>
                  <input id="syncProjectIdInput" type="text" value="${savedCfg?.projectId || ""}" />
                </div>
              </div>
              <div class="action-row">
                <button type="button" class="btn btn-sm" id="saveSyncBtn">Save Sync</button>
                <button type="button" class="btn btn-ghost btn-sm" id="exportJsonBtn">Export JSON</button>
              </div>
            </div>
          `
          : ""
      }
    </div>
  `;
}

function bindAuthEvents() {
  document.querySelectorAll("[data-role-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.session.pendingRole = btn.dataset.roleMode;
      state.session.stage = "auth";
      saveLocalOnly();
      render();
    });
  });

  document.getElementById("sendOtpBtn")?.addEventListener("click", () => {
    const email = (document.getElementById("authEmailInput")?.value || "").trim().toLowerCase();
    const name = (document.getElementById("authNameInput")?.value || "").trim();
    if (!email || !email.includes("@")) {
      window.alert("Enter a valid email address.");
      return;
    }
    issuedOtpCode = generateSixDigitOtp();
    state.session.pendingEmail = email;
    state.session.pendingName = name;
    state.session.stage = "otp";
    saveLocalOnly();
    render();
  });

  document.getElementById("resendOtpBtn")?.addEventListener("click", () => {
    issuedOtpCode = generateSixDigitOtp();
    render();
  });

  document.getElementById("verifyOtpBtn")?.addEventListener("click", () => {
    const entered = (document.getElementById("otpInput")?.value || "").trim();
    if (!entered || entered !== issuedOtpCode) {
      window.alert("OTP does not match. Check the 6-digit code and try again.");
      return;
    }

    const email = state.session.pendingEmail;
    const existing = state.members.find((m) => (m.email || "").toLowerCase() === email);

    if (existing && existing.approved) {
      if (existing.role === "admin" && !verifyAdminPin("Enter 4-digit Admin PIN for " + ADMIN_EMAIL + ":")) {
        return;
      }
      state.session.loggedIn = true;
      state.session.userId = existing.id;
      state.session.role = existing.role || "member";
      state.session.stage = existing.userId ? "auth" : "username";
      localDraft = loadUserDraft(existing.id, state.members);
      saveLocalOnly();
      render();
    } else {
      state.session.stage = "invite";
      saveLocalOnly();
      render();
    }
  });

  document.getElementById("submitInviteBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("submitInviteBtn");
    const rawCode = (document.getElementById("inviteCodeInput")?.value || "").trim().toUpperCase();
    if (!rawCode) {
      window.alert("Enter an invite code.");
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Joining...";
    }

    try {
      if (cloudDocRef && syncMode === "cloud") {
        try {
          const snap = await getDoc(cloudDocRef);
          if (snap.exists()) {
            const remote = snap.data() || {};
            if (Array.isArray(remote.inviteCodes)) {
              state.inviteCodes = mergeInviteCodes(state.inviteCodes, remote.inviteCodes);
            }
            if (Array.isArray(remote.members) && remote.members.length) {
              state.members = enforceAdminEmail(mergeById(state.members, remote.members, "id"));
            }
            if (Array.isArray(remote.debts)) {
              state.debts = mergeById(state.debts, remote.debts, "id");
            }
          }
        } catch (err) {
          lastSyncError = err?.code || err?.message || "Cloud read issue";
        }
      }

      const idx = state.inviteCodes.findIndex(
        (c) => String(typeof c === "string" ? c : c?.code || "").trim().toUpperCase() === rawCode
      );

      const allowedFallback = rawCode === "UDHAR2026" || rawCode === String(state.groupCode || "").toUpperCase();

      if (idx === -1 && !allowedFallback) {
        window.alert("Invalid invite code.");
        return;
      }

      if (idx !== -1) {
        state.inviteCodes.splice(idx, 1);
      }

      const email = state.session.pendingEmail || "";
      const defaultName = state.session.pendingName || (email ? email.split("@")[0] : "Member");
      const newId = "u_" + Date.now().toString(36);

      state.members.push({
        id: newId,
        userId: "",
        name: defaultName,
        email,
        role: "member",
        approved: true,
        upiId: "",
        avatarDataUrl: "",
        updatedAt: Date.now(),
      });

      state.session.userId = newId;
      state.session.role = "member";
      state.session.pendingName = defaultName;
      state.session.stage = "username";
      localDraft = loadUserDraft(newId, state.members);
      saveState();
      render();
    } finally {
      const b = document.getElementById("submitInviteBtn");
      if (b) {
        b.disabled = false;
        b.textContent = "Join Group";
      }
    }
  });

  document.getElementById("completeAccountBtn")?.addEventListener("click", () => {
    const fullName = (document.getElementById("setupNameInput")?.value || "").trim();
    const handle = normalizeUserId(document.getElementById("setupHandleInput")?.value || "");

    if (!fullName) {
      window.alert("Enter your name.");
      return;
    }
    if (handle.length < 3) {
      window.alert("@userId must be at least 3 characters.");
      return;
    }
    if (isUserIdTaken(handle, state.session.userId)) {
      window.alert("@" + handle + " is already taken. Choose another @userId.");
      return;
    }

    state.members = state.members.map((m) => (m.id === state.session.userId ? { ...m, name: fullName, userId: handle } : m));
    state.session.loggedIn = true;
    state.session.stage = "auth";
    touchPresence();
    saveState();
    render();
  });

  document.getElementById("adminSignInBtn")?.addEventListener("click", () => {
    const email = (document.getElementById("adminEmailInput")?.value || "").trim().toLowerCase();
    const pin = (document.getElementById("adminPinInput")?.value || "").trim();
    if (email !== ADMIN_EMAIL) {
      window.alert("Access denied. Only " + ADMIN_EMAIL + " is authorized as Admin.");
      return;
    }
    if (pin !== getAdminPin()) {
      window.alert("Incorrect Admin PIN.");
      return;
    }
    sessionStorage.setItem(ADMIN_UNLOCK_KEY, "1");
    state.members = enforceAdminEmail(state.members);
    const adminMember = state.members.find((m) => m.role === "admin");

    state.session = {
      loggedIn: true,
      userId: adminMember.id,
      role: "admin",
      stage: "auth",
      pendingEmail: "",
      pendingName: "",
      pendingAvatarUrl: "",
      pendingRole: "admin",
    };
    localDraft = loadUserDraft(adminMember.id, state.members);
    touchPresence();
    saveState();
    render();
  });

  document.getElementById("backToLoginBtn")?.addEventListener("click", () => {
    state.session.stage = "auth";
    saveLocalOnly();
    render();
  });
}

function bindMainEvents(activeUser, isAdmin) {
  const appRoot = document.getElementById("app");
  if (!appRoot) return;

  if (appRoot._udharClickHandler) {
    appRoot.removeEventListener("click", appRoot._udharClickHandler);
  }
  if (appRoot._udharChangeHandler) {
    appRoot.removeEventListener("change", appRoot._udharChangeHandler);
  }
  if (appRoot._udharInputHandler) {
    appRoot.removeEventListener("input", appRoot._udharInputHandler);
  }

  const closeMenu = () => {
    if (!menuOpen) return;
    menuOpen = false;
    document.getElementById("navDrawer")?.classList.remove("open");
    document.getElementById("drawerBackdrop")?.classList.remove("open");
    const hb = document.getElementById("hamburgerBtn");
    if (hb) {
      hb.setAttribute("aria-expanded", "false");
      hb.textContent = "\u2630";
    }
  };

  appRoot._udharClickHandler = (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    if (target.closest("#hamburgerBtn")) {
      e.preventDefault();
      menuOpen = !menuOpen;
      render();
      return;
    }

    if (target.closest("#closeDrawerBtn") || target.closest("#drawerBackdrop")) {
      e.preventDefault();
      closeMenu();
      render();
      return;
    }

    if (target.closest("#homeBrandBtn")) {
      e.preventDefault();
      menuOpen = false;
      state.activeTab = "split";
      saveLocalOnly();
      window.scrollTo({ top: 0, behavior: "instant" });
      render();
      return;
    }

    const navEl = target.closest("[data-nav]");
    if (navEl) {
      e.preventDefault();
      const nextTab = navEl.getAttribute("data-nav");
      if (nextTab) {
        menuOpen = false;
        state.activeTab = nextTab;
        saveLocalOnly();
        window.scrollTo({ top: 0, behavior: "instant" });
        render();
      }
      return;
    }

    if (target.closest("#headerLogoutBtn") || target.closest("#signOutBtn")) {
      e.preventDefault();
      if (activeUser.role === "admin") {
        sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
      }
      menuOpen = false;
      state.session = { ...defaultState.session, stage: "auth" };
      saveLocalOnly();
      render();
      return;
    }

    if (target.closest("#dismissNoticeBtn")) {
      subtleAlertText = "";
      render();
      return;
    }

    const presetBtn = target.closest("[data-preset-title]");
    if (presetBtn) {
      localDraft.title = presetBtn.getAttribute("data-preset-title") || "";
      saveUserDraft();
      render();
      return;
    }

    const qtyBtn = target.closest("[data-enable-qty]");
    if (qtyBtn) {
      const idx = Number(qtyBtn.getAttribute("data-enable-qty"));
      if (localDraft.items[idx]) {
        localDraft.items[idx].showQty = true;
        saveUserDraft();
        render();
      }
      return;
    }

    const allBtn = target.closest("[data-toggle-all]");
    if (allBtn) {
      const idx = Number(allBtn.getAttribute("data-toggle-all"));
      const item = localDraft.items[idx];
      if (item) {
        const cur = getItemSharesMap(item, state.members);
        const allOne =
          state.members.length > 0 &&
          state.members.every((m) => (cur[m.id] || 0) === 1);
        item.participants = allOne
          ? {}
          : Object.fromEntries(state.members.map((m) => [m.id, 1]));
        saveUserDraft();
        render();
      }
      return;
    }

    const pChip = target.closest("[data-toggle-p]");
    if (pChip) {
      const raw = pChip.getAttribute("data-toggle-p") || "";
      const [idxStr, mid] = raw.split(":");
      const idx = Number(idxStr);
      const item = localDraft.items[idx];
      if (item && mid) {
        const cur = getItemSharesMap(item, state.members);
        const nextCount = ((cur[mid] || 0) + 1) % 6; // 0 -> 1x -> 2x -> 3x -> 4x -> 5x -> 0
        if (nextCount === 0) {
          delete cur[mid];
        } else {
          cur[mid] = nextCount;
        }
        item.participants = cur;
        saveUserDraft();
        render();
      }
      return;
    }

    const resetPBtn = target.closest("[data-reset-p]");
    if (resetPBtn) {
      const idx = Number(resetPBtn.getAttribute("data-reset-p"));
      if (localDraft.items[idx]) {
        localDraft.items[idx].participants = {};
        saveUserDraft();
        render();
      }
      return;
    }

    const rmItemBtn = target.closest("[data-rm-item]");
    if (rmItemBtn) {
      const idx = Number(rmItemBtn.getAttribute("data-rm-item"));
      if (localDraft.items.length > 1) {
        localDraft.items.splice(idx, 1);
        saveUserDraft();
        render();
      }
      return;
    }

    if (target.closest("#addItemBtn")) {
      localDraft.items.push({
        id: "i_" + Date.now(),
        name: "",
        qty: 1,
        price: 0,
        showQty: false,
        participants: Object.fromEntries(state.members.map((m) => [m.id, 1])),
      });
      saveUserDraft();
      render();
      return;
    }

    if (target.closest("#saveSplitBtn")) {
      createDebts();
      return;
    }

    const cashBtn = target.closest("[data-req-cash]");
    if (cashBtn) {
      requestCashPayment(cashBtn.getAttribute("data-req-cash"));
      return;
    }

    const settleBtn = target.closest("[data-settle-debt]");
    if (settleBtn) {
      settleDebt(settleBtn.getAttribute("data-settle-debt"));
      return;
    }

    const delDebtBtn = target.closest("[data-del-debt]");
    if (delDebtBtn) {
      deleteDebt(delDebtBtn.getAttribute("data-del-debt"));
      return;
    }

    const copyUpiBtn = target.closest("[data-copy-upi]");
    if (copyUpiBtn) {
      const upiVal = copyUpiBtn.getAttribute("data-copy-upi") || "";
      if (upiVal && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(upiVal).catch(() => {});
      }
      window.alert("UPI ID: " + upiVal);
      return;
    }

    if (target.closest("#clearAvatarBtn")) {
      activeUser.avatarDataUrl = "";
      activeUser.avatarUrl = "";
      persistAndSync("Removed profile photo");
      return;
    }

    if (target.closest("#saveProfileBtn")) {
      const nameVal = (document.getElementById("profileNameInput")?.value || "").trim();
      const handleVal = sanitizeHandle(document.getElementById("profileUserIdInput")?.value || "");
      const upiVal = (document.getElementById("profileUpiInput")?.value || "").trim();
      if (!nameVal) {
        window.alert("Display name cannot be empty.");
        return;
      }
      activeUser.name = nameVal;
      if (handleVal) {
        const taken = state.members.some((m) => m.id !== activeUser.id && m.userId === handleVal);
        if (taken) {
          window.alert("@" + handleVal + " is already taken.");
          return;
        }
        activeUser.userId = handleVal;
      }
      activeUser.upiId = upiVal;
      persistAndSync("Updated profile & UPI ID");
      return;
    }

    if (target.closest("#saveSettingsUpiBtn")) {
      const upiVal = (document.getElementById("settingsUpiInput")?.value || "").trim();
      activeUser.upiId = upiVal;
      persistAndSync("Saved UPI ID (" + (upiVal || "cleared") + ")");
      return;
    }

    if (target.closest("#addMemberBtn") && isAdmin) {
      const inp = document.getElementById("newMemberName");
      const rawName = (inp?.value || "").trim();
      if (!rawName) return;
      const baseHandle = sanitizeHandle(rawName) || "member";
      let handle = baseHandle;
      let n = 2;
      while (state.members.some((m) => m.userId === handle)) {
        handle = baseHandle + n++;
      }
      state.members.push({
        id: "u_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 5),
        userId: handle,
        name: rawName,
        email: "",
        role: "member",
        approved: true,
        upiId: "",
        avatarDataUrl: "",
        updatedAt: Date.now(),
      });
      if (inp) inp.value = "";
      persistAndSync("Added " + rawName);
      return;
    }

    const rmMemBtn = target.closest("[data-rm-member]");
    if (rmMemBtn && isAdmin) {
      const mid = rmMemBtn.getAttribute("data-rm-member");
      if (mid && mid !== activeUser.id) {
        state.members = state.members.filter((m) => m.id !== mid);
        persistAndSync("Removed member");
      }
      return;
    }

    if (target.closest("#unlockAdminBtn")) {
      if (verifyAdminPin("Enter 4-digit Admin PIN:")) {
        render();
      }
      return;
    }

    if (target.closest("#genInviteBtn") && isAdmin) {
      const newInv = { code: generateInviteCode(), createdAt: Date.now() };
      state.inviteCodes.unshift(newInv);
      persistAndSync("Generated invite code " + newInv.code);
      return;
    }

    const copyInvBtn = target.closest("[data-copy-inv]");
    if (copyInvBtn) {
      const codeVal = copyInvBtn.getAttribute("data-copy-inv") || "";
      if (codeVal && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(codeVal).catch(() => {});
      }
      window.alert("Invite code: " + codeVal);
      return;
    }

    const delInvBtn = target.closest("[data-del-inv]");
    if (delInvBtn && isAdmin) {
      const codeVal = delInvBtn.getAttribute("data-del-inv");
      state.inviteCodes = state.inviteCodes.filter((c) => c.code !== codeVal);
      persistAndSync("Removed invite code");
      return;
    }

    if (target.closest("#changePinBtn") && isAdmin) {
      const nextPin = window.prompt("Enter new 4-digit Admin PIN:", getAdminPin());
      if (nextPin && /^\d{4}$/.test(nextPin.trim())) {
        setAdminPin(nextPin.trim());
        persistAndSync("Updated Admin PIN");
      } else if (nextPin !== null) {
        window.alert("PIN must be exactly 4 digits.");
      }
      return;
    }

    if (target.closest("#lockAdminBtn")) {
      sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
      render();
      return;
    }

    if (target.closest("#saveSyncBtn") && isAdmin) {
      const roomVal = (document.getElementById("syncRoomInput")?.value || "").trim() || "hostel-circle";
      const apiVal = (document.getElementById("syncApiKeyInput")?.value || "").trim();
      const projVal = (document.getElementById("syncProjectIdInput")?.value || "").trim();
      state.groupCode = roomVal;
      localStorage.setItem(
        SYNC_CFG_KEY,
        JSON.stringify({ ...EMBEDDED_FIREBASE_CONFIG, apiKey: apiVal, projectId: projVal })
      );
      saveLocalOnly();
      initCloudSync();
      render();
      return;
    }

    if (target.closest("#exportJsonBtn")) {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "udhar-backup.json";
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  appRoot._udharInputHandler = (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    if (target.id === "billTitle") {
      localDraft.title = target.value;
      saveUserDraft();
      return;
    }
    if (target.id === "billDue") {
      localDraft.dueDate = target.value;
      saveUserDraft();
      return;
    }
    if (target.hasAttribute("data-item-name")) {
      const idx = Number(target.getAttribute("data-item-name"));
      if (localDraft.items[idx]) {
        localDraft.items[idx].name = target.value;
        saveUserDraft();
      }
      return;
    }
    if (target.hasAttribute("data-item-qty")) {
      const idx = Number(target.getAttribute("data-item-qty"));
      if (localDraft.items[idx]) {
        localDraft.items[idx].qty = Math.max(1, Number(target.value) || 1);
        saveUserDraft();
      }
      return;
    }
    if (target.hasAttribute("data-item-price")) {
      const idx = Number(target.getAttribute("data-item-price"));
      if (localDraft.items[idx]) {
        localDraft.items[idx].price = Math.max(0, Number(target.value) || 0);
        saveUserDraft();
      }
    }
  };

  appRoot._udharChangeHandler = async (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;

    if (target.id === "billPayer") {
      localDraft.payerId = target.value;
      saveUserDraft();
      render();
      return;
    }

    if (target.id === "profileAvatarInput" && target.files && target.files[0]) {
      try {
        activeUser.avatarDataUrl = await compressImage(target.files[0], 260);
        persistAndSync("Updated profile photo");
      } catch {
        const reader = new FileReader();
        reader.onload = () => {
          activeUser.avatarDataUrl = String(reader.result || "");
          persistAndSync("Updated profile photo");
        };
        reader.readAsDataURL(target.files[0]);
      }
      return;
    }

    if (target.hasAttribute("data-upload-qr") && target.files && target.files[0]) {
      const debtId = target.getAttribute("data-upload-qr");
      const reader = new FileReader();
      reader.onload = () => {
        const d = state.debts.find((x) => x.id === debtId);
        if (d) {
          d.fixedQrDataUrl = String(reader.result || "");
          persistAndSync("Uploaded payment QR");
        }
      };
      reader.readAsDataURL(target.files[0]);
    }
  };

  appRoot.addEventListener("click", appRoot._udharClickHandler);
  appRoot.addEventListener("input", appRoot._udharInputHandler);
  appRoot.addEventListener("change", appRoot._udharChangeHandler);
}

initCloudSync();
render();
