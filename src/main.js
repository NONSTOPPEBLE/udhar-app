window.addEventListener("error", (ev) => {
  const root = document.getElementById("app") || document.body;
  if (root && !root.innerHTML.trim()) {
    root.innerHTML = '<div style="padding:20px;font-family:sans-serif;color:#f8fafc;background:#121212;min-height:100vh;"><h3>Udhar Startup Error</h3><pre style="white-space:pre-wrap;color:#fda4af;">' + String(ev.message || ev.error || "Unknown error") + '</pre></div>';
  }
});
window.addEventListener("unhandledrejection", (ev) => {
  const root = document.getElementById("app") || document.body;
  if (root && !root.innerHTML.trim()) {
    root.innerHTML = '<div style="padding:20px;font-family:sans-serif;color:#f8fafc;background:#121212;min-height:100vh;"><h3>Udhar Async Error</h3><pre style="white-space:pre-wrap;color:#fda4af;">' + String(ev.reason?.message || ev.reason || "Promise rejected") + '</pre></div>';
  }
});

import QRCode from "qrcode";
import "./style.css";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";


function syncActiveSessionWithMembers() {
  try {
    if (typeof state === "undefined" || !state || !state.session || !state.session.loggedIn) return;
    const members = Array.isArray(state.members) ? state.members : [];
    const stillExists = members.some((m) => m && m.id === state.session.userId);
    if (!stillExists) {
      state.session = { loggedIn: false, userId: null, isAdmin: false };
      if (typeof saveLocalOnly === "function") saveLocalOnly();
      if (typeof subtleAlertText !== "undefined") {
        subtleAlertText = "Your account was removed by an admin.";
      }
    }
  } catch {}
}

function purgeOrphanedDebtsForRemovedMembers() {
  try {
    if (typeof state === "undefined" || !state) return;
    const validIds = new Set((Array.isArray(state.members) ? state.members : []).map((m) => m && m.id).filter(Boolean));
    state.debts = (Array.isArray(state.debts) ? state.debts : []).filter(
      (d) => d && validIds.has(d.payerId) && validIds.has(d.debtorId)
    );
  } catch {}
}

function broadcastStateChange(statusMessage) {
  try {
    if (typeof state !== "undefined" && state) {
      state.updatedAt = Date.now();
    }
    if (typeof persistAndSync === "function") {
      persistAndSync(statusMessage || "Synced across devices");
    } else if (typeof saveLocalOnly === "function") {
      saveLocalOnly();
    }
  } catch {}
}

const STORAGE_KEY = "udhar_ledger_v8";
const ADMIN_EMAIL = "vatsalgame28@gmail.com";
const DRAFT_PREFIX = "udhar_draft_v8_";
const SYNC_CFG_KEY = "udhar_firebase_cfg_v1";
const ADMIN_PIN_KEY = "udhar_admin_pin_v1";
const ADMIN_UNLOCK_KEY = "udhar_admin_unlocked_v1";

const FIREBASE_CONFIG = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDg9yDla0yrbyjGlmH4FqXR1IvTwcOF_ps",
  authDomain: "udhar-app-9c23e.firebaseapp.com",
  databaseURL: "https://udhar-app-9c23e-default-rtdb.firebaseio.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "udhar-app-9c23e",
  storageBucket: "udhar-app-9c23e.firebasestorage.app",
  messagingSenderId: "750033284553",
  appId: "1:750033284553:web:27634be5d0452cb7dccc18",
  measurementId: "G-QDK3PR64KJ",
};

const TABS = [
  { id: "split", label: "Split", drawerLabel: "Split Bill" },
  { id: "dues", label: "Dues", drawerLabel: "Dues & Settlements" },
  { id: "profile", label: "Profile", drawerLabel: "Profile & UPI" },
  { id: "settings", label: "Settings", drawerLabel: "Settings" },
];

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function hashSecret(raw) {
  const str = String(raw ?? "");
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return "h_" + (h1 >>> 0).toString(16) + "_" + (h2 >>> 0).toString(16);
}

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const sanitizeHandle = (raw) =>
  String(raw || "")
    .toLowerCase()
    .trim()
    .replace(/^@+/, "")
    .replace(/[^a-z0-9._]/g, "");

const defaultPasswordFromEmail = (email) => {
  const prefix = String(email || "").trim().toLowerCase().split("@")[0] || "";
  return prefix.replace(/[^a-z0-9._-]/g, "") || "udhar123";
};

function makeMemberRecord({ id, userId = "", name = "Member", email = "", password = "", role = "member", upiId = "", avatarDataUrl = "" }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanHandle = sanitizeHandle(userId || defaultPasswordFromEmail(cleanEmail) || name);
  return {
    id: id || "u_" + Date.now().toString(36) + "_" + (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36)),
    userId: cleanHandle,
    name: String(name || cleanHandle || "Member").trim(),
    email: cleanEmail,
    passwordHash: hashSecret(String(password || defaultPasswordFromEmail(cleanEmail) || cleanHandle || "udhar123").trim()),
    role,
    approved: true,
    upiId: String(upiId || "").trim(),
    avatarDataUrl: String(avatarDataUrl || ""),
    updatedAt: Date.now(),
    lastSeen: Date.now(),
  };
}

const defaultMembers = [
  makeMemberRecord({ id: "u_vatsal", userId: "vatsal", name: "Vatsal", email: ADMIN_EMAIL, role: "admin" }),
];

const defaultState = {
  session: { loggedIn: false, userId: null, role: "member", pendingEmail: "", pendingName: "", pendingRole: "member" },
  activeTab: "split",
  groupCode: "hostel-circle",
  members: defaultMembers,
  debts: [],
};

function makeEmptyDraft(members = state.members) {
  return {
    title: "",
    payerId: members[0]?.id || "u_vatsal",
    dueDate: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    items: [{ id: "i_" + Date.now(), name: "", qty: 1, price: 0, showQty: false, participants: Object.fromEntries(members.map((m) => [m.id, 1])) }],
  };
}

function enforceAdminEmail(members) {
  let hasAdmin = false;
  const list = (members || []).map((m) => {
    const match = m.id === "u_vatsal" || (m.email || "").toLowerCase().trim() === ADMIN_EMAIL;
    if (match) {
      hasAdmin = true;
      return { ...m, email: ADMIN_EMAIL, role: "admin", approved: true };
    }
    return m.role === "admin" ? { ...m, role: "member" } : m;
  });
  if (!hasAdmin) list.unshift(makeMemberRecord({ id: "u_vatsal", userId: "vatsal", name: "Vatsal", email: ADMIN_EMAIL, role: "admin" }));
  return list;
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(defaultState);
    const p = JSON.parse(raw);
    return {
      ...structuredClone(defaultState),
      ...p,
      session: { ...structuredClone(defaultState.session), ...(p.session || {}) },
      members: enforceAdminEmail(Array.isArray(p.members) && p.members.length ? p.members : structuredClone(defaultMembers)),
      debts: Array.isArray(p.debts) ? p.debts : [],
    };
  } catch {
    return structuredClone(defaultState);
  }
}

function loadUserDraft(uid, members) {
  try {
    const raw = localStorage.getItem(DRAFT_PREFIX + (uid || "guest"));
    const p = raw ? JSON.parse(raw) : null;
    return Array.isArray(p?.items) && p.items.length ? p : makeEmptyDraft(members);
  } catch {
    return makeEmptyDraft(members);
  }
}

let state = loadState();
let localDraft = loadUserDraft(state.session.userId, state.members);
let cloudDocRef = null;
let syncMode = "local";
let lastSyncError = "";
let hasLoadedRemoteOnce = false;
let unsubscribeCloud = null;
let menuOpen = false;
let isUploadingPfp = false;
let subtleAlertText = "";
let subtleAlertTimer = null;
const qrCache = new Map();
const SEEN_ALERTS_PREFIX = "udhar_seen_alerts_v1_";

function getSeenAlertKeys(uid) {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_ALERTS_PREFIX + (uid || "guest")) || "[]"));
  } catch {
    return new Set();
  }
}

function markAlertKeysSeen(uid, keys = []) {
  const seen = getSeenAlertKeys(uid);
  for (const k of keys) seen.add(k);
  localStorage.setItem(SEEN_ALERTS_PREFIX + (uid || "guest"), JSON.stringify(Array.from(seen).slice(-150)));
}

function getUserUnreadAlerts(uid) {
  if (!uid) return [];
  const seen = getSeenAlertKeys(uid);
  const alerts = [];

  for (const d of state.debts) {
    if (!d?.id) continue;
    const isDebtor = d.debtorId === uid && d.payerId !== uid;
    const isPayer = d.payerId === uid && d.debtorId !== uid;
    if (!isDebtor && !isPayer) continue;

    if (isDebtor && d.status === "pending") {
      const key = `new:${d.id}`;
      if (!seen.has(key)) {
        alerts.push({
          key,
          debtId: d.id,
          text: `New split "${d.title}": you owe ${getMemberName(d.payerId)} \u20B9${d.amount}`,
        });
      }
    } else if (isPayer && d.status === "cash_requested") {
      const key = `cash:${d.id}`;
      if (!seen.has(key)) {
        alerts.push({
          key,
          debtId: d.id,
          text: `${getMemberName(d.debtorId)} requested cash settlement of \u20B9${d.amount} for "${d.title}"`,
        });
      }
    } else if ((isDebtor || isPayer) && d.status === "settled") {
      const key = `settled:${d.id}`;
      if (!seen.has(key)) {
        const other = isDebtor ? getMemberName(d.payerId) : getMemberName(d.debtorId);
        alerts.push({
          key,
          debtId: d.id,
          text: `Settled \u20B9${d.amount} with ${other} ("${d.title}")`,
        });
      }
    }
  }
  return alerts;
}

function pushSystemNotificationIfAllowed(title, body) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body, icon: "/udhar-app/icon-192.png" });
  } catch {}
}

const saveLocalOnly = () => {
  if (typeof purgeOrphanedDebtsForRemovedMembers === "function") purgeOrphanedDebtsForRemovedMembers();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
};
const saveUserDraft = () => localStorage.setItem(DRAFT_PREFIX + (state.session.userId || "guest"), JSON.stringify(localDraft));

function saveState() {
  saveLocalOnly();
  if (cloudDocRef && syncMode === "cloud") {
    setDoc(
      cloudDocRef,
      {
        groupCode: state.groupCode || "hostel-circle",
        members: state.members,
        debts: state.debts,
        updatedAt: Date.now(),
      },
      { merge: true }
    )
      .then(() => {
        lastSyncError = "";
      })
      .catch((err) => {
        lastSyncError = err?.code || escapeHtml(err?.message) || "Firestore write failed";
      });
  }
}

function notify(msg = "") {
  if (!msg) return;
  subtleAlertText = msg;
  if (subtleAlertTimer) clearTimeout(subtleAlertTimer);
  subtleAlertTimer = setTimeout(() => {
    subtleAlertText = "";
    render();
  }, 4500);
}

function persistAndSync(msg = "") {
  saveState();
  notify(msg);
  render();
}

function mergeById(localArr = [], remoteArr = []) {
  const map = new Map();
  for (const item of localArr || []) {
    if (item?.id) map.set(String(item.id), { ...item });
  }
  for (const item of remoteArr || []) {
    if (!item?.id) continue;
    const id = String(item.id);
    const prev = map.get(id);
    if (!prev) {
      map.set(id, { ...item });
    } else {
      const pTs = Number(prev.updatedAt || 0);
      const nTs = Number(item.updatedAt || 0);
      map.set(id, pTs > nTs ? { ...item, ...prev } : { ...prev, ...item });
    }
  }
  return Array.from(map.values());
}

function getFirebaseConfig() {
  try {
    const raw = localStorage.getItem(SYNC_CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.apiKey && parsed?.projectId) return { ...FIREBASE_CONFIG, ...parsed };
    }
  } catch {}
  return FIREBASE_CONFIG.apiKey && FIREBASE_CONFIG.projectId ? FIREBASE_CONFIG : null;
}


async function syncUserRecordsToFirestore(member) {
  try {
    if (!member || !cloudDocRef) return;
    const db = cloudDocRef.firestore;
    const emailKey = String(member.email || "").trim().toLowerCase();
    const handleKey = sanitizeHandle(member.userId || member.name || "");
    const now = Date.now();
    const writes = [];

    if (emailKey) {
      writes.push(
        setDoc(
          doc(db, "udhar_users", emailKey),
          {
            id: member.id,
            userId: handleKey || member.userId || "",
            name: member.name || "Member",
            email: emailKey,
            role: member.role || "member",
            upiId: member.upiId || "",
            avatarDataUrl: member.avatarDataUrl || "",
            passwordHash: member.passwordHash || "",
            groupCode: state.groupCode || "hostel-circle",
            updatedAt: now,
          },
          { merge: true }
        )
      );
    }

    if (handleKey) {
      writes.push(
        setDoc(
          doc(db, "udhar_handles", handleKey),
          {
            id: member.id,
            email: emailKey,
            userId: handleKey,
            updatedAt: now,
          },
          { merge: true }
        )
      );
    }

    if (member.id) {
      const userDebts = (state.debts || []).filter(
        (d) => d && (d.payerId === member.id || d.debtorId === member.id)
      );
      writes.push(
        setDoc(
          doc(db, "udhar_individual", String(member.id)),
          {
            userId: member.id,
            handle: handleKey,
            name: member.name || "Member",
            email: emailKey,
            groupCode: state.groupCode || "hostel-circle",
            debts: userDebts,
            updatedAt: now,
          },
          { merge: true }
        )
      );
    }

    writes.push(
      setDoc(
        doc(db, "rooms", "main-room"),
        {
          groupCode: state.groupCode || "hostel-circle",
          members: state.members || [],
          updatedAt: now,
        },
        { merge: true }
      )
    );

    await Promise.all(writes);
  } catch (err) {
    lastSyncError = err?.code || escapeHtml(err?.message) || "User sync error";
  }
}

function initCloudSync() {
  if (unsubscribeCloud) {
    unsubscribeCloud();
    unsubscribeCloud = null;
  }
  hasLoadedRemoteOnce = false;
  lastSyncError = "";

  const cfg = getFirebaseConfig();
  if (!cfg) {
    cloudDocRef = null;
    syncMode = "local";
    return;
  }

  try {
    const app = initializeApp(cfg, "udhar-core");
    const db = getFirestore(app);
    state.groupCode = (state.groupCode || "hostel-circle").trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-") || "hostel-circle";
    cloudDocRef = doc(db, "udhar_groups", state.groupCode);
    syncMode = "cloud";

    unsubscribeCloud = onSnapshot(
      cloudDocRef, (snap) => {
      syncActiveSessionWithMembers();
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

        const prevMembersJson = JSON.stringify(state.members);
        const prevDebtsJson = JSON.stringify(state.debts);

        const remoteMembers = Array.isArray(remote.members) && remote.members.length ? remote.members : state.members;
        const remoteDebts = Array.isArray(remote.debts) ? remote.debts : state.debts;
        const mergedMembers = enforceAdminEmail(remoteMembers);
        const mergedDebts = remoteDebts;

        state.groupCode = remote.groupCode || state.groupCode;
        state.members = mergedMembers.length ? mergedMembers : state.members;
        state.debts = mergedDebts;
        saveLocalOnly();

        if (
          JSON.stringify(state.members) !== prevMembersJson ||
          JSON.stringify(state.debts) !== prevDebtsJson
        ) {
          if (state.session.loggedIn && state.session.userId) {
            const unread = getUserUnreadAlerts(state.session.userId);
            if (unread.length) {
              pushSystemNotificationIfAllowed("Udhar Update", unread[0].text);
            }
          }
          render();
        }
      },
      (err) => {
        lastSyncError = err?.code || escapeHtml(err?.message) || "Sync blocked";
        syncMode = "local";
        render();
      }
    );
  } catch (err) {
    lastSyncError = escapeHtml(err?.message) || "Cloud init failed";
    syncMode = "local";
  }
}

async function refreshFromCloudOnce() {
  if (!cloudDocRef || syncMode !== "cloud") return;
  try {
    const snap = await getDoc(cloudDocRef);
    if (!snap.exists()) return;
    const remote = snap.data() || {};
    state.groupCode = remote.groupCode || state.groupCode;
    if (Array.isArray(remote.members) && remote.members.length) {
      state.members = enforceAdminEmail(remote.members);
    }
    if (Array.isArray(remote.debts)) {
      state.debts = remote.debts;
    }
    saveLocalOnly();
  } catch (err) {
    lastSyncError = err?.code || escapeHtml(err?.message) || "Cloud read error";
  }
}

const getAdminPin = () => localStorage.getItem(ADMIN_PIN_KEY) || "1234";
const setAdminPin = (p) => localStorage.setItem(ADMIN_PIN_KEY, String(p).trim());
const isAdminUnlocked = () => sessionStorage.getItem(ADMIN_UNLOCK_KEY) === "1";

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

const getMember = (id) => state.members.find((m) => m.id === id) || state.members[0];
const getMemberName = (id) => getMember(id)?.name || "Member";
const getMemberUpi = (id) => (getMember(id)?.upiId || "").trim();

function resolveAvatarSrc(member) {
  return (member?.avatarDataUrl || member?.avatarUrl || member?.photoURL || "").trim();
}

function renderAvatar(member) {
  const src = resolveAvatarSrc(member);
  if (src) {
    return `<img class="avatar" src="${src}" alt="${member?.name || "User"}" referrerpolicy="no-referrer" />`;
  }
  const initial = (member?.name || "U").trim().charAt(0).toUpperCase();
  return `<span class="avatar">${initial}</span>`;
}

function compressAvatarFile(file, maxSize = 180) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(maxSize / img.width, maxSize / img.height, 1);
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.72));
      };
      img.onerror = reject;
      img.src = String(reader.result || "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getItemSharesMap(item, members = state.members) {
  const raw = item?.participants;
  const map = {};
  if (Array.isArray(raw)) {
    for (const uid of raw) {
      if (members.some((m) => m.id === uid)) map[uid] = (map[uid] || 0) + 1;
    }
    return map;
  }
  if (raw && typeof raw === "object") {
    for (const [uid, count] of Object.entries(raw)) {
      const n = Math.max(0, Math.floor(Number(count) || 0));
      if (n > 0 && members.some((m) => m.id === uid)) map[uid] = n;
    }
  }
  return map;
}

function computeShares(items) {
  const totals = {};
  const breakdowns = {};
  for (const m of state.members) {
    totals[m.id] = 0;
    breakdowns[m.id] = [];
  }
  for (const item of items || []) {
    const qty = Math.max(1, Number(item.qty) || 1);
    const price = Number(item.price) || 0;
    const lineTotal = round2(qty * price);
    const sharesMap = getItemSharesMap(item, state.members);
    const totalPortions = Object.values(sharesMap).reduce((s, c) => s + c, 0);
    if (lineTotal <= 0 || totalPortions <= 0) continue;

    const perPortionCost = lineTotal / totalPortions;
    const label = (item.name || "").trim() || "Item";
    const entries = Object.entries(sharesMap);
    let allocated = 0;

    entries.forEach(([uid, count], idx) => {
      if (!(uid in totals)) return;
      const share =
        idx === entries.length - 1
          ? round2(lineTotal - allocated)
          : round2(perPortionCost * count);
      allocated = round2(allocated + share);
      totals[uid] = round2(totals[uid] + share);
      breakdowns[uid].push(`${label}${count > 1 ? ` ${count}x` : ""} (\u20B9${share})`);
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
      if (d.status === "settled") receivedFromOthers = round2(receivedFromOthers + amt);
      else awaitingFromOthers = round2(awaitingFromOthers + amt);
    }
    if (d.debtorId === userId && d.payerId !== userId && d.status !== "settled") {
      currentDebt = round2(currentDebt + amt);
    }
  }
  return { paidWholeTotal, receivedFromOthers, awaitingFromOthers, currentDebt };
}

function buildUpiLink(debt) {
  const pa = getMemberUpi(debt.payerId);
  if (!pa) return "";
  const cleanAmt = Math.max(1, Math.round(Number(debt.amount || 0)));
  return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(getMemberName(debt.payerId))}&am=${cleanAmt}&cu=INR`;
}

async function hydrateQrs() {
  for (const d of state.debts) {
    if (d.status === "settled" || d.fixedQrDataUrl) continue;
    const uri = buildUpiLink(d);
    if (!uri) continue;
    const el = document.querySelector(`[data-qr-img="${d.id}"]`);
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

function createDebts() {
  const { title, payerId, dueDate, items } = localDraft;
  const { totals, breakdowns } = computeShares(items);
  const createdAt = new Date().toISOString().slice(0, 10);
  let created = 0;

  for (const m of state.members) {
    if (m.id === payerId) continue;
    const amt = totals[m.id] || 0;
    if (amt <= 0) continue;
    const newDebtId = "d_" + Date.now() + "_" + (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36));
    if (state.session.userId) markAlertKeysSeen(state.session.userId, [`new:${newDebtId}`]);
    state.debts.unshift({
      id: newDebtId,
      title: (title || "").trim() || "Shared Bill",
      payerId,
      debtorId: m.id,
      amount: amt,
      itemsBreakdown: breakdowns[m.id],
      dueDate: dueDate || "",
      createdAt,
      status: "pending",
      fixedQrDataUrl: "",
      updatedAt: Date.now(),
    });
    created++;
  }

  if (!created) {
    window.alert("Select at least one person on an item with price above \u20B90.");
    return;
  }

  localDraft = makeEmptyDraft(state.members);
  saveUserDraft();
  state.activeTab = "dues";
  persistAndSync(`Split created: ${created} share${created > 1 ? "s" : ""}`);
}

function renderContactFooter() {
  return `
    <div class="auth-contact-block">
      <div class="dev-credit">Developed by Vatsal Gavit</div>
      <div class="contact-links">
        <a href="https://github.com/NONSTOPPEBLE" target="_blank" rel="noopener">GitHub</a>
        <a href="https://www.linkedin.com/in/vatsal-gavit-787608274" target="_blank" rel="noopener">LinkedIn</a>
        <a href="https://www.instagram.com/vatsal.gavitt/" target="_blank" rel="noopener">Instagram</a>
      </div>
    </div>
  `;
}

function renderAuthScreen() {
  const s = state.session;
  const isAdminTab = s.pendingRole === "admin";
  const syncNote = lastSyncError ? `<div style="margin-top:6px; color:#f9a8d4; font-size:0.78rem;">Sync: ${escapeHtml(lastSyncError)}</div>` : "";

  return `
    <div class="auth-flow">
      <div class="auth-title">Udhar</div>
      <div class="auth-subtitle">Sign in or create your account with email, username &amp; password.${syncNote}</div>

      <div class="mode-bar">
        <button type="button" class="mode-btn ${!isAdminTab ? "active" : ""}" data-role-mode="member">Member Sign In / Join</button>
        <button type="button" class="mode-btn ${isAdminTab ? "active" : ""}" data-role-mode="admin">Admin Sign In</button>
      </div>

      ${
        !isAdminTab
          ? `
            <div class="field-group">
              <label for="authEmailInput">Email Address</label>
              <input id="authEmailInput" type="email" value="${s.pendingEmail || ""}" placeholder="vatsalpro28@gmail.com" autocomplete="email" />
            </div>
            <div class="field-group">
              <label for="authHandleInput">Username (@userId)</label>
              <input id="authHandleInput" type="text" value="${s.pendingName || ""}" placeholder="e.g. vatsalpro28" style="text-transform:lowercase;" autocomplete="username" />
            </div>
            <div class="field-group">
              <label for="authPasswordInput">Password</label>
              <input id="authPasswordInput" type="password" placeholder="Default: email before @ (e.g. vatsalpro28)" autocomplete="current-password" />
            </div>
            <button type="button" class="btn btn-primary" id="memberLoginBtn">Continue to Udhar</button>
            <div class="otp-note">Default password is your email ID before <b>@</b> (e.g. <code>vatsalpro28@gmail.com</code> → <code>vatsalpro28</code>).</div>
          `
          : `
            <div class="field-group">
              <label for="adminEmailInput">Admin Email</label>
              <input id="adminEmailInput" type="email" value="${s.pendingEmail || ADMIN_EMAIL}" />
            </div>
            <div class="field-group">
              <label for="adminPinInput">4-Digit Admin PIN</label>
              <input id="adminPinInput" type="password" inputmode="numeric" maxlength="4" placeholder="1234" />
            </div>
            <button type="button" class="btn btn-primary" id="adminSignInBtn">Sign In as Admin</button>
          `
      }

      ${renderContactFooter()}
    </div>
  `;
}

function renderSplitTab() {
  if (!state.members.some((m) => m.id === localDraft.payerId)) {
    localDraft.payerId = state.session.userId || state.members[0].id;
  }
  const { totals } = computeShares(localDraft.items);
  const grandTotal = localDraft.items.reduce(
    (sum, it) => sum + round2((Math.max(1, Number(it.qty) || 1)) * (Number(it.price) || 0)),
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
        ${presets.map((p) => `<button type="button" class="preset-pill ${localDraft.title === p ? "active" : ""}" data-preset-title="${p}">${p}</button>`).join("")}
      </div>
      <div class="grid-2" style="margin-bottom:8px;">
        <div class="field-group">
          <label for="billTitle">Bill Title</label>
          <input id="billTitle" type="text" value="${localDraft.title || ""}" placeholder="What was this for?" />
        </div>
        <div class="field-group">
          <label for="billPayer">Paid By</label>
          <select id="billPayer">
            ${state.members.map((m) => `<option value="${m.id}" ${m.id === localDraft.payerId ? "selected" : ""}>${m.name}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="field-group" style="max-width:210px;">
        <label for="billDue">Due Date</label>
        <input id="billDue" type="date" value="${localDraft.dueDate || ""}" />
      </div>
      ${localDraft.items
        .map((item, idx) => {
          const sharesMap = getItemSharesMap(item, state.members);
          const totalPortions = Object.values(sharesMap).reduce((s, c) => s + c, 0);
          const lineTotal = round2((Math.max(1, Number(item.qty) || 1)) * (Number(item.price) || 0));
          const perPortion = totalPortions > 0 ? round2(lineTotal / totalPortions) : round2(lineTotal);
          const allPicked = state.members.length > 0 && state.members.every((m) => (sharesMap[m.id] || 0) === 1);
          const showQty = Boolean(item.showQty) || Number(item.qty) > 1;

          return `
            <div class="line-block">
              <div style="display:grid; grid-template-columns: ${showQty ? "1.4fr 0.6fr 0.9fr" : "1.6fr 1fr"}; gap:8px; align-items:end;">
                <div class="field-group" style="margin-bottom:6px;">
                  <label>Item #${idx + 1}</label>
                  <input type="text" data-item-name="${idx}" value="${item.name || ""}" placeholder="e.g. Samosa, Cab" />
                </div>
                ${showQty ? `<div class="field-group" style="margin-bottom:6px;"><label>Qty</label><input type="number" min="1" data-item-qty="${idx}" value="${item.qty}" /></div>` : ""}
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
                  ${totalPortions > 0 ? `<button type="button" class="btn btn-ghost btn-sm" data-reset-p="${idx}">Reset</button>` : ""}
                  ${!showQty ? `<button type="button" class="btn btn-ghost btn-sm" data-enable-qty="${idx}">× Qty</button>` : ""}
                  ${localDraft.items.length > 1 ? `<button type="button" class="btn btn-ghost btn-sm" data-rm-item="${idx}">Remove</button>` : ""}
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
              const pct = grandTotal > 0 ? ((totals[m.id] || 0) / grandTotal) * 100 : 0;
              return pct > 0 ? `<div class="split-bar-seg" style="width:${pct}%; background:${segColors[i % segColors.length]};"></div>` : "";
            })
            .join("")}
        </div>
        ${state.members
          .map((m, i) => {
            const dot = `<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${segColors[i % segColors.length]}; margin-right:6px;"></span>`;
            return `<div style="display:flex; justify-content:space-between; font-size:0.86rem; color:var(--text-secondary); padding:3px 0;"><span>${dot}${m.name}${m.id === localDraft.payerId ? " (paid)" : ""}</span><b>\u20B9${totals[m.id] || 0}</b></div>`;
          })
          .join("")}
      </div>
      <button type="button" class="btn btn-primary" id="saveSplitBtn">Create &amp; Share Split</button>
    </div>
  `;
}

function renderDuesTab(currentUserId, isAdmin) {
  const showAllGroupDues = Boolean(window.__udharShowAllGroupDues);
  const list = isAdmin ? state.debts : state.debts.filter((d) => d.debtorId === currentUserId || d.payerId === currentUserId);
  if (!list.length) return '<div class="line-block" style="color:var(--text-muted);">No dues involving you right now.</div>';

  const totalVisible = round2(list.reduce((s, d) => s + (Number(d.amount) || 0), 0));
  const settledVisible = round2(list.filter((d) => d.status === "settled").reduce((s, d) => s + (Number(d.amount) || 0), 0));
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
      ${list
        .map((d) => {
          const isPayer = d.payerId === currentUserId;
          const isDebtor = d.debtorId === currentUserId && d.payerId !== currentUserId;
          const upiUri = isDebtor ? buildUpiLink(d) : "";
          const upiId = isDebtor ? getMemberUpi(d.payerId) : "";
          const statusText = d.status === "settled" ? "Settled" : d.status === "cash_requested" ? "Cash Requested" : "Pending";
          const cls = d.status === "settled" ? "debt-line" : d.debtorId === currentUserId ? "debt-line open-owe" : d.payerId === currentUserId ? "debt-line open-get" : "debt-line open-other";

          return `
            <div class="${cls}">
              <div class="debt-top">
                <div>
                  <div style="font-weight:700;">${getMemberName(d.debtorId)} → ${getMemberName(d.payerId)}</div>
                  <div style="font-size:0.8rem; color:var(--text-muted);">${d.title}${d.dueDate ? " · Due " + d.dueDate : ""}</div>
                </div>
                <div>
                  <div class="debt-amount">\u20B9${d.amount}</div>
                  <span class="badge ${d.status}">${statusText}</span>
                </div>
              </div>
              <div style="font-size:0.8rem; color:var(--text-secondary); margin-top:6px;">${(d.itemsBreakdown || []).join(" · ")}</div>
              ${
                isDebtor && d.status !== "settled" && (upiUri || d.fixedQrDataUrl)
                  ? `
                    <div class="action-row">
                      ${upiUri ? `<a href="${upiUri}" class="btn btn-primary btn-sm">Pay \u20B9${d.amount} using QR / UPI</a>` : ""}
                      ${upiId ? `<button type="button" class="btn btn-ghost btn-sm" data-copy-upi="${upiId}">Copy UPI ID</button>` : ""}
                    </div>
                    <div class="qr-line">
                      ${d.fixedQrDataUrl ? `<img src="${d.fixedQrDataUrl}" alt="Payment QR" />` : `<img data-qr-img="${d.id}" alt="Auto UPI QR" />`}
                      <div style="font-size:0.8rem; color:var(--text-secondary);">Scan or tap pay link for exact <b>\u20B9${d.amount}</b> to <b>${getMemberName(d.payerId)}</b>.</div>
                    </div>
                  `
                  : ""
              }
              <div class="action-row">
                ${isDebtor && d.status === "pending" ? `<button type="button" class="btn btn-sm" data-req-cash="${d.id}">Pay in Cash</button>` : ""}
                ${(isPayer || isAdmin) && d.status !== "settled" ? `<button type="button" class="btn btn-ok btn-sm" data-settle-debt="${d.id}">Mark Settled</button>` : ""}
                ${isPayer && d.status !== "settled" ? `<label class="btn btn-ghost btn-sm" style="cursor:pointer;">Upload QR<input type="file" accept="image/*" data-upload-qr="${d.id}" hidden /></label>` : ""}
                ${isAdmin ? `<button type="button" class="btn btn-ghost btn-sm" data-del-debt="${d.id}">Delete</button>` : ""}
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderProfileTab(user) {
  const stats = computeUserInsights(user.id);
  const maxVal = Math.max(stats.paidWholeTotal, stats.receivedFromOthers, stats.currentDebt, 1);
  const history = state.debts.filter((d) => d.payerId === user.id || d.debtorId === user.id).slice(0, 12);
  const hasPfp = Boolean(resolveAvatarSrc(user));

  return `
    <div class="line-block">
      <div class="profile-row">
        ${renderAvatar(user)}
        <div>
          <div style="font-size:1.1rem; font-weight:700;">${user.name}</div>
          <div style="font-size:0.84rem; color:var(--accent); font-weight:600;">@${user.userId}</div>
          <div style="font-size:0.78rem; color:var(--text-muted);">${user.email || "Member Account"}</div>
        </div>
      </div>

      <div class="field-group">
        <label>Profile Photo (PFP)</label>
        <div class="action-row" style="margin-top:0;">
          <label class="btn btn-sm" style="cursor:pointer;">
            ${isUploadingPfp ? "Saving Photo..." : "Upload Photo"}
            <input type="file" accept="image/*" id="profileAvatarInput" hidden ${isUploadingPfp ? "disabled" : ""} />
          </label>
          ${hasPfp ? `<button type="button" class="btn btn-ghost btn-sm" id="clearAvatarBtn">Remove Photo</button>` : ""}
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
        <label for="profileUpiInput">UPI ID</label>
        <input id="profileUpiInput" type="text" value="${user.upiId || ""}" placeholder="username@bank" />
      </div>
      <div class="field-group">
        <label for="profilePasswordInput">Password</label>
        <input id="profilePasswordInput" type="text" value="${user.password || defaultPasswordFromEmail(user.email)}" />
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button type="button" class="btn btn-primary" id="saveProfileBtn" style="flex:1;">Save Profile</button>
        <button type="button" class="btn" id="enableNotifBtn">Enable Alerts</button>
      </div>
    </div>

    <div class="line-block" style="margin-top:18px;">
      <div class="section-bar" style="margin-top:0;">
        <h2>Activity &amp; Settlement Graph</h2>
        <span>Your history</span>
      </div>
      <div class="summary-strip" style="margin-bottom:14px;">
        <div class="stat-item"><div class="stat-label">Paid Whole Bills</div><div class="stat-value">\u20B9${stats.paidWholeTotal}</div></div>
        <div class="stat-item"><div class="stat-label">Sent to You</div><div class="stat-value get">\u20B9${stats.receivedFromOthers}</div></div>
        <div class="stat-item"><div class="stat-label">Your Debt</div><div class="stat-value owe">\u20B9${stats.currentDebt}</div></div>
      </div>
      <svg viewBox="0 0 360 108" width="100%" role="img" style="display:block; overflow:visible; margin-bottom:18px;">
        <text x="0" y="16" fill="#cbd5e1" font-size="12" font-weight="600">Paid Whole Bills (\u20B9${stats.paidWholeTotal})</text>
        <rect x="0" y="22" width="360" height="8" rx="4" fill="#1b222c" />
        <rect x="0" y="22" width="${Math.max(Math.round((stats.paidWholeTotal / maxVal) * 100) * 3.6, stats.paidWholeTotal > 0 ? 10 : 0)}" height="8" rx="4" fill="#f1f5f9" />
        <text x="0" y="52" fill="#cbd5e1" font-size="12" font-weight="600">Received From Others (\u20B9${stats.receivedFromOthers} settled · \u20B9${stats.awaitingFromOthers} open)</text>
        <rect x="0" y="58" width="360" height="8" rx="4" fill="#1b222c" />
        <rect x="0" y="58" width="${Math.max(Math.round((stats.receivedFromOthers / maxVal) * 100) * 3.6, stats.receivedFromOthers > 0 ? 10 : 0)}" height="8" rx="4" fill="#10b981" />
        <text x="0" y="88" fill="#cbd5e1" font-size="12" font-weight="600">Your Active Debt (\u20B9${stats.currentDebt})</text>
        <rect x="0" y="94" width="360" height="8" rx="4" fill="#1b222c" />
        <rect x="0" y="94" width="${Math.max(Math.round((stats.currentDebt / maxVal) * 100) * 3.6, stats.currentDebt > 0 ? 10 : 0)}" height="8" rx="4" fill="#ec4899" />
      </svg>

      <div class="section-bar" style="margin-top:8px;">
        <h2>Transaction History</h2>
        <span>${history.length} recent</span>
      </div>
      ${
        history.length
          ? history
              .map((h) => {
                const incoming = h.payerId === user.id;
                const peer = incoming ? getMemberName(h.debtorId) : getMemberName(h.payerId);
                return `
                  <div class="history-item">
                    <div>
                      <div style="font-weight:600;">${h.title}</div>
                      <div style="font-size:0.76rem; color:var(--text-muted);">${incoming ? "From " + peer : "To " + peer} · ${h.createdAt || "Recent"}</div>
                    </div>
                    <div style="text-align:right;">
                      <div style="font-weight:700; color:${incoming ? "var(--ok)" : "var(--accent)"};">${incoming ? "+" : "-"}\u20B9${h.amount}</div>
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

function renderSettingsTab(activeUser, isAdmin) {
  const cfg = getFirebaseConfig();
  return `
    <div>
      <div class="section-bar">
        <h2>UPI ID</h2>
        <span>@${activeUser.userId}</span>
      </div>
      <div class="line-block">
        <div class="field-group">
          <label for="settingsUpiInput">Your UPI ID (for receiving payments)</label>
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
                `<span class="chip ${m.id === activeUser.id ? "selected" : ""}">${m.name} (@${m.userId})${
                  isAdmin && m.id !== activeUser.id
                    ? `<button type="button" class="btn-ghost" style="border:none; color:inherit; padding:0 2px; cursor:pointer;" data-rm-member="${m.id}">×</button>`
                    : ""
                }</span>`
            )
            .join("")}
        </div>
        ${
          isAdmin
            ? `<div class="grid-2" style="margin-top:12px;"><input id="newMemberName" type="text" placeholder="Member name" /><button type="button" class="btn" id="addMemberBtn">Add Member</button></div>`
            : ""
        }
      </div>

      ${!isAdmin ? '<div class="line-block"><button type="button" class="btn btn-primary" id="unlockAdminBtn">Verify PIN</button></div>' : ""}

      ${
        isAdmin
          ? `
            <div class="section-bar">
              <h2>Room Sync &amp; Security</h2>
              <span>${syncMode === "cloud" ? (lastSyncError || "Cloud Live") : "Local Only"}</span>
            </div>
            <div class="line-block">
              <div class="action-row" style="margin-top:0; margin-bottom:12px;">
                <button type="button" class="btn btn-sm" id="changePinBtn">Change PIN</button>
                <button type="button" class="btn btn-ghost btn-sm" id="lockAdminBtn">Lock Admin</button>
              </div>
              <div class="field-group">
                <label for="syncRoomInput">Room ID</label>
                <input id="syncRoomInput" type="text" value="${state.groupCode || "hostel-circle"}" />
              </div>
              <div class="grid-2">
                <div class="field-group"><label for="syncApiKeyInput">API Key</label><input id="syncApiKeyInput" type="text" value="${cfg?.apiKey || ""}" /></div>
                <div class="field-group"><label for="syncProjectIdInput">Project ID</label><input id="syncProjectIdInput" type="text" value="${cfg?.projectId || ""}" /></div>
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
function render() {
  syncActiveSessionWithMembers();
  const root = document.getElementById("app");
  if (!state.session.loggedIn) {
    root.innerHTML = renderAuthScreen();
    bindAuthEvents();
    return;
  }

  const activeUser = state.members.find((m) => m.id === state.session.userId);
  if (!activeUser) {
    state.session = { ...defaultState.session };
    saveLocalOnly();
    root.innerHTML = renderAuthScreen();
    bindAuthEvents();
    return;
  }

  const isAdmin = activeUser.role === "admin" && isAdminUnlocked();
  const visibleDebts = isAdmin ? state.debts : state.debts.filter((d) => d.debtorId === activeUser.id || d.payerId === activeUser.id);
  const openDebts = visibleDebts.filter((d) => d.status !== "settled");
  const myOwe = openDebts.filter((d) => d.debtorId === activeUser.id).reduce((s, d) => s + d.amount, 0);
  const owedToMe = openDebts.filter((d) => d.payerId === activeUser.id).reduce((s, d) => s + d.amount, 0);

  const tabContent = {
    split: () => renderSplitTab(),
    dues: () => renderDuesTab(activeUser.id, isAdmin),
    profile: () => renderProfileTab(activeUser),
    settings: () => renderSettingsTab(activeUser, isAdmin),
  }[state.activeTab]?.() || "";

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
          ${TABS.map((t) => `<button type="button" class="nav-link ${state.activeTab === t.id ? "active" : ""}" data-nav="${t.id}">${t.label}${t.id === "dues" ? ` (${openDebts.length})` : ""}</button>`).join("")}
        </nav>
        <div class="header-controls">
          <button type="button" class="btn btn-ghost btn-sm" id="signOutBtn">Log Out</button>
          <button type="button" class="hamburger-btn" id="hamburgerBtn" aria-label="Toggle menu">${menuOpen ? "✕" : "☰"}</button>
        </div>
      </div>
    </header>

    <div class="drawer-backdrop ${menuOpen ? "open" : ""}" id="drawerBackdrop"></div>
    <aside class="nav-drawer ${menuOpen ? "open" : ""}" id="navDrawer">
      <div class="drawer-head">
        <div class="profile-row" style="border:none; padding:0; margin:0; gap:10px;">
          ${renderAvatar(activeUser)}
          <div>
            <div style="font-weight:700;">${activeUser.name}</div>
            <div style="font-size:0.78rem; color:var(--text-muted);">@${activeUser.userId}</div>
          </div>
        </div>
        <button type="button" class="hamburger-btn" id="closeDrawerBtn">✕</button>
      </div>
      ${TABS.map((t) => `<button type="button" class="drawer-link ${state.activeTab === t.id ? "active" : ""}" data-nav="${t.id}"><span>${t.drawerLabel}</span><span>${t.id === "dues" ? openDebts.length : "→"}</span></button>`).join("")}
    </aside>

    <main class="flow-wrap">
      ${(() => {
    const myAlerts = getUserUnreadAlerts(activeUser.id);
    const alertBanner = myAlerts.length
      ? `<div class="subtle-notice" style="border-left-color:var(--ok);">
          <div>
            <div style="font-size:0.74rem; font-weight:700; color:var(--ok); text-transform:uppercase; letter-spacing:0.04em;">Personal Alert (${myAlerts.length})</div>
            <div>${myAlerts[0].text}</div>
          </div>
          <div style="display:flex; gap:6px; flex-shrink:0;">
            <button type="button" class="btn btn-sm" id="openMyAlertBtn">View</button>
            <button type="button" class="btn btn-ghost btn-sm" id="dismissUserAlertsBtn">✕</button>
          </div>
        </div>`
      : "";
    const toastBanner = subtleAlertText
      ? `<div class="subtle-notice"><span>${subtleAlertText}</span><button type="button" class="btn btn-ghost btn-sm" id="dismissNoticeBtn">✕</button></div>`
      : "";
    return alertBanner + toastBanner;
  })()}
      ${state.activeTab === "dues" ? `<div class="summary-strip">
        <div class="stat-item"><div class="stat-label">You Owe</div><div class="stat-value owe">\u20B9${round2(myOwe)}</div></div>
        <div class="stat-item" style="text-align:right;"><div class="stat-label">Owed to You</div><div class="stat-value get">\u20B9${round2(owedToMe)}</div></div>
      </div>` : ""}
      ${tabContent}
    </main>
  `;

  bindMainEvents(activeUser);
  hydrateQrs();
}

function bindAuthEvents() {
  document.querySelectorAll("[data-role-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.session.pendingRole = btn.dataset.roleMode;
      saveLocalOnly();
      render();
    });
  });

  document.getElementById("memberLoginBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("memberLoginBtn");
    const email = (document.getElementById("authEmailInput")?.value || "").trim().toLowerCase();
    const rawHandle = (document.getElementById("authHandleInput")?.value || "").trim();
    const rawPwd = (document.getElementById("authPasswordInput")?.value || "").trim();

    if (!email || !email.includes("@")) return window.alert("Enter a valid email address.");
    const defPwd = defaultPasswordFromEmail(email);
    const handle = sanitizeHandle(rawHandle || defPwd);
    const password = rawPwd || defPwd;
    if (handle.length < 2) return window.alert("Enter a username of at least 2 characters.");

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Signing in...";
    }

    try {
      await refreshFromCloudOnce();
      let member = state.members.find((m) => (m.email || "").trim().toLowerCase() === email);

      if (member) {
        const matchesStored = member.passwordHash
          ? hashSecret(password) === member.passwordHash
          : password === (member.password || defaultPasswordFromEmail(member.email));
        if (!matchesStored) {
          return window.alert("Incorrect password. Default password is your email prefix before @.");
        }
        if (member.role === "admin" && !verifyAdminPin(`Enter 4-digit Admin PIN for ${ADMIN_EMAIL}:`)) return;
        member = {
          ...member,
          userId: !state.members.some((x) => x.id !== member.id && sanitizeHandle(x.userId) === handle) ? handle : member.userId,
          passwordHash: member.passwordHash || hashSecret(password),
          updatedAt: Date.now(),
        };
        state.members = state.members.map((m) => (m.id === member.id ? member : m));
      } else {
        if (state.members.some((x) => sanitizeHandle(x.userId) === handle)) {
          return window.alert(`@${handle} is already taken. Pick another username.`);
        }
        member = makeMemberRecord({
          userId: handle,
          name: rawHandle ? rawHandle.replace(/^@+/, "").trim() : defPwd.charAt(0).toUpperCase() + defPwd.slice(1),
          email,
          password,
          role: email === ADMIN_EMAIL ? "admin" : "member",
        });
        state.members.push(member);
      }

      state.session = { loggedIn: true, userId: member.id, role: member.role, pendingEmail: email, pendingName: handle, pendingRole: member.role };
      localDraft = loadUserDraft(member.id, state.members);
      saveState();
      await syncUserRecordsToFirestore(member);
      render();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = "Continue to Udhar";
      }
    }
  });

  document.getElementById("adminSignInBtn")?.addEventListener("click", async () => {
    const email = (document.getElementById("adminEmailInput")?.value || "").trim().toLowerCase();
    const pin = (document.getElementById("adminPinInput")?.value || "").trim();
    if (email !== ADMIN_EMAIL) return window.alert(`Only ${ADMIN_EMAIL} is authorized as Admin.`);
    if (pin !== getAdminPin()) return window.alert("Incorrect Admin PIN.");

    await refreshFromCloudOnce();
    sessionStorage.setItem(ADMIN_UNLOCK_KEY, "1");
    state.members = enforceAdminEmail(state.members);
    const admin = state.members.find((m) => m.role === "admin");

    state.session = { loggedIn: true, userId: admin.id, role: "admin", pendingEmail: "", pendingName: "", pendingRole: "admin" };
    localDraft = loadUserDraft(admin.id, state.members);
    saveState();
    render();
  });
}

function bindMainEvents(activeUser) {
  const root = document.getElementById("app");
  if (!root) return;
  if (root._click) root.removeEventListener("click", root._click);
  if (root._input) root.removeEventListener("input", root._input);
  if (root._change) root.removeEventListener("change", root._change);

  const currentUser = () => state.members.find((m) => m.id === activeUser.id) || activeUser;

  root._click = (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const me = currentUser();

    if (t.closest("#hamburgerBtn")) {
      menuOpen = !menuOpen;
      return render();
    }
    if (t.closest("#closeDrawerBtn") || t.closest("#drawerBackdrop")) {
      menuOpen = false;
      return render();
    }
    if (t.closest("#homeBrandBtn")) {
      menuOpen = false;
      state.activeTab = "split";
      saveLocalOnly();
      return render();
    }

    const nav = t.closest("[data-nav]");
    if (nav) {
      menuOpen = false;
      state.activeTab = nav.getAttribute("data-nav");
      saveLocalOnly();
      render();
      refreshFromCloudOnce().then(() => render());
      return;
    }

    if (t.closest("#signOutBtn")) {
      sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
      menuOpen = false;
      state.session = { ...defaultState.session };
      saveLocalOnly();
      return render();
    }

    if (t.closest("#dismissNoticeBtn")) {
      subtleAlertText = "";
      return render();
    }

    if (t.closest("#dismissUserAlertsBtn")) {
      const myAlerts = getUserUnreadAlerts(me.id);
      markAlertKeysSeen(me.id, myAlerts.map((a) => a.key));
      return render();
    }

    if (t.closest("#openMyAlertBtn")) {
      const myAlerts = getUserUnreadAlerts(me.id);
      markAlertKeysSeen(me.id, myAlerts.map((a) => a.key));
      state.activeTab = "dues";
      saveLocalOnly();
      return render();
    }

    if (t.closest("#enableNotifBtn")) {
      if (typeof Notification === "undefined") {
        return window.alert("System notifications are not supported in this browser.");
      }
      Notification.requestPermission().then((perm) => {
        notify(perm === "granted" ? "Personal split alerts enabled" : "Notification permission dismissed");
        render();
      });
      return;
    }

    const preset = t.closest("[data-preset-title]");
    if (preset) {
      localDraft.title = preset.getAttribute("data-preset-title") || "";
      saveUserDraft();
      return render();
    }

    const qtyBtn = t.closest("[data-enable-qty]");
    if (qtyBtn) {
      const it = localDraft.items[Number(qtyBtn.getAttribute("data-enable-qty"))];
      if (it) {
        it.showQty = true;
        saveUserDraft();
        render();
      }
      return;
    }

    const allBtn = t.closest("[data-toggle-all]");
    if (allBtn) {
      const it = localDraft.items[Number(allBtn.getAttribute("data-toggle-all"))];
      if (it) {
        const cur = getItemSharesMap(it, state.members);
        const allOne = state.members.length > 0 && state.members.every((m) => (cur[m.id] || 0) === 1);
        it.participants = allOne ? {} : Object.fromEntries(state.members.map((m) => [m.id, 1]));
        saveUserDraft();
        render();
      }
      return;
    }

    const pChip = t.closest("[data-toggle-p]");
    if (pChip) {
      const [iStr, mid] = (pChip.getAttribute("data-toggle-p") || "").split(":");
      const it = localDraft.items[Number(iStr)];
      if (it && mid) {
        const cur = getItemSharesMap(it, state.members);
        const next = ((cur[mid] || 0) + 1) % 6;
        if (next === 0) delete cur[mid];
        else cur[mid] = next;
        it.participants = cur;
        saveUserDraft();
        render();
      }
      return;
    }

    const resetP = t.closest("[data-reset-p]");
    if (resetP) {
      const it = localDraft.items[Number(resetP.getAttribute("data-reset-p"))];
      if (it) {
        it.participants = {};
        saveUserDraft();
        render();
      }
      return;
    }

    const rmItem = t.closest("[data-rm-item]");
    if (rmItem && localDraft.items.length > 1) {
      localDraft.items.splice(Number(rmItem.getAttribute("data-rm-item")), 1);
      saveUserDraft();
      return render();
    }

    if (t.closest("#addItemBtn")) {
      localDraft.items.push({ id: "i_" + Date.now(), name: "", qty: 1, price: 0, showQty: false, participants: Object.fromEntries(state.members.map((m) => [m.id, 1])) });
      saveUserDraft();
      return render();
    }

    if (t.closest("#saveSplitBtn")) return createDebts();

    const reqCash = t.closest("[data-req-cash]");
    if (reqCash) {
      const d = state.debts.find((x) => x.id === reqCash.getAttribute("data-req-cash"));
      if (d) {
        d.status = "cash_requested";
        d.updatedAt = Date.now();
        markAlertKeysSeen(me.id, [`cash:${d.id}`, `new:${d.id}`]);
        persistAndSync("Cash payment requested");
      }
      return;
    }

    const settle = t.closest("[data-settle-debt]");
    if (settle) {
      const d = state.debts.find((x) => x.id === settle.getAttribute("data-settle-debt"));
      if (d) {
        d.status = "settled";
        d.updatedAt = Date.now();
        persistAndSync(`Settled \u20B9${d.amount}`);
      }
      return;
    }

    const delDebt = t.closest("[data-del-debt]");
    if (delDebt) {
      state.debts = state.debts.filter((x) => x.id !== delDebt.getAttribute("data-del-debt"));
      return persistAndSync("Deleted entry");
    }

    const copyUpi = t.closest("[data-copy-upi]");
    if (copyUpi) {
      const val = copyUpi.getAttribute("data-copy-upi") || "";
      navigator.clipboard?.writeText(val).catch(() => {});
      return window.alert("UPI ID: " + val);
    }

    if (t.closest("#clearAvatarBtn")) {
      me.avatarDataUrl = "";
      me.avatarUrl = "";
      me.updatedAt = Date.now();
      return persistAndSync("Removed profile photo");
    }

    if (t.closest("#saveProfileBtn")) {
      const nameVal = (document.getElementById("profileNameInput")?.value || "").trim();
      const handleVal = sanitizeHandle(document.getElementById("profileUserIdInput")?.value || "");
      const upiVal = (document.getElementById("profileUpiInput")?.value || "").trim();
      const pwdVal = (document.getElementById("profilePasswordInput")?.value || "").trim();
      if (!nameVal) return window.alert("Display name cannot be empty.");
      if (handleVal && state.members.some((m) => m.id !== me.id && sanitizeHandle(m.userId) === handleVal)) {
        return window.alert(`@${handleVal} is already taken.`);
      }
      me.name = nameVal;
      if (handleVal) me.userId = handleVal;
      me.upiId = upiVal;
      if (pwdVal) me.passwordHash = hashSecret(pwdVal);
      me.updatedAt = Date.now();
      return persistAndSync("Profile saved");
    }

    if (t.closest("#saveSettingsUpiBtn")) {
      me.upiId = (document.getElementById("settingsUpiInput")?.value || "").trim();
      me.updatedAt = Date.now();
      return persistAndSync("UPI ID saved");
    }

    if (t.closest("#addMemberBtn")) {
      const inp = document.getElementById("newMemberName");
      const rawName = (inp?.value || "").trim();
      if (!rawName) return;
      const base = sanitizeHandle(rawName) || "member";
      let handle = base;
      let n = 2;
      while (state.members.some((m) => sanitizeHandle(m.userId) === handle)) handle = base + n++;
      state.members.push(makeMemberRecord({ userId: handle, name: rawName, password: handle }));
      if (inp) inp.value = "";
      return persistAndSync(`Added ${rawName}`);
    }

    const rmMem = t.closest("[data-rm-member]");
    if (rmMem) {
      const mid = rmMem.getAttribute("data-rm-member");
      if (mid && mid !== me.id) {
        state.members = state.members.filter((m) => m.id !== mid);
        return persistAndSync("Removed member");
      }
    }

    if (t.closest("#unlockAdminBtn") && verifyAdminPin()) return render();
    if (t.closest("#changePinBtn")) {
      const next = window.prompt("Enter new 4-digit Admin PIN:", getAdminPin());
      if (next && /^\d{4}$/.test(next.trim())) {
        setAdminPin(next.trim());
        notify("Updated Admin PIN");
      } else if (next !== null) {
        window.alert("PIN must be 4 digits.");
      }
      return;
    }
    if (t.closest("#lockAdminBtn")) {
      sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
      return render();
    }
    if (t.closest("#saveSyncBtn")) {
      state.groupCode = (document.getElementById("syncRoomInput")?.value || "").trim() || "hostel-circle";
      localStorage.setItem(
        SYNC_CFG_KEY,
        JSON.stringify({
          ...FIREBASE_CONFIG,
          apiKey: (document.getElementById("syncApiKeyInput")?.value || "").trim(),
          projectId: (document.getElementById("syncProjectIdInput")?.value || "").trim(),
        })
      );
      saveLocalOnly();
      initCloudSync();
      return render();
    }
    if (t.closest("#exportJsonBtn")) {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "udhar-backup.json";
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  root._input = (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    if (t.id === "billTitle") {
      localDraft.title = t.value;
      return saveUserDraft();
    }
    if (t.id === "billDue") {
      localDraft.dueDate = t.value;
      return saveUserDraft();
    }
    if (t.hasAttribute("data-item-name")) {
      const it = localDraft.items[Number(t.getAttribute("data-item-name"))];
      if (it) {
        it.name = t.value;
        saveUserDraft();
      }
    } else if (t.hasAttribute("data-item-qty")) {
      const it = localDraft.items[Number(t.getAttribute("data-item-qty"))];
      if (it) {
        it.qty = Math.max(1, Number(t.value) || 1);
        saveUserDraft();
      }
    } else if (t.hasAttribute("data-item-price")) {
      const it = localDraft.items[Number(t.getAttribute("data-item-price"))];
      if (it) {
        it.price = Math.max(0, Number(t.value) || 0);
        saveUserDraft();
      }
    }
  };

  root._change = async (e) => {
    const t = e.target instanceof Element ? e.target : null;
    if (!t) return;
    const me = currentUser();

    if (t.id === "billPayer") {
      localDraft.payerId = t.value;
      saveUserDraft();
      return render();
    }

    if (t.id === "profileAvatarInput" && t.files?.[0]) {
      const file = t.files[0];
      isUploadingPfp = true;
      render();
      try {
        let dataUrl = "";
        try {
          dataUrl = await compressAvatarFile(file, 180);
        } catch {
          dataUrl = await new Promise((res, rej) => {
            const r = new FileReader();
            r.onload = () => res(String(r.result || ""));
            r.onerror = rej;
            r.readAsDataURL(file);
          });
        }
        me.avatarDataUrl = dataUrl;
        me.updatedAt = Date.now();
        saveLocalOnly();
        if (cloudDocRef && syncMode === "cloud") {
          await setDoc(cloudDocRef, { members: state.members, updatedAt: Date.now() }, { merge: true }).catch((err) => {
            lastSyncError = err?.code || escapeHtml(err?.message) || "PFP sync issue";
          });
        }
        notify("Profile photo updated");
      } catch {
        window.alert("Could not read that image. Try another photo.");
      } finally {
        isUploadingPfp = false;
        render();
      }
      return;
    }

    if (t.hasAttribute("data-upload-qr") && t.files?.[0]) {
      const d = state.debts.find((x) => x.id === t.getAttribute("data-upload-qr"));
      if (!d) return;
      const reader = new FileReader();
      reader.onload = () => {
        d.fixedQrDataUrl = String(reader.result || "");
        d.updatedAt = Date.now();
        persistAndSync("Uploaded payment QR");
      };
      reader.readAsDataURL(t.files[0]);
    }
  };

  root.addEventListener("click", root._click);
  root.addEventListener("input", root._input);
  root.addEventListener("change", root._change);
}


document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && cloudDocRef && syncMode === "cloud") {
    refreshFromCloudOnce().then(() => render());
  }
});

window.addEventListener("focus", () => {
  if (cloudDocRef && syncMode === "cloud") {
    refreshFromCloudOnce().then(() => render());
  }
});

initCloudSync();
render();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/udhar-app/sw.js").catch(() => {});
  });
}


function initPortionClickAndFastSync() {
  const portionCounts = new Map();

  function getPortionCount(memberId) {
    return portionCounts.get(memberId) || 0;
  }

  function bumpPortionCount(memberId) {
    const next = getPortionCount(memberId) + 1;
    portionCounts.set(memberId, next);
    return next;
  }

  function computePortionDebt(unitPrice, count) {
    const price = Number(unitPrice) || 0;
    const portions = Math.max(0, Number(count) || 0);
    return typeof round2 === "function" ? round2(price * portions) : Number((price * portions).toFixed(2));
  }

  async function syncIndividualDoc(userObj) {
    try {
      if (!userObj || !userObj.id) return;
      if (typeof db !== "undefined" && typeof doc !== "undefined" && typeof setDoc !== "undefined") {
        const userDebts = Array.isArray(state?.debts)
          ? state.debts.filter((d) => d && (d.payerId === userObj.id || d.debtorId === userObj.id))
          : [];
        await setDoc(
          doc(db, "udhar_individual", String(userObj.id)),
          {
            userId: userObj.id,
            handle: userObj.handle || userObj.userId || "",
            name: userObj.name || "",
            groupId: state?.groupId || state?.activeGroup || "hostel-circle",
            roomId: state?.roomId || "main-room",
            debts: userDebts,
            updatedAt: Date.now()
          },
          { merge: true }
        );
      }
    } catch {}
  }

  // Expose helpers cleanly on window for UI handlers & debugging
  window.udharPortions = {
    get: getPortionCount,
    bump: bumpPortionCount,
    clear: () => portionCounts.clear(),
    calc: computePortionDebt,
    syncIndividual: syncIndividualDoc
  };

  // Purge orphaned debts directly on state without reassigning const saveLocalOnly
  if (typeof purgeOrphanedDebtsForRemovedMembers === "function") {
    purgeOrphanedDebtsForRemovedMembers();
  }

  // 1-second auto-sync & session guard interval
  if (!window.__udharOneSecSyncInterval) {
    window.__udharOneSecSyncInterval = setInterval(() => {
      try {
        if (typeof syncActiveSessionWithMembers === "function") {
          syncActiveSessionWithMembers();
        }
        if (typeof state !== "undefined" && state && state.session && state.session.loggedIn) {
          const activeMember = Array.isArray(state.members)
            ? state.members.find((m) => m && m.id === state.session.userId)
            : null;
          if (activeMember) {
            syncIndividualDoc(activeMember);
          }
        }
        if (typeof pullLatestState === "function" && navigator.onLine) {
          pullLatestState().catch(() => {});
        }
      } catch {}
    }, 1000);
  }
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initPortionClickAndFastSync, { once: true });
  } else {
    initPortionClickAndFastSync();
  }
}


function initBottomNavAndStatement() {
  if (document.getElementById("udharBottomNavStyle")) return;

  const style = document.createElement("style");
  style.id = "udharBottomNavStyle";
  style.textContent = `
    .udhar-bottom-nav {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      z-index: 45;
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      background: rgba(18, 18, 18, 0.96);
      backdrop-filter: blur(12px);
      border-top: 1px solid #283241;
      padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px));
    }
    .udhar-bnav-btn {
      appearance: none;
      border: 0;
      background: transparent;
      color: #94a3b8;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 3px;
      padding: 6px 4px;
      border-radius: 10px;
      font-size: 0.72rem;
      font-weight: 600;
      cursor: pointer;
      position: relative;
    }
    .udhar-bnav-btn.active {
      color: #ec4899;
      background: rgba(16, 185, 129, 0.14);
    }
    .udhar-bnav-badge {
      position: absolute;
      top: 3px;
      right: 18%;
      min-width: 16px;
      height: 16px;
      padding: 0 4px;
      border-radius: 999px;
      background: #ec4899;
      color: #fff;
      font-size: 0.65rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .udhar-statement-summary {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin-bottom: 14px;
    }
    .udhar-stmt-card {
      background: #181c24;
      border: 1px solid #283241;
      border-radius: 12px;
      padding: 10px;
    }
    .udhar-stmt-label {
      font-size: 0.72rem;
      color: #94a3b8;
      margin-bottom: 4px;
    }
    .udhar-stmt-val {
      font-size: 1rem;
      font-weight: 700;
    }
  `;
  document.head.appendChild(style);

  function renderStatementView() {
    const uid = state?.session?.userId;
    const debts = Array.isArray(state?.debts) ? state.debts : [];
    const insights = typeof computeUserInsights === "function"
      ? computeUserInsights(uid)
      : { paidWholeTotal: 0, receivedFromOthers: 0, awaitingFromOthers: 0, currentDebt: 0 };

    const fmt = (n) => (typeof formatRupees === "function" ? formatRupees(n) : String(Math.round((Number(n) || 0) * 100) / 100));
    const net = fmt((insights.awaitingFromOthers || 0) - (insights.currentDebt || 0));

    return `
      <div>
        <div class="section-bar">
          <h2>Account Statement</h2>
          <span style="font-size:0.78rem; color:#94a3b8;">${debts.length} entries</span>
        </div>

        <div class="udhar-statement-summary">
          <div class="udhar-stmt-card">
            <div class="udhar-stmt-label">Paid Whole Bill</div>
            <div class="udhar-stmt-val" style="color:#10b981;">₹${fmt(insights.paidWholeTotal)}</div>
          </div>
          <div class="udhar-stmt-card">
            <div class="udhar-stmt-label">You Owe (Debt)</div>
            <div class="udhar-stmt-val" style="color:#ec4899;">₹${fmt(insights.currentDebt)}</div>
          </div>
          <div class="udhar-stmt-card">
            <div class="udhar-stmt-label">Net Position</div>
            <div class="udhar-stmt-val" style="color:#f8fafc;">₹${net}</div>
          </div>
        </div>

        ${debts.length
          ? debts.map((d) => {
              const payerName = typeof getMemberName === "function" ? getMemberName(d.payerId) : d.payerId;
              const debtorName = typeof getMemberName === "function" ? getMemberName(d.debtorId) : d.debtorId;
              const isSettled = d.status === "settled";
              const tagColor = isSettled ? "#10b981" : d.debtorId === uid ? "#ec4899" : "#38bdf8";
              return `
                <div class="line-block" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                  <div>
                    <div style="font-weight:600; font-size:0.9rem;">${escapeHtml(d.title || "Shared Bill")}</div>
                    <div style="font-size:0.78rem; color:#94a3b8;">${escapeHtml(debtorName)} → ${escapeHtml(payerName)} · ${escapeHtml(d.createdAt || "")}</div>
                  </div>
                  <div style="text-align:right;">
                    <div style="font-weight:700; color:${tagColor};">₹${fmt(d.amount)}</div>
                    <div style="font-size:0.72rem; color:#94a3b8;">${isSettled ? "Settled" : "Pending"}</div>
                  </div>
                </div>
              `;
            }).join("")
          : `<div class="line-block" style="color:#94a3b8; font-size:0.86rem;">No bills or debts recorded yet.</div>`
        }
      </div>
    `;
  }

  function syncBottomNav() {
    if (typeof state === "undefined" || !state || !state.session || !state.session.loggedIn) {
      document.getElementById("udharBottomNav")?.remove();
      return;
    }

    const activeTab = state.activeTab || "split";
    const appEl = document.getElementById("app");
    if (appEl && activeTab === "statement") {
      const mainContainer = appEl.querySelector("main") || appEl.querySelector(".tab-panel") || appEl;
      if (mainContainer && !mainContainer.querySelector("[data-udhar-statement]")) {
        mainContainer.innerHTML = `<div data-udhar-statement="1" style="padding-bottom:76px;">${renderStatementView()}</div>`;
      }
    }

    const pendingCount = Array.isArray(state.debts) && state.session.userId
      ? state.debts.filter((d) => d && d.status !== "settled" && d.debtorId === state.session.userId).length
      : 0;

    let nav = document.getElementById("udharBottomNav");
    if (!nav) {
      nav = document.createElement("nav");
      nav.id = "udharBottomNav";
      nav.className = "udhar-bottom-nav";
      nav.setAttribute("aria-label", "Bottom Navigation");
      document.body.appendChild(nav);

      nav.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-bnav]");
        if (!btn) return;
        const nextTab = btn.getAttribute("data-bnav");
        if (!nextTab) return;
        if (typeof menuOpen !== "undefined") menuOpen = false;
        state.activeTab = nextTab;
        if (typeof saveLocalOnly === "function") saveLocalOnly();
        if (typeof render === "function") render();
      });
    }

    const items = [
      { id: "split", label: "Split", icon: "✂", badge: 0 },
      { id: "dues", label: "Dues", icon: "₹", badge: pendingCount },
      { id: "statement", label: "Statement", icon: "≡", badge: 0 },
      { id: "profile", label: "Profile", icon: "○", badge: 0 },
    ];

    nav.innerHTML = items.map((it) => `
      <button type="button" class="udhar-bnav-btn ${activeTab === it.id ? "active" : ""}" data-bnav="${it.id}">
        ${it.badge > 0 ? `<span class="udhar-bnav-badge">${it.badge}</span>` : ""}
        <span style="font-size:1rem; line-height:1;">${it.icon}</span>
        <span>${it.label}</span>
      </button>
    `).join("");
  }

  if (typeof render === "function" && !window.__udharBottomNavWrapped) {
    window.__udharBottomNavWrapped = true;
    const origRender = render;
    render = function wrappedRender(...args) {
      const res = origRender.apply(this, args);
      syncBottomNav();
      return res;
    };
  }

  syncBottomNav();
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initBottomNavAndStatement, { once: true });
  } else {
    initBottomNavAndStatement();
  }
}


function initThemeDemoAndUpiExample() {
  const THEME_KEY = "udhar_theme_mode_v1";
  const DEMO_UPI_ID = "9408719207@ybl";

  function applyThemeMode(mode) {
    const cleanMode = mode === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", cleanMode);
    document.body.setAttribute("data-theme", cleanMode);
    try {
      localStorage.setItem(THEME_KEY, cleanMode);
    } catch {}

    let styleEl = document.getElementById("udharLightThemeStyle");
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = "udharLightThemeStyle";
      styleEl.textContent = `
        html[data-theme="light"], body[data-theme="light"] {
          --bg-canvas: #f3f6f4 !important;
          --bg-surface: #ffffff !important;
          --bg-card: #ffffff !important;
          --bg-elevated: #eef3f0 !important;
          --text-primary: #0f172a !important;
          --text-secondary: #334155 !important;
          --text-muted: #64748b !important;
          --border: #d8e2dc !important;
          --border-strong: #cbd5e1 !important;
          --accent: #15803d !important;
          background-color: #f3f6f4 !important;
          color: #0f172a !important;
        }
        body[data-theme="light"] header,
        body[data-theme="light"] .topbar,
        body[data-theme="light"] .app-header,
        body[data-theme="light"] #app > div > header,
        body[data-theme="light"] #app > header {
          background: #ffffff !important;
          color: #0f172a !important;
          border-bottom: 1px solid #d8e2dc !important;
        }
        body[data-theme="light"] header *,
        body[data-theme="light"] .topbar *,
        body[data-theme="light"] .app-header * {
          color: #0f172a !important;
        }
        body[data-theme="light"] #hamburgerBtn,
        body[data-theme="light"] #signOutBtn,
        body[data-theme="light"] .udhar-hdr-toggle {
          background: #eef3f0 !important;
          color: #0f172a !important;
          border: 1px solid #cbd5e1 !important;
        }
        body[data-theme="light"] label {
          color: #334155 !important;
          font-weight: 600 !important;
        }
        body[data-theme="light"] .preset-pill,
        body[data-theme="light"] .chip,
        body[data-theme="light"] .btn-ghost {
          background: #ffffff !important;
          color: #1e293b !important;
          border: 1px solid #cbd5e1 !important;
        }
        body[data-theme="light"] .preset-pill.active,
        body[data-theme="light"] .chip.selected,
        body[data-theme="light"] .btn-primary {
          background: #15803d !important;
          color: #ffffff !important;
          border-color: #15803d !important;
        }
        body[data-theme="light"] .line-block,
        body[data-theme="light"] .card,
        body[data-theme="light"] .panel {
          background: #ffffff !important;
          color: #0f172a !important;
          border: 1px solid #d8e2dc !important;
          box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04) !important;
        }
        body[data-theme="light"] input,
        body[data-theme="light"] select,
        body[data-theme="light"] textarea {
          background: #f8faf9 !important;
          color: #0f172a !important;
          border: 1px solid #cbd5e1 !important;
        }
        body[data-theme="light"] .udhar-bottom-nav {
          background: rgba(255, 255, 255, 0.98) !important;
          border-top: 1px solid #d8e2dc !important;
        }
        body[data-theme="light"] .udhar-bnav-btn {
          color: #475569 !important;
        }
        body[data-theme="light"] .udhar-bnav-btn.active {
          color: #15803d !important;
          background: rgba(21, 128, 61, 0.12) !important;
        }
        body[data-theme="light"] .udhar-bnav-badge {
          background: #15803d !important;
        }
        .udhar-theme-toggle-btn {
          appearance: none;
          border: 1px solid #334155;
          background: rgba(30, 41, 59, 0.85);
          color: #f8fafc;
          border-radius: 999px;
          padding: 5px 10px;
          font-size: 0.74rem;
          font-weight: 600;
          cursor: pointer;
          line-height: 1.2;
        }
        body[data-theme="light"] .udhar-theme-toggle-btn {
          border-color: #cbd5e1;
          background: #e2e8f0;
          color: #0f172a;
        }
        .udhar-demo-btn {
          appearance: none;
          width: 100%;
          margin-top: 8px;
          padding: 10px 12px;
          border-radius: 10px;
          border: 1px dashed #ec4899;
          background: rgba(236, 72, 153, 0.08);
          color: #ec4899;
          font-size: 0.85rem;
          font-weight: 700;
          cursor: pointer;
        }
      `;
      document.head.appendChild(styleEl);
    }

    const btn = document.getElementById("udharThemeToggleBtn");
    if (btn) {
      btn.textContent = cleanMode === "light" ? "Dark" : "Light";
      btn.setAttribute("aria-label", cleanMode === "light" ? "Switch to dark theme" : "Switch to light theme");
    }
  }

  function ensureHeaderThemeToggle() {
    const appEl = document.getElementById("app");
    if (!appEl) return;
    const header =
      appEl.querySelector("header") ||
      appEl.querySelector(".topbar") ||
      appEl.querySelector(".app-header") ||
      appEl.firstElementChild;
    if (!header || header.querySelector("#udharThemeToggleBtn")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "udharThemeToggleBtn";
    btn.className = "udhar-theme-toggle-btn";
    btn.style.marginLeft = "auto";
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const current = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
      applyThemeMode(current === "light" ? "dark" : "light");
    });

    header.appendChild(btn);
    const saved = (() => {
      try {
        return localStorage.getItem(THEME_KEY) || "dark";
      } catch {
        return "dark";
      }
    })();
    applyThemeMode(saved);
  }

  function enterLocalOnlyDemo() {
    if (typeof state === "undefined" || !state) return;
    window.__udharDemoMode = true;
    const demoMembers = [
      { id: "demo_u1", userId: "vatsal", name: "Vatsal", email: "demo.vatsal@local.test", role: "admin", upiId: DEMO_UPI_ID },
      { id: "demo_u2", userId: "henil", name: "Henil", email: "demo.henil@local.test", role: "member", upiId: DEMO_UPI_ID },
      { id: "demo_u3", userId: "darshan", name: "Darshan", email: "demo.darshan@local.test", role: "member", upiId: DEMO_UPI_ID },
    ];
    state.members = demoMembers;
    state.debts = [
      {
        id: "demo_d1",
        title: "Snacks & Chai",
        payerId: "demo_u1",
        debtorId: "demo_u2",
        amount: 45,
        itemsBreakdown: ["Snacks 3x (₹45)"],
        dueDate: "2026-12-02",
        createdAt: "2026-11-30",
        status: "pending",
        updatedAt: Date.now(),
      },
      {
        id: "demo_d2",
        title: "Snacks & Chai",
        payerId: "demo_u1",
        debtorId: "demo_u3",
        amount: 30,
        itemsBreakdown: ["Snacks 2x (₹30)"],
        dueDate: "2026-12-02",
        createdAt: "2026-11-30",
        status: "pending",
        updatedAt: Date.now(),
      },
    ];
    state.session = {
      loggedIn: true,
      userId: "demo_u1",
      role: "admin",
      isDemo: true,
      pendingEmail: "",
      pendingName: "Vatsal",
      pendingRole: "admin",
    };
    if (typeof localDraft !== "undefined" && typeof makeEmptyDraft === "function") {
      localDraft = makeEmptyDraft(state.members);
    }
    if (typeof render === "function") {
      render();
    }
  }

  function ensureLoginDemoButton() {
    if (typeof state !== "undefined" && state?.session?.loggedIn) {
      document.getElementById("udharLoginDemoBtn")?.remove();
      return;
    }
    const appEl = document.getElementById("app");
    if (!appEl || appEl.querySelector("#udharLoginDemoBtn")) return;

    const anchorBtn =
      document.getElementById("memberLoginBtn") ||
      document.getElementById("adminSignInBtn") ||
      appEl.querySelector("button[type=\"submit\"]") ||
      appEl.querySelector("button");

    const demoBtn = document.createElement("button");
    demoBtn.type = "button";
    demoBtn.id = "udharLoginDemoBtn";
    demoBtn.className = "udhar-demo-btn";
    demoBtn.textContent = "Try Local Demo (No Firebase Save)";
    demoBtn.addEventListener("click", (e) => {
      e.preventDefault();
      enterLocalOnlyDemo();
    });

    if (anchorBtn && anchorBtn.parentElement) {
      anchorBtn.parentElement.insertBefore(demoBtn, anchorBtn.nextSibling);
    } else {
      appEl.appendChild(demoBtn);
    }
  }

  // Ensure buildUpiLink uses 9408719207@ybl as fallback UPI example when no payer UPI is set
  if (typeof buildUpiLink === "function" && !window.__udharDemoUpiWrapped) {
    window.__udharDemoUpiWrapped = true;
    const origBuildUpi = buildUpiLink;
    buildUpiLink = function wrappedBuildUpiLink(debt) {
      const link = origBuildUpi(debt);
      if (link) return link;
      const amt = Math.max(1, Math.round(Number(debt?.amount || 15)));
      const pn = typeof getMemberName === "function" ? getMemberName(debt?.payerId) : "Vatsal";
      return `upi://pay?pa=${encodeURIComponent(DEMO_UPI_ID)}&pn=${encodeURIComponent(pn || "Vatsal")}&am=${amt}&cu=INR`;
    };
  }

  // Keep local demo sessions strictly off Firebase cloud writes
  if (typeof persistAndSync === "function" && !window.__udharDemoSyncGuard) {
    window.__udharDemoSyncGuard = true;
    const origPersist = persistAndSync;
    persistAndSync = function guardedPersistAndSync(msg = "") {
      if (window.__udharDemoMode || state?.session?.isDemo) {
        if (typeof notify === "function") notify(msg ? `${msg} (Local Demo)` : "Local Demo updated");
        if (typeof render === "function") render();
        return;
      }
      return origPersist.apply(this, arguments);
    };
  }

  const savedTheme = (() => {
    try {
      return localStorage.getItem(THEME_KEY) || "dark";
    } catch {
      return "dark";
    }
  })();
  applyThemeMode(savedTheme);
  ensureHeaderThemeToggle();
  ensureLoginDemoButton();

  if (typeof render === "function" && !window.__udharThemeDemoRenderWrapped) {
    window.__udharThemeDemoRenderWrapped = true;
    const prevRender = render;
    render = function wrappedThemeDemoRender(...args) {
      const out = prevRender.apply(this, args);
      ensureHeaderThemeToggle();
      ensureLoginDemoButton();
      return out;
    };
  }
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initThemeDemoAndUpiExample, { once: true });
  } else {
    initThemeDemoAndUpiExample();
  }
}
if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCleanUdharChrome, { once: true });
  } else {
    initCleanUdharChrome();
  }
}
if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCleanUdharChrome, { once: true });
  } else {
    initCleanUdharChrome();
  }
}
if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initHighContrastAndRoomGuard, { once: true });
  } else {
    initHighContrastAndRoomGuard();
  }
}


function initRefinedUdharUi() {
  const THEME_KEY = "udhar_theme_mode_v1";
  const DEMO_UPI_ID = "9408719207@ybl";
  const ROOM_INVITE_CODE = "HOSTEL2026";

  function applyTheme(mode) {
    const clean = mode === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", clean);
    document.body.setAttribute("data-theme", clean);
    try { localStorage.setItem(THEME_KEY, clean); } catch {}
    const btn = document.getElementById("udharHdrThemeBtn");
    if (btn) btn.textContent = clean === "light" ? "Dark" : "Light";
  }

  let style = document.getElementById("udharRefinedUiStyle");
  if (!style) {
    style = document.createElement("style");
    style.id = "udharRefinedUiStyle";
    style.textContent = `
      :root {
        --ud-radius: 14px;
        --ud-radius-sm: 10px;
      }
      body {
        letter-spacing: -0.01em;
        -webkit-font-smoothing: antialiased;
      }
      .line-block, .card, .panel {
        border-radius: var(--ud-radius) !important;
        transition: border-color 0.16s ease, transform 0.14s ease, background-color 0.16s ease;
      }
      input, select, textarea {
        border-radius: var(--ud-radius-sm) !important;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }
      input:focus, select:focus, textarea:focus {
        outline: none !important;
        border-color: #10b981 !important;
        box-shadow: 0 0 0 3px rgba(16, 185, 129, 0.16) !important;
      }
      button, .btn, .chip, .preset-pill {
        border-radius: var(--ud-radius-sm) !important;
        transition: transform 0.1s ease, background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
      }
      button:active, .btn:active, .chip:active, .preset-pill:active {
        transform: scale(0.98);
      }
      .udhar-hdr-toggle {
        appearance: none;
        border: 1px solid rgba(148, 163, 184, 0.28);
        background: rgba(255, 255, 255, 0.06);
        color: #f1f5f9;
        border-radius: 999px !important;
        padding: 5px 12px;
        font-size: 0.75rem;
        font-weight: 600;
        cursor: pointer;
        white-space: nowrap;
      }
      .udhar-hdr-toggle:hover {
        border-color: rgba(16, 185, 129, 0.6);
      }

      /* Dark theme polish */
      body:not([data-theme="light"]) .line-block,
      body:not([data-theme="light"]) .card,
      body:not([data-theme="light"]) .panel {
        background: #151921 !important;
        border: 1px solid #232a38 !important;
      }

      /* Light theme polish with distinct soft sage-mint header & high contrast */
      html[data-theme="light"], body[data-theme="light"] {
        --bg-canvas: #f4f7f5 !important;
        --bg-surface: #ffffff !important;
        --bg-card: #ffffff !important;
        --bg-elevated: #edf3ef !important;
        --text-primary: #0f172a !important;
        --text-secondary: #334155 !important;
        --text-muted: #475569 !important;
        --border: #dce6e0 !important;
        --border-strong: #cbd5e1 !important;
        --accent: #15803d !important;
        background-color: #f4f7f5 !important;
        color: #0f172a !important;
      }
      body[data-theme="light"] header,
      body[data-theme="light"] .topbar,
      body[data-theme="light"] .app-header {
        background: linear-gradient(180deg, #e5f1ea 0%, #d8eae0 100%) !important;
        color: #0f172a !important;
        border-bottom: 1px solid #bdd6c8 !important;
      }
      body[data-theme="light"] header *,
      body[data-theme="light"] .topbar *,
      body[data-theme="light"] .app-header * {
        color: #0f172a !important;
      }
      body[data-theme="light"] #hamburgerBtn,
      body[data-theme="light"] #signOutBtn,
      body[data-theme="light"] .udhar-hdr-toggle {
        background: #ffffff !important;
        color: #0f172a !important;
        border: 1px solid #bdd6c8 !important;
      }
      body[data-theme="light"] label,
      body[data-theme="light"] .muted,
      body[data-theme="light"] .text-muted,
      body[data-theme="light"] small,
      body[data-theme="light"] [class*="progress"] span,
      body[data-theme="light"] [class*="bar"] span {
        color: #1e293b !important;
      }
      body[data-theme="light"] .line-block,
      body[data-theme="light"] .card,
      body[data-theme="light"] .panel {
        background: #ffffff !important;
        color: #0f172a !important;
        border: 1px solid #dce6e0 !important;
        box-shadow: 0 2px 8px rgba(15, 23, 42, 0.04) !important;
      }
      body[data-theme="light"] input,
      body[data-theme="light"] select,
      body[data-theme="light"] textarea {
        background: #f9fbfa !important;
        color: #0f172a !important;
        border: 1px solid #cbd5e1 !important;
      }
      body[data-theme="light"] .preset-pill,
      body[data-theme="light"] .chip,
      body[data-theme="light"] .btn-ghost {
        background: #ffffff !important;
        color: #0f172a !important;
        border: 1px solid #cbd5e1 !important;
      }
      body[data-theme="light"] .preset-pill.active,
      body[data-theme="light"] .chip.selected,
      body[data-theme="light"] .btn-primary {
        background: #15803d !important;
        color: #ffffff !important;
        border-color: #15803d !important;
      }

      /* Bottom navigation bar */
      .udhar-bottom-nav {
        position: fixed;
        left: 0;
        right: 0;
        bottom: 0;
        z-index: 45;
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        background: rgba(18, 21, 28, 0.96);
        backdrop-filter: blur(14px);
        border-top: 1px solid #232a38;
        padding: 6px 8px calc(6px + env(safe-area-inset-bottom, 0px));
      }
      body[data-theme="light"] .udhar-bottom-nav {
        background: rgba(255, 255, 255, 0.98) !important;
        border-top: 1px solid #dce6e0 !important;
      }
      .udhar-bnav-btn {
        appearance: none;
        border: 0;
        background: transparent;
        color: #94a3b8;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 3px;
        padding: 6px 4px;
        font-size: 0.72rem;
        font-weight: 600;
        cursor: pointer;
        position: relative;
      }
      body[data-theme="light"] .udhar-bnav-btn {
        color: #475569 !important;
      }
      .udhar-bnav-btn.active {
        color: #10b981;
        background: rgba(16, 185, 129, 0.14);
      }
      body[data-theme="light"] .udhar-bnav-btn.active {
        color: #15803d !important;
        background: rgba(21, 128, 61, 0.12) !important;
      }
      .udhar-bnav-badge {
        position: absolute;
        top: 3px;
        right: 18%;
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        border-radius: 999px !important;
        background: #10b981;
        color: #fff;
        font-size: 0.65rem;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      body[data-theme="light"] .udhar-bnav-badge {
        background: #15803d !important;
      }
      .udhar-demo-btn {
        appearance: none;
        width: 100%;
        margin-top: 8px;
        padding: 10px 12px;
        border: 1px dashed #10b981;
        background: rgba(16, 185, 129, 0.08);
        color: #10b981;
        font-size: 0.84rem;
        font-weight: 700;
        cursor: pointer;
      }
      .udhar-invite-wrap {
        margin: 8px 0 10px;
      }
      .udhar-invite-input {
        width: 100%;
        box-sizing: border-box;
        padding: 9px 11px;
        border: 1px solid #334155;
        font-size: 0.85rem;
      }
    `;
    document.head.appendChild(style);
  }

  function syncHeaderAndLoginControls() {
    document.querySelectorAll("#udharThemeToggleBtn").forEach((el) => el.remove());

    const appEl = document.getElementById("app");
    if (!appEl) return;

    const logoutBtn = document.getElementById("signOutBtn");
    const header = logoutBtn ? logoutBtn.closest("header, .topbar, .app-header, div") : appEl.querySelector("header");
    if (header && !header.querySelector("#udharHdrThemeBtn")) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.id = "udharHdrThemeBtn";
      btn.className = "udhar-hdr-toggle";
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const cur = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
        applyTheme(cur === "light" ? "dark" : "light");
      });
      if (logoutBtn && logoutBtn.parentElement) {
        logoutBtn.parentElement.insertBefore(btn, logoutBtn);
        const topRow = logoutBtn.closest("header") || logoutBtn.parentElement.parentElement;
        if (topRow) topRow.classList.add("app-header");
      } else {
        header.appendChild(btn);
      }
    }

    const saved = (() => {
      try { return localStorage.getItem(THEME_KEY) || "dark"; } catch { return "dark"; }
    })();
    applyTheme(saved);

    if (typeof state === "undefined" || !state || !state.session || !state.session.loggedIn) {
      document.getElementById("udharBottomNav")?.remove();

      const loginBtn = document.getElementById("memberLoginBtn");
      if (loginBtn && loginBtn.parentElement && !document.getElementById("udharInviteWrap")) {
        const wrap = document.createElement("div");
        wrap.id = "udharInviteWrap";
        wrap.className = "udhar-invite-wrap";
        wrap.innerHTML = `
          <label for="udharRoomInviteInput" style="display:block; font-size:0.78rem; margin-bottom:4px;">Room Invite Code (for new members only)</label>
          <input id="udharRoomInviteInput" class="udhar-invite-input" type="text" placeholder="Enter room invite code" autocomplete="off" />
        `;
        loginBtn.parentElement.insertBefore(wrap, loginBtn);
      }

      if (!appEl.querySelector("#udharLoginDemoBtn")) {
        const anchor = document.getElementById("memberLoginBtn") || appEl.querySelector("button");
        const demoBtn = document.createElement("button");
        demoBtn.type = "button";
        demoBtn.id = "udharLoginDemoBtn";
        demoBtn.className = "udhar-demo-btn";
        demoBtn.textContent = "Try Local Demo (No Firebase Save)";
        demoBtn.addEventListener("click", (e) => {
          e.preventDefault();
          window.__udharDemoMode = true;
          state.members = [
            { id: "demo_1", userId: "vatsal", name: "Vatsal", email: "demo1@local.test", role: "admin", upiId: DEMO_UPI_ID },
            { id: "demo_2", userId: "henil", name: "Henil", email: "demo2@local.test", role: "member", upiId: DEMO_UPI_ID },
            { id: "demo_3", userId: "darshan", name: "Darshan", email: "demo3@local.test", role: "member", upiId: DEMO_UPI_ID },
          ];
          state.debts = [
            { id: "demo_d1", title: "Snacks", payerId: "demo_1", debtorId: "demo_2", amount: 45, dueDate: "2026-12-02", createdAt: "2026-11-30", status: "pending", updatedAt: Date.now() },
            { id: "demo_d2", title: "Snacks", payerId: "demo_1", debtorId: "demo_3", amount: 30, dueDate: "2026-12-02", createdAt: "2026-11-30", status: "pending", updatedAt: Date.now() },
          ];
          state.session = { loggedIn: true, userId: "demo_1", role: "admin", isDemo: true, pendingEmail: "", pendingName: "Vatsal", pendingRole: "admin" };
          if (typeof makeEmptyDraft === "function") localDraft = makeEmptyDraft(state.members);
          if (typeof render === "function") render();
        });
        if (anchor && anchor.parentElement) anchor.parentElement.insertBefore(demoBtn, anchor.nextSibling);
        else appEl.appendChild(demoBtn);
      }
      return;
    }

    document.getElementById("udharLoginDemoBtn")?.remove();
    document.getElementById("udharInviteWrap")?.remove();

    // Only show the You Owe / Owed to You summary strip on the Dues tab
    const activeTab = state.activeTab || "split";
    for (const node of appEl.querySelectorAll("div, section")) {
      const txt = (node.textContent || "").trim();
      if (txt.startsWith("You Owe") && txt.includes("Owed to You") && txt.length < 140) {
        node.style.display = activeTab === "dues" ? "" : "none";
        break;
      }
    }

    // Personal-only statement when on the statement tab
    if (activeTab === "statement") {
      const target = appEl.querySelector("main") || appEl.querySelector(".tab-panel") || appEl;
      if (target && !target.querySelector("[data-udhar-personal-stmt]")) {
        const uid = state.session.userId;
        const myDebts = uid
          ? (Array.isArray(state.debts) ? state.debts : []).filter((d) => d && (d.debtorId === uid || d.payerId === uid))
          : [];
        const fmt = (n) => (typeof formatRupees === "function" ? formatRupees(n) : String(Math.round((Number(n) || 0) * 100) / 100));
        target.innerHTML = `
          <div data-udhar-personal-stmt="1" style="padding-bottom:78px;">
            <div class="section-bar">
              <h2>My History</h2>
              <span style="font-size:0.78rem; color:#64748b;">${myDebts.length} entries</span>
            </div>
            ${myDebts.length
              ? myDebts.map((d) => {
                  const payerName = typeof getMemberName === "function" ? getMemberName(d.payerId) : d.payerId;
                  const debtorName = typeof getMemberName === "function" ? getMemberName(d.debtorId) : d.debtorId;
                  const isSettled = d.status === "settled";
                  const iOwe = d.debtorId === uid && d.payerId !== uid;
                  const color = isSettled ? "#16a34a" : iOwe ? "#dc2626" : "#0284c7";
                  return `
                    <div class="line-block" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">
                      <div>
                        <div style="font-weight:600; font-size:0.9rem;">${escapeHtml(d.title || "Shared Bill")}</div>
                        <div style="font-size:0.78rem; color:#64748b;">${iOwe ? "You Owe" : "Owed to You"} · ${escapeHtml(debtorName)} → ${escapeHtml(payerName)} · ${escapeHtml(d.createdAt || "")}</div>
                      </div>
                      <div style="text-align:right;">
                        <div style="font-weight:700; color:${color};">${iOwe ? "-" : "+"}₹${fmt(d.amount)}</div>
                        <div style="font-size:0.72rem; color:#64748b;">${isSettled ? "Settled" : "Pending"}</div>
                      </div>
                    </div>
                  `;
                }).join("")
              : `<div class="line-block" style="color:#64748b; font-size:0.86rem;">No personal debts or history yet.</div>`
            }
          </div>
        `;
      }
    }

    const pendingCount = Array.isArray(state.debts) && state.session.userId
      ? state.debts.filter((d) => d && d.status !== "settled" && d.debtorId === state.session.userId).length
      : 0;

    let nav = document.getElementById("udharBottomNav");
    if (!nav) {
      nav = document.createElement("nav");
      nav.id = "udharBottomNav";
      nav.className = "udhar-bottom-nav";
      nav.setAttribute("aria-label", "Bottom Navigation");
      document.body.appendChild(nav);

      nav.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-bnav]");
        if (!btn) return;
        const nextTab = btn.getAttribute("data-bnav");
        if (!nextTab) return;
        if (typeof menuOpen !== "undefined") menuOpen = false;
        state.activeTab = nextTab;
        if (typeof saveLocalOnly === "function") saveLocalOnly();
        if (typeof render === "function") render();
      });
    }

    const tabs = [
      { id: "split", label: "Split", icon: "✂", badge: 0 },
      { id: "dues", label: "Dues", icon: "₹", badge: pendingCount },
      { id: "statement", label: "Statement", icon: "≡", badge: 0 },
      { id: "profile", label: "Profile", icon: "○", badge: 0 },
    ];

    nav.innerHTML = tabs.map((t) => `
      <button type="button" class="udhar-bnav-btn ${activeTab === t.id ? "active" : ""}" data-bnav="${t.id}">
        ${t.badge > 0 ? `<span class="udhar-bnav-badge">${t.badge}</span>` : ""}
        <span style="font-size:1rem; line-height:1;">${t.icon}</span>
        <span>${t.label}</span>
      </button>
    `).join("");
  }

  const origAlert = window.alert.bind(window);
  if (!window.__udharInviteGuardInstalled) {
    window.__udharInviteGuardInstalled = true;
    document.addEventListener(
      "click",
      async (e) => {
        const btn = e.target instanceof Element ? e.target.closest("#memberLoginBtn") : null;
        if (!btn || btn.dataset.verifiedPass === "1" || typeof state === "undefined" || !state) return;

        const email = (document.getElementById("authEmailInput")?.value || "").trim().toLowerCase();
        if (!email || !email.includes("@")) return;

        e.preventDefault();
        e.stopImmediatePropagation();

        let isRegistered =
          Array.isArray(state.members) &&
          state.members.some((m) => m && (m.email || "").trim().toLowerCase() === email);

        if (!isRegistered && typeof refreshFromCloudOnce === "function") {
          try {
            await refreshFromCloudOnce();
            isRegistered =
              Array.isArray(state.members) &&
              state.members.some((m) => m && (m.email || "").trim().toLowerCase() === email);
          } catch {}
        }

        if (!isRegistered && typeof cloudDocRef !== "undefined" && cloudDocRef) {
          try {
            const userSnap = await getDoc(doc(cloudDocRef.firestore, "udhar_users", email));
            if (userSnap.exists()) {
              isRegistered = true;
              const uData = userSnap.data() || {};
              if (!state.members.some((m) => m && (m.email || "").trim().toLowerCase() === email)) {
                state.members.push(
                  makeMemberRecord({
                    id: uData.id,
                    userId: uData.userId || sanitizeHandle(email.split("@")[0]),
                    name: uData.name || email.split("@")[0],
                    email,
                    role: email === ADMIN_EMAIL ? "admin" : (uData.role || "member"),
                    upiId: uData.upiId || "",
                    avatarDataUrl: uData.avatarDataUrl || "",
                  })
                );
              }
            }
          } catch {}
        }

        if (!isRegistered) {
          const codeVal = (document.getElementById("udharRoomInviteInput")?.value || "").trim().toUpperCase();
          if (codeVal !== ROOM_INVITE_CODE) {
            origAlert("This email is not registered in this room yet. Enter the Room Invite Code or ask the Admin to add you.");
            return;
          }
        }

        btn.dataset.verifiedPass = "1";
        btn.click();
        delete btn.dataset.verifiedPass;
      },
      true
    );
  }

  if (typeof persistAndSync === "function" && !window.__udharDemoPersistGuard) {
    window.__udharDemoPersistGuard = true;
    const origPersist = persistAndSync;
    persistAndSync = function guardedPersist(msg = "") {
      if (window.__udharDemoMode || state?.session?.isDemo) {
        if (typeof notify === "function") notify(msg ? `${msg} (Local Demo)` : "Local Demo updated");
        if (typeof render === "function") render();
        return;
      }
      return origPersist.apply(this, arguments);
    };
  }

  if (typeof render === "function" && !window.__udharRefinedRenderWrapped) {
    window.__udharRefinedRenderWrapped = true;
    const origRender = render;
    render = function wrappedRefinedRender(...args) {
      const out = origRender.apply(this, args);
      syncHeaderAndLoginControls();
      return out;
    };
  }

  syncHeaderAndLoginControls();
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initRefinedUdharUi, { once: true });
  } else {
    initRefinedUdharUi();
  }
}


function initMagpiePolishAndPfpFix() {
  let style = document.getElementById("udharMagpiePolishStyle");
  if (!style) {
    style = document.createElement("style");
    style.id = "udharMagpiePolishStyle";
    style.textContent = `
      .line-block, .card, .panel {
        border-radius: 18px !important;
        padding: 14px !important;
      }
      input, select, textarea {
        border-radius: 12px !important;
      }
      button, .btn, .chip, .preset-pill {
        border-radius: 12px !important;
      }
      .udhar-bottom-nav {
        left: 14px !important;
        right: 14px !important;
        bottom: 12px !important;
        border-radius: 22px !important;
        grid-template-columns: repeat(4, 1fr) !important;
        padding: 6px !important;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22) !important;
      }
      .udhar-bnav-btn {
        border-radius: 16px !important;
        padding: 7px 6px !important;
      }
      .udhar-pfp-img {
        width: 54px;
        height: 54px;
        border-radius: 999px;
        object-fit: cover;
        display: block;
        border: 2px solid rgba(16, 185, 129, 0.45);
      }
    `;
    document.head.appendChild(style);
  }

  async function compressSquarePfp(file, size = 160, quality = 0.72) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith("image/")) {
        reject(new Error("Please choose a valid image file."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read image file."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Could not decode image."));
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext("2d");
          if (!ctx) return reject(new Error("Canvas unavailable."));
          const minSide = Math.min(img.width, img.height);
          const sx = Math.max(0, Math.floor((img.width - minSide) / 2));
          const sy = Math.max(0, Math.floor((img.height - minSide) / 2));
          ctx.clearRect(0, 0, size, size);
          ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.src = String(reader.result || "");
      };
      reader.readAsDataURL(file);
    });
  }

  function refreshPfpPreviews(dataUrl, memberId) {
    if (!dataUrl || typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return;
    document.querySelectorAll("img").forEach((img) => {
      const alt = (img.getAttribute("alt") || "").toLowerCase();
      if (alt.includes("avatar") || alt.includes("pfp") || alt.includes("profile") || img.classList.contains("udhar-pfp-img")) {
        img.src = dataUrl;
        img.classList.add("udhar-pfp-img");
      }
    });
    if (memberId && typeof state !== "undefined" && Array.isArray(state.members)) {
      state.members = state.members.map((m) => (m && m.id === memberId ? { ...m, avatarDataUrl: dataUrl, updatedAt: Date.now() } : m));
    }
  }

  if (!window.__udharPfpChangeBound) {
    window.__udharPfpChangeBound = true;
    document.addEventListener("change", async (e) => {
      const input = e.target instanceof HTMLInputElement ? e.target : null;
      if (!input || input.type !== "file") return;
      const file = input.files && input.files[0];
      if (!file) return;

      try {
        const dataUrl = await compressSquarePfp(file, 160, 0.72);
        const uid = state?.session?.userId;
        refreshPfpPreviews(dataUrl, uid);

        // Also update any profile avatar data attribute or hidden input if present
        const hiddenOrAttr = document.querySelector("[data-avatar-url]");
        if (hiddenOrAttr) hiddenOrAttr.setAttribute("data-avatar-url", dataUrl);

        if (uid && Array.isArray(state?.members)) {
          const updatedMember = state.members.find((m) => m && m.id === uid);
          if (typeof saveState === "function") saveState();
          else if (typeof saveLocalOnly === "function") saveLocalOnly();
          if (updatedMember && typeof syncUserRecordsToFirestore === "function") {
            syncUserRecordsToFirestore(updatedMember).catch(() => {});
          }
        }
        if (typeof notify === "function") notify("Profile photo updated");
      } catch (err) {
        if (typeof window.alert === "function") window.alert(err?.message || "Failed to update profile photo.");
      }
    }, true);
  }
}

if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initMagpiePolishAndPfpFix, { once: true });
  } else {
    initMagpiePolishAndPfpFix();
  }
}


function initDirectRenderPolish() {
  if (document.getElementById("udharDirectRenderStyle")) return;
  const st = document.createElement("style");
  st.id = "udharDirectRenderStyle";
  st.textContent = `
    .line-block, .card, .panel, .history-item {
      border-radius: 18px !important;
    }
    input, select, textarea, button, .btn, .chip, .preset-pill {
      border-radius: 12px !important;
    }
    .udhar-bottom-nav {
      left: 14px !important;
      right: 14px !important;
      bottom: 12px !important;
      border-radius: 22px !important;
      padding: 6px !important;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22) !important;
    }
    .udhar-bnav-btn {
      border-radius: 16px !important;
    }
  `;
  document.head.appendChild(st);
}
if (typeof window !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initDirectRenderPolish, { once: true });
  } else {
    initDirectRenderPolish();
  }
}
