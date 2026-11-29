import QRCode from "qrcode";
import "./style.css";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";

const STORAGE_KEY = "udhar_ledger_v8";
const ADMIN_EMAIL = "vatsalgame28@gmail.com";
const DRAFT_PREFIX = "udhar_draft_v8_";
const SYNC_CFG_KEY = "udhar_firebase_cfg_v1";
const ADMIN_PIN_HASH_KEY = "udhar_admin_pin_hash_v2";
let adminUnlockedInMemory = false;
let adminPinAttempts = 0;
let adminLockUntil = 0;

const EMBEDDED_FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "",
  authDomain: "udhar-app-9c23e.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "",
  appId: "1:750033284553:web:27634be5d0452cb7dccc18",
};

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
        participants: members.map((m) => m.id),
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
let cloudDocRef = null;
let cloudDb = null;
let firebaseAuth = null;
const EMAIL_LINK_STORAGE_KEY = "udhar_email_for_signin_v1";
let syncMode = "local";
let unsubscribeCloud = null;
let presenceTimer = null;
let menuOpen = false;
let captchaChallenge = makeCaptchaChallenge();

function makeCaptchaChallenge() {
  const a = Math.floor(2 + Math.random() * 8);
  const b = Math.floor(1 + Math.random() * 8);
  const useSub = Math.random() < 0.5;
  const left = useSub ? Math.max(a, b) : a;
  const right = useSub ? Math.min(a, b) : b;
  return {
    prompt: `${left} ${useSub ? "-" : "+"} ${right} = ?`,
    answer: String(useSub ? left - right : left + right),
  };
}

function isCaptchaValid(inputId = "captchaAnswerInput") {
  const raw = (document.getElementById(inputId)?.value || "").trim();
  return raw !== "" && raw === captchaChallenge.answer;
}
let authChecking = false;
let subtleAlertText = "";
let subtleAlertTimer = null;
const qrCache = new Map();

function enforceAdminEmail(members) {
  let hasAdmin = false;
  const updated = members.map((m) => {
    const isTarget =
      m.id === "u_vatsal" || (m.email || "").toLowerCase().trim() === ADMIN_EMAIL;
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
        Array.isArray(parsed.members) && parsed.members.length
          ? parsed.members
          : structuredClone(defaultMembers)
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
  localStorage.setItem(
    DRAFT_PREFIX + (state.session.userId || "guest"),
    JSON.stringify(localDraft)
  );
}

function saveLocalOnly() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function saveState() {
  saveLocalOnly();
  if (cloudDocRef && syncMode === "cloud") {
    setDoc(
      cloudDocRef,
      {
        groupCode: state.groupCode,
        inviteCodes: state.inviteCodes,
        members: state.members,
        debts: state.debts,
        updatedAt: Date.now(),
      },
      { merge: true }
    ).catch(() => {});
  }
}

function persistAndSync(noticeMsg = "") {
  saveState();
  if (noticeMsg) triggerSubtleSplitNotice(noticeMsg);
  render();
}

function normalizeUserId(raw) {
  return String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9._]/g, "");
}

const sanitizeHandle = normalizeUserId;

function isUserIdTaken(candidate, excludeId = "") {
  const clean = normalizeUserId(candidate);
  if (!clean) return true;
  return state.members.some(
    (m) => m.id !== excludeId && normalizeUserId(m.userId) === clean
  );
}

async function hashPin(pin) {
  const data = new TextEncoder().encode("udhar-salt-v2:" + ADMIN_EMAIL + ":" + String(pin || "").trim());
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function getStoredAdminPinHash() {
  if (cloudDb) {
    try {
      const snap = await getDoc(doc(cloudDb, "udhar_security", "admin"));
      if (snap.exists() && snap.data()?.pinHash) {
        localStorage.setItem(ADMIN_PIN_HASH_KEY, snap.data().pinHash);
        return snap.data().pinHash;
      }
    } catch {}
  }
  return localStorage.getItem(ADMIN_PIN_HASH_KEY) || "";
}

async function setStoredAdminPinHash(hash) {
  localStorage.setItem(ADMIN_PIN_HASH_KEY, hash);
  if (cloudDb) {
    try {
      await setDoc(
        doc(cloudDb, "udhar_security", "admin"),
        { pinHash: hash, adminEmail: ADMIN_EMAIL, updatedAt: Date.now() },
        { merge: true }
      );
    } catch {}
  }
}

function isVerifiedAdminSession() {
  if (!firebaseAuth || !firebaseAuth.currentUser) return false;
  const authEmail = normalizeEmail(firebaseAuth.currentUser.email);
  return authEmail === ADMIN_EMAIL && firebaseAuth.currentUser.emailVerified === true;
}

function isAdminUnlocked() {
  return adminUnlockedInMemory === true && isVerifiedAdminSession();
}

async function verifyAdminPin(promptText = "Enter your 6-digit Admin Security PIN:") {
  if (!isVerifiedAdminSession()) {
    window.alert("Access denied. Sign in with Google (" + ADMIN_EMAIL + ") first.");
    return false;
  }
  if (isAdminUnlocked()) return true;

  if (Date.now() < adminLockUntil) {
    const secs = Math.ceil((adminLockUntil - Date.now()) / 1000);
    window.alert("Too many failed attempts. Locked for " + secs + "s.");
    return false;
  }

  const existingHash = await getStoredAdminPinHash();
  if (!existingHash) {
    const setupPin = window.prompt("First-time Admin Setup: Create a strong 6-digit Admin PIN:");
    if (!setupPin || !/^\d{6}$/.test(setupPin.trim())) {
      window.alert("Admin PIN must be exactly 6 digits.");
      return false;
    }
    const confirmPin = window.prompt("Confirm your 6-digit Admin PIN:");
    if (confirmPin !== setupPin) {
      window.alert("PINs did not match.");
      return false;
    }
    const newHash = await hashPin(setupPin.trim());
    await setStoredAdminPinHash(newHash);
    adminUnlockedInMemory = true;
    adminPinAttempts = 0;
    return true;
  }

  const entered = window.prompt(promptText);
  if (entered === null) return false;
  const enteredHash = await hashPin(entered.trim());
  if (enteredHash === existingHash) {
    adminUnlockedInMemory = true;
    adminPinAttempts = 0;
    return true;
  }

  adminPinAttempts++;
  if (adminPinAttempts >= 3) {
    adminLockUntil = Date.now() + 5 * 60 * 1000;
    adminPinAttempts = 0;
    window.alert("3 wrong PIN attempts. Admin locked for 5 minutes.");
  } else {
    window.alert("Incorrect Admin PIN (" + (3 - adminPinAttempts) + " attempts left).");
  }
  return false;
}

function generateInviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function normalizeEmail(raw) {
  return String(raw || "").trim().toLowerCase();
}

function findMemberByEmailOrHandle(identifier) {
  const raw = String(identifier || "").trim();
  if (!raw) return null;
  if (raw.includes("@") && !raw.startsWith("@")) {
    const email = normalizeEmail(raw);
    return state.members.find((m) => normalizeEmail(m.email) === email) || null;
  }
  const handle = normalizeUserId(raw);
  if (!handle) return null;
  return state.members.find((m) => normalizeUserId(m.userId) === handle) || null;
}

async function syncCanonicalUserRecord(member) {
  if (!cloudDb || !member) return;
  const email = normalizeEmail(member.email);
  const handle = normalizeUserId(member.userId);
  const payload = {
    id: member.id,
    userId: handle,
    name: member.name || "Member",
    email,
    upiId: member.upiId || "",
    avatarDataUrl: member.avatarDataUrl || "",
    role: email === ADMIN_EMAIL ? "admin" : "member",
    updatedAt: Date.now(),
  };
  try {
    if (email) {
      await setDoc(doc(cloudDb, "udhar_users", email), payload, { merge: true });
    }
    if (handle) {
      await setDoc(doc(cloudDb, "udhar_handles", handle), { email, id: member.id, updatedAt: Date.now() }, { merge: true });
    }
  } catch {}
}

async function resolveCanonicalMemberFromCloud(identifier) {
  const localMatch = findMemberByEmailOrHandle(identifier);
  if (localMatch) return localMatch;
  if (!cloudDb) return null;

  const raw = String(identifier || "").trim();
  try {
    let email = "";
    if (raw.includes("@") && !raw.startsWith("@")) {
      email = normalizeEmail(raw);
    } else {
      const handle = normalizeUserId(raw);
      if (handle) {
        const hSnap = await getDoc(doc(cloudDb, "udhar_handles", handle));
        if (hSnap.exists()) email = normalizeEmail(hSnap.data().email);
      }
    }
    if (!email) return null;
    const uSnap = await getDoc(doc(cloudDb, "udhar_users", email));
    if (!uSnap.exists()) return null;
    const data = uSnap.data();
    const existingById = state.members.find((m) => m.id === data.id || normalizeEmail(m.email) === email);
    if (existingById) return existingById;

    const hydrated = {
      id: data.id || "u_" + Date.now().toString(36),
      userId: normalizeUserId(data.userId) || email.split("@")[0].replace(/[^a-z0-9._]/g, ""),
      name: data.name || email.split("@")[0],
      email,
      role: email === ADMIN_EMAIL ? "admin" : "member",
      approved: true,
      upiId: data.upiId || "",
      avatarDataUrl: data.avatarDataUrl || "",
    };
    state.members = enforceAdminEmail([...state.members, hydrated]);
    saveState();
    return state.members.find((m) => normalizeEmail(m.email) === email) || hydrated;
  } catch {
    return null;
  }
}

async function finalizeAuthenticatedMember(member, fallbackPhoto = "") {
  const email = normalizeEmail(member.email);
  const isTargetAdmin = email === ADMIN_EMAIL;
  if (isTargetAdmin && !(await verifyAdminPin("Enter 6-digit Admin PIN for " + ADMIN_EMAIL + ":"))) {
    return false;
  }
  state.members = enforceAdminEmail(
    state.members.map((m) =>
      m.id === member.id
        ? {
            ...m,
            email: email || m.email,
            avatarDataUrl: m.avatarDataUrl || fallbackPhoto || "",
            approved: true,
          }
        : m
    )
  );
  const syncedMember = state.members.find((m) => m.id === member.id) || member;
  state.session = {
    loggedIn: true,
    userId: syncedMember.id,
    role: syncedMember.role || "member",
    stage: syncedMember.userId ? "auth" : "username",
    pendingEmail: email,
    pendingName: syncedMember.name || "",
    pendingRole: syncedMember.role || "member",
  };
  localDraft = loadUserDraft(syncedMember.id, state.members);
  touchPresence();
  saveState();
  syncCanonicalUserRecord(syncedMember);
  render();
  return true;
}

async function handleGoogleUserProfile(gUser) {
  const email = normalizeEmail(gUser?.email);
  if (!email) return;
  const displayName = (gUser?.displayName || email.split("@")[0]).trim();
  const photoURL = gUser?.photoURL || "";

  let member = await resolveCanonicalMemberFromCloud(email);
  if (member) {
    await finalizeAuthenticatedMember(member, photoURL);
    return;
  }

  // Admin email auto-provisions; new members either join if inviteCodes empty or enter invite code
  if (email === ADMIN_EMAIL) {
    state.members = enforceAdminEmail(state.members);
    const adminMember = state.members.find((m) => normalizeEmail(m.email) === ADMIN_EMAIL);
    await finalizeAuthenticatedMember(adminMember, photoURL);
    return;
  }

  state.session.pendingEmail = email;
  state.session.pendingName = displayName;
  state.session.pendingRole = "member";
  state.session.stage = "invite";
  saveLocalOnly();
  render();
}

function getSavedFirebaseConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.apiKey && parsed.projectId) {
        return {
          ...EMBEDDED_FIREBASE_CONFIG,
          ...parsed,
          authDomain:
            parsed.authDomain ||
            EMBEDDED_FIREBASE_CONFIG.authDomain ||
            parsed.projectId + ".firebaseapp.com",
        };
      }
    }
  } catch {}
  if (EMBEDDED_FIREBASE_CONFIG && EMBEDDED_FIREBASE_CONFIG.apiKey && EMBEDDED_FIREBASE_CONFIG.projectId) {
    return {
      ...EMBEDDED_FIREBASE_CONFIG,
      authDomain:
        EMBEDDED_FIREBASE_CONFIG.authDomain ||
        EMBEDDED_FIREBASE_CONFIG.projectId + ".firebaseapp.com",
    };
  }
  return null;
}

function connectCloudIfConfigured() {
  if (unsubscribeCloud) {
    unsubscribeCloud();
    unsubscribeCloud = null;
  }
  const cfg = getSavedFirebaseConfig();
  if (!cfg?.apiKey || !cfg?.projectId) {
    cloudDocRef = null;
    syncMode = "local";
    return Promise.resolve();
  }

  try {
    const app = initializeApp(cfg, "udhar-core-" + cfg.projectId);
    const db = getFirestore(app);
    cloudDb = db;
    firebaseAuth = getAuth(app);

    const codeSlug =
      (state.groupCode || "hostel-circle")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-_]/g, "-") || "hostel-circle";
    cloudDocRef = doc(db, "udhar_groups", codeSlug);
    syncMode = "cloud";

    unsubscribeCloud = onSnapshot(cloudDocRef, (snap) => {
      if (snap.exists()) {
        const remote = snap.data();
        const nextMembers = enforceAdminEmail(
          Array.isArray(remote.members) && remote.members.length
            ? remote.members
            : state.members
        );
        const sessionValid =
          !state.session.loggedIn ||
          nextMembers.some((m) => m.id === state.session.userId);
        state = {
          ...state,
          session: sessionValid ? state.session : { ...defaultState.session },
          inviteCodes: Array.isArray(remote.inviteCodes)
            ? remote.inviteCodes
            : state.inviteCodes,
          members: nextMembers,
          debts: Array.isArray(remote.debts) ? remote.debts : state.debts,
        };
        saveLocalOnly();
        if (!authChecking) render();
      } else {
        saveState();
      }
    });

    // Enforce real Firebase Auth token: if localStorage claims loggedIn without a matching verified Firebase user, revoke local session
    onAuthStateChanged(firebaseAuth, async (user) => {
      if (!user || !user.emailVerified) {
        if (state.session.loggedIn) {
          adminUnlockedInMemory = false;
          state.session = { ...defaultState.session, stage: "auth" };
          saveLocalOnly();
          render();
        }
        return;
      }
      const authedEmail = normalizeEmail(user.email);
      const currentMember = state.members.find((m) => m.id === state.session.userId);
      if (state.session.loggedIn && currentMember && normalizeEmail(currentMember.email) !== authedEmail) {
        adminUnlockedInMemory = false;
        state.session = { ...defaultState.session, stage: "auth" };
        saveLocalOnly();
        render();
        return;
      }
      if (!state.session.loggedIn && state.session.stage === "auth") {
        await handleGoogleUserProfile(user);
      }
    });

    authChecking = true;
    return (async () => {
      if (isSignInWithEmailLink(firebaseAuth, window.location.href)) {
          let savedEmail = localStorage.getItem(EMAIL_LINK_STORAGE_KEY) || "";
          if (!savedEmail) {
            savedEmail = window.prompt("Confirm your email address to complete sign-in:") || "";
          }
          if (savedEmail) {
            const linkRes = await signInWithEmailLink(
              firebaseAuth,
              normalizeEmail(savedEmail),
              window.location.href
            );
            localStorage.removeItem(EMAIL_LINK_STORAGE_KEY);
            window.history.replaceState({}, document.title, window.location.pathname);
            if (linkRes?.user) await handleGoogleUserProfile(linkRes.user);
          }
        }
      })
      .catch((err) => {
        console.warn("Redirect auth check:", err?.code || err?.message);
      })
      .finally(() => {
        authChecking = false;
        render();
      });
  } catch {
    cloudDocRef = null;
    syncMode = "local";
    authChecking = false;
    return Promise.resolve();
  }
}

const initCloudSync = connectCloudIfConfigured;

function touchPresence() {
  if (!state.session.loggedIn || !state.session.userId) return;
  const now = Date.now();
  state.members = state.members.map((m) =>
    m.id === state.session.userId ? { ...m, lastSeen: now } : m
  );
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

function buildUpiLink(debt) {
  const pa = getMemberUpi(debt.payerId);
  if (!pa) return "";
  const pn = encodeURIComponent(getMemberName(debt.payerId));
  const tn = encodeURIComponent("Udhar: " + (debt.title || "Bill"));
  const am = Number(debt.amount || 0).toFixed(2);
  return (
    "upi://pay?pa=" +
    encodeURIComponent(pa) +
    "&pn=" +
    pn +
    "&am=" +
    am +
    "&cu=INR&tn=" +
    tn
  );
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

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function round2(n) {
  return Math.round(n * 100) / 100;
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
    const list = item.participants || [];
    if (lineTotal <= 0 || !list.length) continue;
    const share = round2(lineTotal / list.length);
    const label = (item.name || "").trim() || "Item";
    for (const uid of list) {
      if (!(uid in totals)) continue;
      totals[uid] = round2(totals[uid] + share);
      breakdowns[uid].push(label + " (\u20B9" + share + ")");
    }
  }
  return { totals, breakdowns };
}

function computeUserInsights(userId) {
  const paidWholeTotal = round2(
    state.debts
      .filter((d) => d.payerId === userId)
      .reduce((sum, d) => sum + (Number(d.amount) || 0), 0)
  );
  const receivedFromOthers = round2(
    state.debts
      .filter((d) => d.payerId === userId && d.status === "settled")
      .reduce((sum, d) => sum + (Number(d.amount) || 0), 0)
  );
  const awaitingFromOthers = round2(
    state.debts
      .filter((d) => d.payerId === userId && d.status !== "settled")
      .reduce((sum, d) => sum + (Number(d.amount) || 0), 0)
  );
  const currentDebt = round2(
    state.debts
      .filter((d) => d.debtorId === userId && d.status !== "settled")
      .reduce((sum, d) => sum + (Number(d.amount) || 0), 0)
  );
  return { paidWholeTotal, receivedFromOthers, awaitingFromOthers, currentDebt };
}

function triggerSubtleSplitNotice(message) {
  subtleAlertText = message;
  if (subtleAlertTimer) clearTimeout(subtleAlertTimer);
  subtleAlertTimer = setTimeout(() => {
    subtleAlertText = "";
    render();
  }, 5000);

  if (
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "granted"
  ) {
    try {
      new Notification("Udhar", { body: message, silent: true });
    } catch {}
  }
}

function createDebts() {
  const { title, payerId, dueDate, items } = localDraft;
  const cleanPayerId = state.members.some((m) => m.id === payerId)
    ? payerId
    : state.session.userId || state.members[0]?.id;
  if (!cleanPayerId) return;

  const { totals, breakdowns } = computeShares(items);
  const createdAt = new Date().toISOString().slice(0, 10);
  const safeDue = /^\d{4}-\d{2}-\d{2}$/.test(String(dueDate || "")) ? String(dueDate) : "";
  let created = 0;

  for (const m of state.members) {
    if (m.id === cleanPayerId) continue;
    const amt = round2(Number(totals[m.id]) || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    state.debts.unshift({
      id: "d_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      title: String(title || "").trim().slice(0, 80) || "Shared Bill",
      payerId: cleanPayerId,
      debtorId: m.id,
      amount: amt,
      itemsBreakdown: Array.isArray(breakdowns[m.id]) ? breakdowns[m.id].slice(0, 25) : [],
      dueDate: safeDue,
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
    "Split created: " +
      (String(title || "").trim().slice(0, 80) || "Shared Bill") +
      " (" +
      created +
      " share" +
      (created > 1 ? "s" : "") +
      ")"
  );
  localDraft = makeEmptyDraft(state.members);
  saveUserDraft();
  state.activeTab = "dues";
  saveState();
  render();
}

function requestCashPayment(debtId) {
  const actorId = state.session.userId;
  if (!actorId || !debtId) return;
  state.debts = state.debts.map((d) =>
    d.id === debtId && d.debtorId === actorId && d.status === "pending"
      ? { ...d, status: "cash_requested" }
      : d
  );
  persistAndSync("Cash payment requested");
}

function settleDebt(debtId) {
  const actorId = state.session.userId;
  const activeUser = state.members.find((m) => m.id === actorId);
  const canAdminSettle = activeUser?.role === "admin" && isAdminUnlocked();
  if (!actorId || !debtId) return;

  state.debts = state.debts.map((d) => {
    if (d.id !== debtId) return d;
    if (d.payerId !== actorId && !canAdminSettle) return d;
    return { ...d, status: "settled", settledAt: new Date().toISOString().slice(0, 10) };
  });
  persistAndSync("Marked settled");
}

function deleteDebt(debtId) {
  const actorId = state.session.userId;
  const activeUser = state.members.find((m) => m.id === actorId);
  const isAdmin = activeUser?.role === "admin" && isAdminUnlocked();
  if (!isAdmin || !debtId) return;
  state.debts = state.debts.filter((d) => d.id !== debtId);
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

function safeImageSrc(url) {
  const s = String(url || "").trim();
  if (s.startsWith("data:image/png;base64,") || s.startsWith("data:image/jpeg;base64,") || s.startsWith("data:image/webp;base64,")) {
    return s;
  }
  if (/^https:\/\//i.test(s)) return escapeHtml(s);
  return "";
}

function safeUpiHref(uri) {
  const s = String(uri || "").trim();
  return s.startsWith("upi://pay?") ? escapeHtml(s) : "";
}

function renderAvatar(member) {
  if (member?.avatarDataUrl) {
    const safeSrc = safeImageSrc(member.avatarDataUrl);
    if (safeSrc) return '<img class="avatar" src="' + safeSrc + '" alt="' + escapeHtml(member.name) + '" />';
  }
  const initial = (member?.name || "U").trim().charAt(0).toUpperCase();
  return '<span class="avatar">' + initial + "</span>";
}

function renderAuthContactBlock() {
  return `
    <div class="auth-contact-block">
      <div class="dev-credit">Developed by Vatsal Gavit</div>
      <div class="contact-links">
        <a href="https://github.com/NONSTOPPEBLE" target="_blank" rel="noopener">GitHub</a>
        <a href="https://www.linkedin.com/" target="_blank" rel="noopener">LinkedIn</a>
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

        <div class="auth-brand-hero">
          <div class="udhar-logo-badge" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 36 36" fill="none">
              <rect x="4" y="4" width="28" height="28" rx="8" stroke="#FFFFFF" stroke-width="2.4"/>
              <path d="M12 12H24M12 16.5H24M14 12C17.5 12 19.5 14 19.5 16.5C19.5 19 17.5 20.8 14 20.8H13L21.5 26" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
              <circle cx="26.5" cy="25.5" r="3" fill="#A7F3D0"/>
            </svg>
          </div>
          <h1 class="udhar-app-title">
            Udhar Ledger <span class="udhar-official-pill">Official</span>
          </h1>
          <p class="udhar-tagline">Smart Group Split &amp; Real-Time Dues Tracker</p>
        </div>

        <div class="auth-panel">
          <div class="auth-title">Check Your Inbox</div>
          <div class="auth-subtitle">We sent a cryptographic sign-in link to <b>${escapeHtml(s.pendingEmail)}</b>. Open the link in your email on this device to verify your account.</div>

          <div class="otp-note">
            Didn't receive it? Check Spam or resend the verification link.
            <button type="button" class="btn btn-ghost btn-sm" id="resendOtpBtn" style="margin-left:8px;">Resend Link</button>
          </div>

          <div style="margin-top:14px;">
            <button type="button" class="btn btn-ghost btn-sm" id="backToLoginBtn">Use Different Email</button>
          </div>

          ${renderAuthContactBlock()}
        </div>
      

                <div class="creator-spotlight">
          <div class="creator-label">Built by</div>
          <div class="creator-name-highlight">Vatsal Gavit</div>
          <div class="creator-socials" style="margin-top:0.65rem;">
            <a class="creator-chip" href="https://github.com/NONSTOPPEBLE" target="_blank" rel="noopener noreferrer">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56v-2.02c-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>
              <span>GitHub</span>
              <span class="handle-hl">@NONSTOPPEBLE</span>
            </a>
            <a class="creator-chip" href="https://instagram.com/vatsal.gavitt" target="_blank" rel="noopener noreferrer">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>
              <span>Instagram</span>
              <span class="handle-hl">@vatsal.gavitt</span>
            </a>
            <a class="creator-chip" href="https://www.linkedin.com/in/vatsal-gavit-787608274" target="_blank" rel="noopener noreferrer">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19ZM8.34 17.34V10.67H6.12V17.34H8.34ZM7.23 9.76C8.01 9.76 8.5 9.24 8.5 8.59C8.48 7.92 8.01 7.42 7.25 7.42C6.49 7.42 6 7.92 6 8.59C6 9.24 6.47 9.76 7.22 9.76H7.23ZM17.88 17.34V13.57C17.88 11.55 16.8 10.61 15.36 10.61C14.2 10.61 13.68 11.25 13.39 11.7V10.67H11.17C11.2 11.15 11.17 17.34 11.17 17.34H13.39V13.62C13.39 13.42 13.41 13.22 13.47 13.08C13.63 12.68 13.99 12.27 14.6 12.27C15.39 12.27 15.66 12.87 15.66 13.75V17.34H17.88Z"/></svg>
              <span>LinkedIn</span>
              <span class="handle-hl">Vatsal Gavit</span>
            </a>
          </div>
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
            <input id="inviteCodeInput" type="text" maxlength="12" placeholder="Enter invite code" style="text-transform:uppercase; letter-spacing:0.12em; font-weight:700;" />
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
            <input id="setupNameInput" type="text" value="${escapeHtml(s.pendingName || "")}" placeholder="Your name" />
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
        <div class="auth-subtitle">Sign in or create an account with email OTP verification.</div>

        <div class="mode-bar">
          <button type="button" class="mode-btn ${!isAdminTab ? "active" : ""}" data-role-mode="member">User Sign In / Sign Up</button>
          <button type="button" class="mode-btn ${isAdminTab ? "active" : ""}" data-role-mode="admin">Admin Sign In</button>
        </div>

        ${
          !isAdminTab
            ? `
              <button type="button" class="btn" id="googleSignInBtn" style="width:100%; margin-bottom:14px; border-color:var(--border-strong); font-weight:700;">
                <span style="color:#4285F4; font-weight:900;">G</span> Continue with Google
              </button>

              <div style="text-align:center; font-size:0.76rem; color:var(--text-muted); margin-bottom:12px;">
                or sign in with Email / @username
              </div>

              <div class="field-group">
                <label for="authEmailInput">Email Address or @username</label>
                <input id="authEmailInput" type="text" value="${escapeHtml(s.pendingEmail || "")}" placeholder="name@example.com or @username" />
              </div>

              <div class="field-group">
                <label for="authNameInput">Display Name (for new sign-up)</label>
                <input id="authNameInput" type="text" value="${s.pendingName || ""}" placeholder="Your name" />
              </div>

              
              <div class="field-group">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <label for="captchaAnswerInput">Human Check: <b>${escapeHtml(captchaChallenge.prompt)}</b></label>
                  <button type="button" class="btn btn-ghost btn-sm" id="refreshCaptchaBtn">Refresh</button>
                </div>
                <input id="captchaAnswerInput" type="text" inputmode="numeric" autocomplete="off" placeholder="Enter answer" />
              </div>

              <button type="button" class="btn btn-primary" id="sendOtpBtn">Continue with Email / OTP</button>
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

              
              <div class="field-group">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
                  <label for="captchaAnswerInput">Human Check: <b>${escapeHtml(captchaChallenge.prompt)}</b></label>
                  <button type="button" class="btn btn-ghost btn-sm" id="refreshCaptchaBtn">Refresh</button>
                </div>
                <input id="captchaAnswerInput" type="text" inputmode="numeric" autocomplete="off" placeholder="Enter answer" />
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
  const myOwe = openDebts
    .filter((d) => d.debtorId === activeUser.id)
    .reduce((sum, d) => sum + d.amount, 0);
  const owedToMe = openDebts
    .filter((d) => d.payerId === activeUser.id)
    .reduce((sum, d) => sum + d.amount, 0);

  root.innerHTML = `
    <header class="app-header">
      <div class="app-header-inner">
        <div class="brand-mark" id="homeBrandBtn">
          <span class="brand-glyph">U</span>
          <div>
            <div class="brand-name">Udhar</div>
            <div class="brand-meta">@${escapeHtml(activeUser.userId)}</div>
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
        <div>
          <div style="font-weight:700;">${escapeHtml(activeUser.name)}</div>
          <div style="font-size:0.78rem; color:var(--text-muted);">@${escapeHtml(activeUser.userId)}</div>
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
      ${
        subtleAlertText
          ? '<div class="subtle-notice"><span>' +
            subtleAlertText +
            '</span><button type="button" class="btn btn-ghost btn-sm" id="dismissNoticeBtn">\u2715</button></div>'
          : ""
      }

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
        ${presets
          .map(
            (p) =>
              '<button type="button" class="preset-pill ' +
              (localDraft.title === p ? "active" : "") +
              '" data-preset-title="' +
              p +
              '">' +
              p +
              "</button>"
          )
          .join("")}
      </div>

      <div class="grid-2" style="margin-bottom:8px;">
        <div class="field-group">
          <label for="billTitle">Bill Title</label>
          <input id="billTitle" type="text" value="${localDraft.title || ""}" placeholder="What was this for?" />
        </div>
        <div class="field-group">
          <label for="billPayer">Paid By</label>
          <select id="billPayer">
            ${state.members
              .map(
                (m) =>
                  '<option value="' +
                  m.id +
                  '" ' +
                  (m.id === localDraft.payerId ? "selected" : "") +
                  ">" +
                  m.name +
                  "</option>"
              )
              .join("")}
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
          const perHead = item.participants.length
            ? round2(lineTotal / item.participants.length)
            : 0;
          const allPicked = item.participants.length === state.members.length;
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
                <button type="button" class="chip ${allPicked ? "selected" : ""}" data-toggle-all="${idx}">Everyone</button>
                ${state.members
                  .map((m) => {
                    const on = item.participants.includes(m.id);
                    return (
                      '<span class="chip ' +
                      (on ? "selected" : "") +
                      '" data-toggle-p="' +
                      idx +
                      ":" +
                      m.id +
                      '">' +
                      m.name +
                      "</span>"
                    );
                  })
                  .join("")}
              </div>

              <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.82rem; color:var(--text-secondary);">
                <span><b>\u20B9${lineTotal}</b> total \u00B7 <b>\u20B9${perHead}</b>/head</span>
                <div style="display:flex; gap:6px;">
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
                ? '<div class="split-bar-seg" style="width:' +
                    pct +
                    "%; background:" +
                    segColors[i % segColors.length] +
                    ';"></div>'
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

  const totalVisible = round2(
    debtsToShow.reduce((s, d) => s + (Number(d.amount) || 0), 0)
  );
  const settledVisible = round2(
    debtsToShow
      .filter((d) => d.status === "settled")
      .reduce((s, d) => s + (Number(d.amount) || 0), 0)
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

          const rowClass =
            d.status === "settled"
              ? "debt-line"
              : d.debtorId === currentUserId
              ? "debt-line open-owe"
              : d.payerId === currentUserId
              ? "debt-line open-get"
              : "debt-line open-other";

          return `
            <div class="${rowClass}">
              <div class="debt-top">
                <div>
                  <div style="font-weight:700;">${getMemberName(d.debtorId)} \u2192 ${getMemberName(d.payerId)}</div>
                  <div style="font-size:0.8rem; color:var(--text-muted);">${escapeHtml(d.title)}${d.dueDate ? " \u00B7 Due " + d.dueDate : ""}</div>
                </div>
                <div>
                  <div class="debt-amount">\u20B9${d.amount}</div>
                  <span class="badge ${d.status}">${statusText}</span>
                </div>
              </div>

              <div style="font-size:0.8rem; color:var(--text-secondary); margin-top:6px;">
                ${(d.itemsBreakdown || []).map((x) => escapeHtml(x)).join(" \u00B7 ")}
              </div>

              ${
                isDebtor && d.status !== "settled" && (upiUri || d.fixedQrDataUrl)
                  ? `
                    <div class="action-row">
                      ${safeUpiHref(upiUri) ? '<a href="' + safeUpiHref(upiUri) + '" class="btn btn-primary btn-sm">Pay \u20B9' + Number(d.amount || 0) + ' using QR / UPI</a>' : ""}
                      ${upiId ? '<button type="button" class="btn btn-ghost btn-sm" data-copy-upi="' + upiId + '">Copy UPI ID</button>' : ""}
                    </div>
                    <div class="qr-line">
                      ${safeImageSrc(d.fixedQrDataUrl) ? '<img src="' + safeImageSrc(d.fixedQrDataUrl) + '" alt="Payment QR" />' : '<img data-qr-img="' + escapeHtml(d.id) + '" alt="Auto UPI QR" />'}
                      <div style="font-size:0.8rem; color:var(--text-secondary);">
                        Scan or tap pay link for exact <b>\u20B9${d.amount}</b> to <b>${getMemberName(d.payerId)}</b>.
                      </div>
                    </div>
                  `
                  : ""
              }

              ${
                isPayer && d.status !== "settled"
                  ? `
                    <div style="font-size:0.8rem; color:var(--text-secondary); margin-top:8px;">
                      <b>${getMemberName(d.debtorId)}</b> owes you <b>\u20B9${d.amount}</b>.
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

  const history = state.debts
    .filter((d) => d.payerId === userId || d.debtorId === userId)
    .slice(0, 12);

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
                      <div style="font-weight:600;">${escapeHtml(h.title)}</div>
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
  return `
    <div>
      <div class="section-bar">
        <h2>Profile & UPI</h2>
        <span>@${user.userId}</span>
      </div>

      <div class="line-block">
        <div class="profile-row">
          ${renderAvatar(user)}
          <div>
            <div style="font-size:1.1rem; font-weight:700;">${user.name}</div>
            <div style="font-size:0.84rem; color:var(--accent); font-weight:600;">@${user.userId}</div>
            <div style="font-size:0.78rem; color:var(--text-muted);">${user.email || "Local Member Account"}</div>
          </div>
        </div>

        <div class="field-group">
          <label>Profile Photo</label>
          <label class="btn btn-sm" style="width:fit-content; cursor:pointer;">
            Choose Photo
            <input type="file" accept="image/*" id="avatarFileInput" hidden />
          </label>
        </div>

        <div class="field-group">
          <label for="editNameInput">Display Name</label>
          <input id="editNameInput" type="text" value="${escapeHtml(user.name)}" />
        </div>

        <div class="field-group">
          <label for="editHandleInput">Unique @userId</label>
          <input id="editHandleInput" type="text" value="${escapeHtml(user.userId)}" style="text-transform:lowercase;" />
        </div>

        <div class="field-group">
          <label for="editUpiInput">UPI ID (for receiving payments)</label>
          <input id="editUpiInput" type="text" value="${escapeHtml(user.upiId || "")}" placeholder="username@bank" />
        </div>

        <button type="button" class="btn btn-primary" id="saveProfileBtn">Save Profile</button>
      </div>

      ${renderProfileGraphs(user.id)}
    </div>
  `;
}

function renderSettingsTab(activeUser, isAdmin) {
  const savedCfg = getSavedFirebaseConfig();
  return `
    <div>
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
                <input id="addMemberName" type="text" placeholder="Member name" />
                <button type="button" class="btn" id="addMemberBtn">Add Member</button>
              </div>
            `
            : ""
        }
      </div>

      ${
        !isAdmin && normalizeEmail(activeUser.email) === ADMIN_EMAIL
          ? '<div class="line-block"><button type="button" class="btn btn-primary" id="unlockAdminBtn">Unlock Admin Session</button></div>'
          : ""
      }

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
              <span>${syncMode === "cloud" ? "Synced" : "Local"}</span>
            </div>
            <div class="line-block">
              <div class="action-row" style="margin-top:0; margin-bottom:12px;">
                <button type="button" class="btn btn-sm" id="changePinBtn">Change PIN</button>
                <button type="button" class="btn btn-ghost btn-sm" id="lockPinBtn">Lock Admin</button>
              </div>
              <div class="field-group">
                <label for="roomCodeInput">Room ID</label>
                <input id="roomCodeInput" type="text" value="${state.groupCode || "hostel-circle"}" />
              </div>
              <div class="grid-2">
                <div class="field-group">
                  <label for="cfgApiKey">API Key</label>
                  <input id="cfgApiKey" type="text" value="${savedCfg?.apiKey || ""}" />
                </div>
                <div class="field-group">
                  <label for="cfgProjectId">Project ID</label>
                  <input id="cfgProjectId" type="text" value="${savedCfg?.projectId || ""}" />
                </div>
              </div>
              <div class="action-row">
                <button type="button" class="btn btn-sm" id="saveSyncBtn">Save Sync</button>
                <button type="button" class="btn btn-ghost btn-sm" id="exportBackupBtn">Export JSON</button>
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

    document.getElementById("googleSignInBtn")?.addEventListener("click", () => {
    if (!firebaseAuth) {
      window.alert("Firebase Auth is not configured yet.");
      return;
    }
    if (!window.google?.accounts?.id) {
      window.alert("Google Sign-In SDK is still loading. Wait 2 seconds and tap again.");
      return;
    }
    const btn = document.getElementById("googleSignInBtn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Opening Google Account Picker...";
    }
    window.google.accounts.id.initialize({
      client_id: "750033284553-ehil2a117gplpqu26k8786j76gbpnsqo.apps.googleusercontent.com.apps.googleusercontent.com",
      callback: async (response) => {
        try {
          if (!response?.credential) throw new Error("No Google credential returned.");
          const cred = GoogleAuthProvider.credential(response.credential);
          const result = await signInWithCredential(firebaseAuth, cred);
          if (result?.user) {
            await handleGoogleUserProfile(result.user);
          }
        } catch (err) {
          window.alert("Google Sign-In error (" + (err?.code || "unknown") + "): " + (err?.message || "Sign-in failed."));
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<span style="color:#4285F4; font-weight:900;">G</span> Continue with Google';
          }
        }
      },
      ux_mode: "popup",
    });
    window.google.accounts.id.prompt((notification) => {
      if (notification.isNotDisplayed() || notification.isSkippedMoment()) {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<span style="color:#4285F4; font-weight:900;">G</span> Continue with Google';
        }
        window.alert("Google prompt dismissed (" + (notification.getNotDisplayedReason?.() || notification.getSkippedReason?.() || "closed") + "). Try again.");
      }
    });
  });

  document.getElementById("refreshCaptchaBtn")?.addEventListener("click", () => {
    captchaChallenge = makeCaptchaChallenge();
    render();
  });

  document.getElementById("sendOtpBtn")?.addEventListener("click", async () => {
    if (!isCaptchaValid()) {
      captchaChallenge = makeCaptchaChallenge();
      render();
      window.alert("Incorrect CAPTCHA answer. Try the new challenge.");
      return;
    }
    if (!firebaseAuth) {
      window.alert("Firebase Auth is not configured. Use Google Sign-In once configured.");
      return;
    }
    const rawIdentifier = (document.getElementById("authEmailInput")?.value || "").trim();
    const name = (document.getElementById("authNameInput")?.value || "").trim().slice(0, 50);
    if (!rawIdentifier) {
      window.alert("Enter your email address or @username.");
      return;
    }

    const matchedMember = await resolveCanonicalMemberFromCloud(rawIdentifier);
    const resolvedEmail = matchedMember?.email
      ? normalizeEmail(matchedMember.email)
      : rawIdentifier.includes("@") && !rawIdentifier.startsWith("@")
      ? normalizeEmail(rawIdentifier)
      : "";

    if (!resolvedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resolvedEmail)) {
      window.alert("No account found for @" + normalizeUserId(rawIdentifier) + ". Enter a valid email address.");
      return;
    }

    try {
      await sendSignInLinkToEmail(firebaseAuth, resolvedEmail, {
        url: window.location.origin + window.location.pathname,
        handleCodeInApp: true,
      });
      localStorage.setItem(EMAIL_LINK_STORAGE_KEY, resolvedEmail);
      state.session.pendingEmail = resolvedEmail;
      state.session.pendingName = name || matchedMember?.name || "";
      state.session.stage = "otp";
      saveLocalOnly();
      render();
    } catch (err) {
      window.alert("Could not send sign-in link: " + (err?.message || "Check Firebase Email Link settings."));
    }
  });

  document.getElementById("resendOtpBtn")?.addEventListener("click", async () => {
    const email = normalizeEmail(state.session.pendingEmail);
    if (!firebaseAuth || !email) return;
    try {
      await sendSignInLinkToEmail(firebaseAuth, email, {
        url: window.location.origin + window.location.pathname,
        handleCodeInApp: true,
      });
      localStorage.setItem(EMAIL_LINK_STORAGE_KEY, email);
      triggerSubtleSplitNotice("Verification link resent to " + email);
      render();
    } catch (err) {
      window.alert("Resend failed: " + (err?.message || "Try again shortly."));
    }
  });

  document.getElementById("submitInviteBtn")?.addEventListener("click", () => {
    const code = (document.getElementById("inviteCodeInput")?.value || "")
      .trim()
      .toUpperCase();
    const idx = state.inviteCodes.findIndex((c) => c.code === code);
    if (idx === -1) {
      window.alert("Invalid invite code.");
      return;
    }

    state.inviteCodes.splice(idx, 1);
    const email = state.session.pendingEmail;
    const defaultName = state.session.pendingName || email.split("@")[0];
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
    });

    state.session.userId = newId;
    state.session.role = "member";
    state.session.pendingName = defaultName;
    state.session.stage = "username";
    localDraft = loadUserDraft(newId, state.members);
    saveState();
    render();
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

    state.members = state.members.map((m) =>
      m.id === state.session.userId ? { ...m, name: fullName, userId: handle } : m
    );
    state.session.loggedIn = true;
    state.session.stage = "auth";
    touchPresence();
    saveState();
    const createdMember = state.members.find((m) => m.id === state.session.userId);
    if (createdMember) syncCanonicalUserRecord(createdMember);
    render();
  });

  document.getElementById("adminSignInBtn")?.addEventListener("click", async () => {
    if (!isCaptchaValid()) {
      captchaChallenge = makeCaptchaChallenge();
      render();
      window.alert("Incorrect CAPTCHA answer. Try the new challenge.");
      return;
    }
    const email = (document.getElementById("adminEmailInput")?.value || "")
      .trim()
      .toLowerCase();
    const pin = (document.getElementById("adminPinInput")?.value || "").trim();
    if (email !== ADMIN_EMAIL) {
      window.alert("Access denied. Only " + ADMIN_EMAIL + " is authorized as Admin.");
      return;
    }
    if (!isVerifiedAdminSession()) {
      window.alert("Google verification required first. Use 'Continue with Google' with " + ADMIN_EMAIL + ".");
      return;
    }
    const existingHash = await getStoredAdminPinHash();
    if (!existingHash || (await hashPin(pin)) !== existingHash) {
      window.alert("Incorrect Admin PIN.");
      return;
    }
    adminUnlockedInMemory = true;
    state.members = enforceAdminEmail(state.members);
    const adminMember = state.members.find((m) => m.role === "admin");

    state.session = {
      loggedIn: true,
      userId: adminMember.id,
      role: "admin",
      stage: "auth",
      pendingEmail: "",
      pendingName: "",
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
      menuOpen = false;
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
        adminUnlockedInMemory = false;
      }
      if (firebaseAuth) {
        signOut(firebaseAuth).catch(() => {});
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
        item.participants =
          item.participants.length === state.members.length
            ? []
            : state.members.map((m) => m.id);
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
        item.participants = item.participants.includes(mid)
          ? item.participants.filter((id) => id !== mid)
          : [...item.participants, mid];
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
        name: "",
        qty: 1,
        price: 0,
        showQty: false,
        participants: state.members.map((m) => m.id),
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
      triggerSubtleSplitNotice("Copied UPI: " + upiVal);
      render();
      return;
    }

    if (target.closest("#saveProfileBtn")) {
      const nameVal = (document.getElementById("editNameInput")?.value || "").trim();
      const handleVal = normalizeUserId(document.getElementById("editHandleInput")?.value || "");
      const upiVal = (document.getElementById("editUpiInput")?.value || "").trim();
      if (!nameVal) {
        window.alert("Display name cannot be empty.");
        return;
      }
      if (handleVal && isUserIdTaken(handleVal, activeUser.id)) {
        window.alert("@" + handleVal + " is already taken.");
        return;
      }
      state.members = state.members.map((m) =>
        m.id === activeUser.id
          ? { ...m, name: nameVal, userId: handleVal || m.userId, upiId: upiVal }
          : m
      );
      const updatedMember = state.members.find((m) => m.id === activeUser.id);
      if (updatedMember) syncCanonicalUserRecord(updatedMember);
      persistAndSync("Profile saved");
      return;
    }

    if (target.closest("#unlockAdminBtn")) {
      if (normalizeEmail(activeUser.email) !== ADMIN_EMAIL || !isVerifiedAdminSession()) {
        window.alert("Access denied.");
        return;
      }
      verifyAdminPin().then((ok) => {
        if (ok) render();
      });
      return;
    }

    if (target.closest("#addMemberBtn") && isAdmin) {
      const inp = document.getElementById("addMemberName");
      const rawName = (inp?.value || "").trim();
      if (!rawName) return;
      const baseHandle = normalizeUserId(rawName) || "member";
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

    if (target.closest("#genInviteBtn") && isAdmin) {
      const codeVal = generateInviteCode();
      state.inviteCodes.unshift({ code: codeVal, createdAt: Date.now() });
      persistAndSync("Invite code: " + codeVal);
      return;
    }

    const copyInvBtn = target.closest("[data-copy-inv]");
    if (copyInvBtn) {
      const invCode = copyInvBtn.getAttribute("data-copy-inv") || "";
      if (invCode && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(invCode).catch(() => {});
      }
      triggerSubtleSplitNotice("Copied invite code: " + invCode);
      render();
      return;
    }

    const delInvBtn = target.closest("[data-del-inv]");
    if (delInvBtn && isAdmin) {
      const invCode = delInvBtn.getAttribute("data-del-inv");
      state.inviteCodes = state.inviteCodes.filter((c) => c.code !== invCode);
      persistAndSync("Removed invite code");
      return;
    }

    if (target.closest("#changePinBtn") && isAdmin) {
      const nextPin = window.prompt("Enter new 6-digit Admin PIN:");
      if (nextPin && /^\d{6}$/.test(nextPin.trim())) {
        hashPin(nextPin.trim()).then(async (h) => {
          await setStoredAdminPinHash(h);
          triggerSubtleSplitNotice("Updated 6-digit Admin PIN");
          render();
        });
      } else if (nextPin !== null) {
        window.alert("PIN must be exactly 6 digits.");
      }
      return;
    }

    if (target.closest("#lockPinBtn")) {
      adminUnlockedInMemory = false;
      render();
      return;
    }

    if (target.closest("#saveSyncBtn") && isAdmin) {
      const roomVal =
        (document.getElementById("roomCodeInput")?.value || "").trim() || "hostel-circle";
      const apiVal = (document.getElementById("cfgApiKey")?.value || "").trim();
      const projVal = (document.getElementById("cfgProjectId")?.value || "").trim();
      state.groupCode = roomVal;
      localStorage.setItem(SYNC_CFG_KEY, JSON.stringify({ apiKey: apiVal, projectId: projVal }));
      saveLocalOnly();
      connectCloudIfConfigured();
      triggerSubtleSplitNotice("Room sync updated (" + roomVal + ")");
      render();
      return;
    }

    if (target.closest("#exportBackupBtn")) {
      const safeExport = isAdmin
        ? state
        : {
            groupCode: state.groupCode,
            debts: state.debts.filter((d) => d.debtorId === activeUser.id || d.payerId === activeUser.id),
          };
      const blob = new Blob([JSON.stringify(safeExport, null, 2)], { type: "application/json" });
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

    if (target.id === "avatarFileInput" && target.files && target.files[0]) {
      try {
        const compressed = await compressImage(target.files[0], 240);
        state.members = state.members.map((m) =>
          m.id === activeUser.id ? { ...m, avatarDataUrl: compressed } : m
        );
        persistAndSync("Updated profile photo");
      } catch {
        window.alert("Could not process image.");
      }
      return;
    }

    if (target.hasAttribute("data-upload-qr") && target.files && target.files[0]) {
      const debtId = target.getAttribute("data-upload-qr");
      try {
        const compressed = await compressImage(target.files[0], 320);
        state.debts = state.debts.map((x) =>
          x.id === debtId ? { ...x, fixedQrDataUrl: compressed } : x
        );
        persistAndSync("Uploaded payment QR");
      } catch {
        window.alert("Could not upload QR image.");
      }
    }
  };

  appRoot.addEventListener("click", appRoot._udharClickHandler);
  appRoot.addEventListener("input", appRoot._udharInputHandler);
  appRoot.addEventListener("change", appRoot._udharChangeHandler);
}

render();
connectCloudIfConfigured();
