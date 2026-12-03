window.addEventListener("error", (ev) => {
  const root = document.getElementById("app") || document.body;
  if (root && !root.innerHTML.trim()) {
    root.innerHTML = '<div style="padding:20px;font-family:sans-serif;color:#f8fafc;background:#0d0e14;min-height:100vh;"><h3>Udhar Startup Error</h3><pre style="white-space:pre-wrap;color:#fda4af;">' + String(ev.message || ev.error || "Unknown error") + '</pre></div>';
  }
});
window.addEventListener("unhandledrejection", (ev) => {
  const root = document.getElementById("app") || document.body;
  if (root && !root.innerHTML.trim()) {
    root.innerHTML = '<div style="padding:20px;font-family:sans-serif;color:#f8fafc;background:#0d0e14;min-height:100vh;"><h3>Udhar Async Error</h3><pre style="white-space:pre-wrap;color:#fda4af;">' + String(ev.reason?.message || ev.reason || "Promise rejected") + '</pre></div>';
  }
});

import QRCode from "qrcode";
import "./style.css";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc, onSnapshot, setDoc } from "firebase/firestore";

const STORAGE_KEY = "udhar_ledger_v8";
const ADMIN_EMAIL = "vatsalgame28@gmail.com";
const DRAFT_PREFIX = "udhar_draft_v8_";
const LOCAL_PFP_PREFIX = "udhar_local_pfp_v1_";
const SYNC_CFG_KEY = "udhar_firebase_cfg_v1";
const ADMIN_PIN_KEY = "udhar_admin_pin_v1";
const ADMIN_UNLOCK_KEY = "udhar_admin_unlocked_v1";
const INVITE_CODES_KEY = "udhar_admin_invites_v1";
const THEME_KEY = "udhar_theme_mode_v1";
const PALETTE_KEY = "udhar_palette_v1";
const DEMO_UPI_ID = "9408719207@ybl";

const PALETTES = {
  amethyst: {
    label: "Amethyst",
    accent: "#a855f7",
    accentSecondary: "#ec4899",
    accentHover: "#c084fc",
    glow1: "rgba(168, 85, 247, 0.24)",
    glow2: "rgba(236, 72, 153, 0.18)",
    glow3: "rgba(56, 189, 248, 0.14)",
  },
  emerald: {
    label: "Midnight Emerald",
    accent: "#10b981",
    accentSecondary: "#2e7d5b",
    accentHover: "#34d399",
    glow1: "rgba(16, 185, 129, 0.24)",
    glow2: "rgba(46, 125, 91, 0.18)",
    glow3: "rgba(20, 184, 166, 0.14)",
  },
  teal: {
    label: "Teal Ocean",
    accent: "#0fa3a8",
    accentSecondary: "#2ed4c7",
    accentHover: "#5eead4",
    glow1: "rgba(15, 163, 168, 0.24)",
    glow2: "rgba(46, 212, 199, 0.18)",
    glow3: "rgba(56, 189, 248, 0.14)",
  },
  coral: {
    label: "Sunset Coral",
    accent: "#e25454",
    accentSecondary: "#ff806a",
    accentHover: "#fca5a5",
    glow1: "rgba(226, 84, 84, 0.24)",
    glow2: "rgba(255, 128, 106, 0.18)",
    glow3: "rgba(251, 146, 60, 0.14)",
  },
  gold: {
    label: "Champagne Gold",
    accent: "#d1a450",
    accentSecondary: "#a66b2e",
    accentHover: "#f2d7a4",
    glow1: "rgba(209, 164, 80, 0.24)",
    glow2: "rgba(166, 107, 46, 0.18)",
    glow3: "rgba(245, 158, 11, 0.14)",
  },
  copper: {
    label: "Burnt Copper",
    accent: "#d2693c",
    accentSecondary: "#a14e22",
    accentHover: "#e8a067",
    glow1: "rgba(210, 105, 60, 0.24)",
    glow2: "rgba(161, 78, 34, 0.18)",
    glow3: "rgba(232, 160, 103, 0.14)",
  },
};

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
  { id: "statement", label: "Statement", drawerLabel: "My Statement" },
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

function getLocalPfpKey(member) {
  const emailPart = String(member?.email || "").trim().toLowerCase();
  const idPart = String(member?.id || "").trim();
  return LOCAL_PFP_PREFIX + (emailPart || idPart || "guest");
}

function loadLocalPfpForMember(member) {
  try {
    if (!member) return "";
    const keys = [];
    if (member.email) keys.push(LOCAL_PFP_PREFIX + String(member.email).trim().toLowerCase());
    if (member.id) keys.push(LOCAL_PFP_PREFIX + String(member.id).trim());
    for (const k of keys) {
      const val = localStorage.getItem(k);
      if (val && val.startsWith("data:image/")) return val;
    }
  } catch {}
  return "";
}

function saveLocalPfpForMember(member, dataUrl) {
  try {
    if (!member) return;
    const keys = [];
    if (member.email) keys.push(LOCAL_PFP_PREFIX + String(member.email).trim().toLowerCase());
    if (member.id) keys.push(LOCAL_PFP_PREFIX + String(member.id).trim());
    const valid = typeof dataUrl === "string" && dataUrl.startsWith("data:image/");
    for (const k of keys) {
      if (valid) localStorage.setItem(k, dataUrl);
      else localStorage.removeItem(k);
    }
  } catch {}
}

function stripCloudAvatar(member) {
  if (!member || typeof member !== "object") return member;
  const copy = { ...member };
  delete copy.avatarDataUrl;
  delete copy.avatarUrl;
  return copy;
}

function getInviteCodes() {
  try {
    const raw = localStorage.getItem(INVITE_CODES_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x) => typeof x === "string" && x.trim()) : [];
  } catch {
    return [];
  }
}

function saveInviteCodes(codes) {
  try {
    localStorage.setItem(INVITE_CODES_KEY, JSON.stringify(Array.from(new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean)))));
  } catch {}
}

function generateAdminInviteCode() {
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(2, 6);
  const code = "UDHAR-" + (rand || "2026");
  const next = [code, ...getInviteCodes()].slice(0, 12);
  saveInviteCodes(next);
  return code;
}

function consumeInviteCode(code) {
  const clean = String(code || "").trim().toUpperCase();
  if (!clean) return false;
  const codes = getInviteCodes();
  if (!codes.includes(clean)) return false;
  saveInviteCodes(codes.filter((c) => c !== clean));
  return true;
}

function makeMemberRecord({ id, userId = "", name = "Member", email = "", password = "", role = "member", upiId = "", avatarDataUrl = "" }) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanHandle = sanitizeHandle(userId || defaultPasswordFromEmail(cleanEmail) || name);
  const recId = id || "u_" + Date.now().toString(36) + "_" + (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Date.now().toString(36));
  const rec = {
    id: recId,
    userId: cleanHandle,
    name: String(name || cleanHandle || "Member").trim(),
    email: cleanEmail,
    passwordHash: hashSecret(String(password || defaultPasswordFromEmail(cleanEmail) || cleanHandle || "udhar123").trim()),
    role,
    approved: true,
    upiId: String(upiId || "").trim(),
    avatarDataUrl: "",
    updatedAt: Date.now(),
    lastSeen: Date.now(),
  };
  if (avatarDataUrl && avatarDataUrl.startsWith("data:image/")) {
    saveLocalPfpForMember(rec, avatarDataUrl);
  }
  rec.avatarDataUrl = loadLocalPfpForMember(rec);
  return rec;
}

const defaultMembers = [
  makeMemberRecord({ id: "u_vatsal", userId: "vatsal", name: "Vatsal", email: ADMIN_EMAIL, role: "admin" }),
];

const defaultState = {
  session: { loggedIn: false, userId: null, role: "member", isDemo: false, pendingEmail: "", pendingName: "", pendingRole: "member" },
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

function hydrateMembersWithLocalPfp(members) {
  return (members || []).map((m) => {
    if (!m) return m;
    const localPfp = loadLocalPfpForMember(m);
    if (localPfp) return { ...m, avatarDataUrl: localPfp };
    if (typeof m.avatarDataUrl === "string" && m.avatarDataUrl.startsWith("data:image/")) {
      saveLocalPfpForMember(m, m.avatarDataUrl);
      return { ...m, avatarDataUrl: m.avatarDataUrl };
    }
    return { ...m, avatarDataUrl: "" };
  });
}

function enforceAdminEmail(members) {
  let hasAdmin = false;
  const list = hydrateMembersWithLocalPfp(members || []).map((m) => {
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
let cloudDb = null;
let syncMode = "local";
let lastSyncError = "";
let hasLoadedRemoteOnce = false;
let unsubscribeCloud = null;
let menuOpen = false;
let isUploadingPfp = false;
let subtleAlertText = "";
let duesFilter = "all";
let statementFilter = "all";
let statementQuery = "";
let shouldAnimateView = true;
let splitMetaExpanded = false;
let inviteCodeExpanded = false;
let subtleAlertTimer = null;
const qrCache = new Map();
const SEEN_ALERTS_PREFIX = "udhar_seen_alerts_v1_";

function getPaletteId() {
  try {
    const id = localStorage.getItem(PALETTE_KEY) || "amethyst";
    return PALETTES[id] ? id : "amethyst";
  } catch {
    return "amethyst";
  }
}

function applyPalette(paletteId) {
  const cleanId = PALETTES[paletteId] ? paletteId : "amethyst";
  const p = PALETTES[cleanId];
  try {
    localStorage.setItem(PALETTE_KEY, cleanId);
  } catch {}
  const el = document.documentElement;
  el.style.setProperty("--accent", p.accent);
  el.style.setProperty("--accent-secondary", p.accentSecondary);
  el.style.setProperty("--accent-hover", p.accentHover);
  el.style.setProperty("--glow-1", p.glow1);
  el.style.setProperty("--glow-2", p.glow2);
  el.style.setProperty("--glow-3", p.glow3);
}

function getThemeMode() {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function applyThemeMode(mode) {
  const clean = mode === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", clean);
  document.body.setAttribute("data-theme", clean);
  try {
    localStorage.setItem(THEME_KEY, clean);
  } catch {}
  const btn = document.getElementById("themeToggleBtn");
  if (btn) {
    btn.textContent = clean === "light" ? "Dark" : "Light";
  }
}

function syncActiveSessionWithMembers() {
  try {
    if (!state?.session?.loggedIn || state.session.isDemo) return;
    if (!hasLoadedRemoteOnce) return;
    const members = Array.isArray(state.members) ? state.members : [];
    if (!members.length) return;
    const stillExists = members.some((m) => m && m.id === state.session.userId);
    if (!stillExists) {
      state.session = { ...defaultState.session };
      saveLocalOnly();
      subtleAlertText = "Your account was removed by an admin.";
    }
  } catch {}
}

function purgeOrphanedDebtsForRemovedMembers() {
  try {
    if (!state) return;
    const validIds = new Set((Array.isArray(state.members) ? state.members : []).map((m) => m && m.id).filter(Boolean));
    state.debts = (Array.isArray(state.debts) ? state.debts : []).filter(
      (d) => d && validIds.has(d.payerId) && validIds.has(d.debtorId)
    );
  } catch {}
}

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
      const key = "new:" + d.id;
      if (!seen.has(key)) {
        alerts.push({
          key,
          debtId: d.id,
          text: 'New split "' + d.title + '": you owe ' + getMemberName(d.payerId) + " \u20B9" + d.amount,
        });
      }
    } else if (isPayer && d.status === "cash_requested") {
      const key = "cash:" + d.id;
      if (!seen.has(key)) {
        alerts.push({
          key,
          debtId: d.id,
          text: getMemberName(d.debtorId) + " requested cash settlement of \u20B9" + d.amount + ' for "' + d.title + '"',
        });
      }
    } else if ((isDebtor || isPayer) && d.status === "settled") {
      const key = "settled:" + d.id;
      if (!seen.has(key)) {
        const other = isDebtor ? getMemberName(d.payerId) : getMemberName(d.debtorId);
        alerts.push({
          key,
          debtId: d.id,
          text: "Settled \u20B9" + d.amount + " with " + other + ' ("' + d.title + '")',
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
  purgeOrphanedDebtsForRemovedMembers();
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
};
const saveUserDraft = () => localStorage.setItem(DRAFT_PREFIX + (state.session.userId || "guest"), JSON.stringify(localDraft));

async function syncUserRecordsToFirestore(member) {
  try {
    if (!member || !cloudDb || state.session.isDemo) return;
    const emailKey = String(member.email || "").trim().toLowerCase();
    const handleKey = sanitizeHandle(member.userId || member.name || "");
    const now = Date.now();
    const writes = [];

    if (emailKey) {
      writes.push(
        setDoc(
          doc(cloudDb, "udhar_users", emailKey),
          {
            id: member.id,
            userId: handleKey || member.userId || "",
            name: member.name || "Member",
            email: emailKey,
            role: member.role || "member",
            upiId: member.upiId || "",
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
          doc(cloudDb, "udhar_handles", handleKey),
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
      const userDebts = (state.debts || []).filter((d) => d && (d.payerId === member.id || d.debtorId === member.id));
      writes.push(
        setDoc(
          doc(cloudDb, "udhar_individual", String(member.id)),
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
        doc(cloudDb, "rooms", "main-room"),
        {
          groupCode: state.groupCode || "hostel-circle",
          members: (state.members || []).map(stripCloudAvatar),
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

function saveState() {
  saveLocalOnly();
  if (state.session.isDemo) return;
  if (cloudDocRef && syncMode === "cloud") {
    setDoc(
      cloudDocRef,
      {
        groupCode: state.groupCode || "hostel-circle",
        members: (state.members || []).map(stripCloudAvatar),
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
    cloudDb = null;
    syncMode = "local";
    return;
  }

  try {
    const app = initializeApp(cfg, "udhar-core");
    const db = getFirestore(app);
    cloudDb = db;
    state.groupCode = (state.groupCode || "hostel-circle").trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-") || "hostel-circle";
    cloudDocRef = doc(db, "udhar_groups", state.groupCode);
    syncMode = "cloud";

    unsubscribeCloud = onSnapshot(
      cloudDocRef,
      (snap) => {
        if (state.session.isDemo) return;
        lastSyncError = "";
        if (!snap.exists()) {
          if (!hasLoadedRemoteOnce) {
            hasLoadedRemoteOnce = true;
            saveState();
          }
          syncActiveSessionWithMembers();
          return;
        }
        const remote = snap.data() || {};
        hasLoadedRemoteOnce = true;

        const prevMembersJson = JSON.stringify((state.members || []).map(stripCloudAvatar));
        const prevDebtsJson = JSON.stringify(state.debts);

        const remoteMembers = Array.isArray(remote.members) && remote.members.length ? remote.members : state.members;
        const remoteDebts = Array.isArray(remote.debts) ? remote.debts : state.debts;

        state.groupCode = remote.groupCode || state.groupCode;
        state.members = enforceAdminEmail(remoteMembers);
        state.debts = remoteDebts;
        syncActiveSessionWithMembers();
        saveLocalOnly();

        if (
          JSON.stringify((state.members || []).map(stripCloudAvatar)) !== prevMembersJson ||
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
  if (!cloudDocRef || syncMode !== "cloud" || state.session.isDemo) return;
  try {
    const snap = await getDoc(cloudDocRef);
    if (!snap.exists()) return;
    const remote = snap.data() || {};
    hasLoadedRemoteOnce = true;
    state.groupCode = remote.groupCode || state.groupCode;
    if (Array.isArray(remote.members) && remote.members.length) {
      state.members = enforceAdminEmail(remote.members);
    }
    if (Array.isArray(remote.debts)) {
      state.debts = remote.debts;
    }
    syncActiveSessionWithMembers();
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
  if (!member) return "";
  const localSrc = loadLocalPfpForMember(member);
  if (localSrc) return localSrc;
  if (typeof state !== "undefined" && state?.session?.userId === member.id) {
    const bySessionId = localStorage.getItem(LOCAL_PFP_PREFIX + String(member.id));
    if (bySessionId && bySessionId.startsWith("data:image/")) return bySessionId;
  }
  return typeof member.avatarDataUrl === "string" && member.avatarDataUrl.startsWith("data:image/")
    ? member.avatarDataUrl
    : "";
}

function renderAvatar(member) {
  const src = resolveAvatarSrc(member);
  if (src) {
    return '<img class="avatar" src="' + src + '" alt="' + escapeHtml(member?.name || "User") + '" referrerpolicy="no-referrer" />';
  }
  const initial = (member?.name || "U").trim().charAt(0).toUpperCase();
  return '<span class="avatar">' + escapeHtml(initial) + '</span>';
}

function compressAvatarFile(file, maxSize = 180) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const minSide = Math.min(img.width, img.height);
        const sx = Math.max(0, Math.floor((img.width - minSide) / 2));
        const sy = Math.max(0, Math.floor((img.height - minSide) / 2));
        const outSize = Math.min(maxSize, minSide);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, outSize);
        canvas.height = Math.max(1, outSize);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, canvas.width, canvas.height);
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
      breakdowns[uid].push(label + (count > 1 ? " " + count + "x" : "") + " (\u20B9" + share + ")");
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
  const pa = getMemberUpi(debt.payerId) || DEMO_UPI_ID;
  const cleanAmt = Math.max(1, Math.round(Number(debt.amount || 0)));
  return "upi://pay?pa=" + encodeURIComponent(pa) + "&pn=" + encodeURIComponent(getMemberName(debt.payerId)) + "&am=" + cleanAmt + "&cu=INR";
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
    if (state.session.userId) markAlertKeysSeen(state.session.userId, ["new:" + newDebtId]);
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
    notify("Select at least one person on an item with price above ₹0.");
    render();
    return;
  }

  localDraft = makeEmptyDraft(state.members);
  saveUserDraft();
  state.activeTab = "dues";
  persistAndSync("Split created: " + created + " share" + (created > 1 ? "s" : ""));
}

function enterLocalDemoSession() {
  const demoMembers = [
    makeMemberRecord({ id: "demo_u1", userId: "vatsal", name: "Vatsal", email: ADMIN_EMAIL, role: "admin", upiId: DEMO_UPI_ID }),
    makeMemberRecord({ id: "demo_u2", userId: "henil", name: "Henil", email: "henil@demo.local", role: "member", upiId: DEMO_UPI_ID }),
    makeMemberRecord({ id: "demo_u3", userId: "darshan", name: "Darshan", email: "darshan@demo.local", role: "member", upiId: DEMO_UPI_ID }),
  ];
  state.members = demoMembers;
  state.debts = [
    {
      id: "demo_d1",
      title: "Snacks & Chai",
      payerId: "demo_u1",
      debtorId: "demo_u2",
      amount: 45,
      itemsBreakdown: ["Snacks 3x (\u20B945)"],
      dueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      createdAt: new Date().toISOString().slice(0, 10),
      status: "pending",
      fixedQrDataUrl: "",
      updatedAt: Date.now(),
    },
    {
      id: "demo_d2",
      title: "Snacks & Chai",
      payerId: "demo_u1",
      debtorId: "demo_u3",
      amount: 30,
      itemsBreakdown: ["Snacks 2x (\u20B930)"],
      dueDate: new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10),
      createdAt: new Date().toISOString().slice(0, 10),
      status: "pending",
      fixedQrDataUrl: "",
      updatedAt: Date.now(),
    },
  ];
  state.session = {
    loggedIn: true,
    userId: "demo_u1",
    role: "member",
    isDemo: true,
    pendingEmail: "",
    pendingName: "Vatsal",
    pendingRole: "member",
  };
  sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
  localDraft = makeEmptyDraft(state.members);
  state.activeTab = "split";
  notify("Local Demo active (not saved to Firebase)");
  render();
}

function renderContactFooter() {
  return (
    '<div class="auth-contact-block">' +
      '<div class="dev-credit">Developed by Vatsal Gavit</div>' +
      '<div class="contact-links">' +
        '<a href="https://github.com/NONSTOPPEBLE" target="_blank" rel="noopener">GitHub</a>' +
        '<a href="https://www.linkedin.com/in/vatsal-gavit-787608274" target="_blank" rel="noopener">LinkedIn</a>' +
        '<a href="https://www.instagram.com/vatsal.gavitt/" target="_blank" rel="noopener">Instagram</a>' +
      '</div>' +
    '</div>'
  );
}

function renderAuthScreen() {
  const s = state.session;
  const isAdminTab = s.pendingRole === "admin";
  const syncNote = lastSyncError
    ? '<div style="margin-top:6px; color:var(--accent); font-size:0.78rem;">Sync: ' + escapeHtml(lastSyncError) + '</div>'
    : "";

  const formBody = !isAdminTab
    ? (
        '<div class="field-group">' +
          '<label for="authEmailInput">Email Address</label>' +
          '<input id="authEmailInput" type="email" value="' + escapeHtml(s.pendingEmail || "") + '" placeholder="vatsalpro28@gmail.com" autocomplete="email" />' +
        '</div>' +
        '<div class="field-group">' +
          '<label for="authHandleInput">Username (@userId)</label>' +
          '<input id="authHandleInput" type="text" value="' + escapeHtml(s.pendingName || "") + '" placeholder="e.g. vatsalpro28" style="text-transform:lowercase;" autocomplete="username" />' +
        '</div>' +
        '<div class="field-group">' +
          '<label for="authPasswordInput">Password</label>' +
          '<input id="authPasswordInput" type="password" placeholder="Default: email before @ (e.g. vatsalpro28)" autocomplete="current-password" />' +
        '</div>' +
        '<div class="field-group">' +
          '<label for="authInviteCodeInput">Admin Invite Code (required for new accounts)</label>' +
          '<input id="authInviteCodeInput" type="text" placeholder="e.g. UDHAR-8K4P" style="text-transform:uppercase;" autocomplete="off" />' +
        '</div>' +
        '<button type="button" class="btn btn-primary" id="memberLoginBtn">Continue to Udhar</button>' +
        '<button type="button" class="btn demo-btn" id="localDemoBtn">Try Local Demo (No Firebase Save)</button>' +
        '<div class="otp-note">Existing members sign in directly. New members need a code generated by Admin. Sample UPI: <code>' + DEMO_UPI_ID + '</code>.</div>'
      )
    : (
        '<div class="field-group">' +
          '<label for="adminEmailInput">Admin Email</label>' +
          '<input id="adminEmailInput" type="email" value="' + escapeHtml(s.pendingEmail || ADMIN_EMAIL) + '" />' +
        '</div>' +
        '<div class="field-group">' +
          '<label for="adminPinInput">4-Digit Admin PIN</label>' +
          '<input id="adminPinInput" type="password" inputmode="numeric" maxlength="4" placeholder="1234" />' +
        '</div>' +
        '<button type="button" class="btn btn-primary" id="adminSignInBtn">Sign In as Admin</button>' +
        '<button type="button" class="btn demo-btn" id="localDemoBtn">Try Local Demo (No Firebase Save)</button>'
      );

  return (
    '<div class="auth-flow">' +
      '<div class="auth-orb-layer" aria-hidden="true"><span class="auth-orb auth-orb-1"></span><span class="auth-orb auth-orb-2"></span></div>' +
      '<div class="glass-panel">' +
        '<div class="auth-brand-row"><span class="brand-glyph">U</span><div><div class="auth-badge-pill">Glass Ledger</div><div class="auth-title" style="line-height:1.15;">Udhar</div></div></div>' +
        '<div class="auth-subtitle">Sign in or join with an admin invitation code.' + syncNote + '</div>' +
        '<div class="mode-bar">' +
          '<button type="button" class="mode-btn ' + (!isAdminTab ? "active" : "") + '" data-role-mode="member">Member Sign In / Join</button>' +
          '<button type="button" class="mode-btn ' + (isAdminTab ? "active" : "") + '" data-role-mode="admin">Admin Sign In</button>' +
        '</div>' +
        formBody +
        renderContactFooter() +
      '</div>' +
    '</div>'
  );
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
  const segColors = ["#a855f7", "#ec4899", "#38bdf8", "#f59e0b", "#10b981", "#fb7185"];

  const itemsHtml = localDraft.items
    .map((item, idx) => {
      const sharesMap = getItemSharesMap(item, state.members);
      const totalPortions = Object.values(sharesMap).reduce((s, c) => s + c, 0);
      const lineTotal = round2((Math.max(1, Number(item.qty) || 1)) * (Number(item.price) || 0));
      const perPortion = totalPortions > 0 ? round2(lineTotal / totalPortions) : round2(lineTotal);
      const allPicked = state.members.length > 0 && state.members.every((m) => (sharesMap[m.id] || 0) === 1);
      const showQty = Boolean(item.showQty) || Number(item.qty) > 1;

      const qtyField = showQty
        ? '<div class="field-group" style="margin-bottom:6px;"><label>Qty</label><input type="number" min="1" data-item-qty="' + idx + '" value="' + (Number(item.qty) || 1) + '" /></div>'
        : "";

      const chipsHtml = state.members
        .map((m) => {
          const count = sharesMap[m.id] || 0;
          const badge = count > 1 ? ' <span class="portion-pill">' + count + 'x</span>' : "";
          return '<span class="chip ' + (count > 0 ? "selected" : "") + '" data-toggle-p="' + idx + ":" + escapeHtml(m.id) + '">' + escapeHtml(m.name) + badge + "</span>";
        })
        .join("");

      return (
        '<div class="line-block">' +
          '<div style="display:grid; grid-template-columns: ' + (showQty ? "1.4fr 0.6fr 0.9fr" : "1.6fr 1fr") + '; gap:8px; align-items:end;">' +
            '<div class="field-group" style="margin-bottom:6px;"><label>Item #' + (idx + 1) + '</label><input type="text" data-item-name="' + idx + '" value="' + escapeHtml(item.name || "") + '" placeholder="e.g. Samosa, Cab" /></div>' +
            qtyField +
            '<div class="field-group" style="margin-bottom:6px;"><label>' + (showQty ? "Rate (\u20B9)" : "Amount (\u20B9)") + '</label><input type="number" min="0" step="1" data-item-price="' + idx + '" value="' + (Number(item.price) || 0) + '" /></div>' +
          '</div>' +
          '<div class="chips" style="margin:6px 0;">' +
            '<button type="button" class="chip ' + (allPicked ? "selected" : "") + '" data-toggle-all="' + idx + '">Everyone 1x</button>' +
            chipsHtml +
          '</div>' +
          '<div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; font-size:0.82rem; color:var(--text-secondary);">' +
            '<span><b>\u20B9' + lineTotal + '</b> total · <b>\u20B9' + perPortion + '</b>/portion (' + totalPortions + 'x) · <span style="color:var(--text-muted);">tap again for 2x</span></span>' +
            '<div style="display:flex; gap:6px;">' +
              (totalPortions > 0 ? '<button type="button" class="btn btn-ghost btn-sm" data-reset-p="' + idx + '">Reset</button>' : "") +
              (!showQty ? '<button type="button" class="btn btn-ghost btn-sm" data-enable-qty="' + idx + '">\u00D7 Qty</button>' : "") +
              (localDraft.items.length > 1 ? '<button type="button" class="btn btn-ghost btn-sm" data-rm-item="' + idx + '">Remove</button>' : "") +
            '</div>' +
          '</div>' +
        '</div>'
      );
    })
    .join("");

  const barSegs = state.members
    .map((m, i) => {
      const pct = grandTotal > 0 ? ((totals[m.id] || 0) / grandTotal) * 100 : 0;
      return pct > 0 ? '<div class="split-bar-seg" style="width:' + pct + '%; background:' + segColors[i % segColors.length] + ';"></div>' : "";
    })
    .join("");

  const distRows = state.members
    .map((m, i) => {
      const dot = '<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:' + segColors[i % segColors.length] + '; margin-right:6px;"></span>';
      return '<div style="display:flex; justify-content:space-between; font-size:0.86rem; color:var(--text-secondary); padding:3px 0;"><span>' + dot + escapeHtml(m.name) + (m.id === localDraft.payerId ? " (paid)" : "") + '</span><b>\u20B9' + (totals[m.id] || 0) + '</b></div>';
    })
    .join("");

  return (
    '<div>' +
      '<div class="section-bar"><h2>Quick Split</h2><span style="color:var(--text-primary); font-weight:700;">\u20B9' + round2(grandTotal) + '</span></div>' +
      '<div class="preset-row">' +
        presets.map((p) => '<button type="button" class="preset-pill ' + (localDraft.title === p ? "active" : "") + '" data-preset-title="' + escapeHtml(p) + '">' + escapeHtml(p) + '</button>').join("") +
      '</div>' +
      '<div class="grid-2" style="margin-bottom:8px;">' +
        '<div class="field-group"><label for="billTitle">Bill Title</label><input id="billTitle" type="text" value="' + escapeHtml(localDraft.title || "") + '" placeholder="What was this for?" /></div>' +
        '<div class="field-group"><label for="billPayer">Paid By</label><select id="billPayer">' +
          state.members.map((m) => '<option value="' + escapeHtml(m.id) + '" ' + (m.id === localDraft.payerId ? "selected" : "") + '>' + escapeHtml(m.name) + '</option>').join("") +
        '</select></div>' +
      '</div>' +
      '<div class="field-group" style="max-width:210px;"><label for="billDue">Due Date</label><input id="billDue" type="date" value="' + escapeHtml(localDraft.dueDate || "") + '" /></div>' +
      itemsHtml +
      '<div class="action-row" style="margin-bottom:16px;"><button type="button" class="btn btn-sm" id="addItemBtn">+ Add Another Item</button></div>' +
      '<div class="line-block">' +
        '<div style="display:flex; justify-content:space-between; font-size:0.84rem; color:var(--text-secondary);"><span>Live Split Distribution</span><b>\u20B9' + round2(grandTotal) + '</b></div>' +
        '<div class="split-bar-track" aria-hidden="true">' + barSegs + '</div>' +
        distRows +
      '</div>' +
      '<button type="button" class="btn btn-primary" id="saveSplitBtn">Create &amp; Share Split</button>' +
    '</div>'
  );
}

function renderDuesTab(currentUserId, isAdmin) {
  const baseList = isAdmin ? state.debts : state.debts.filter((d) => d.debtorId === currentUserId || d.payerId === currentUserId);
  const list = duesFilter === "open"
    ? baseList.filter((d) => d.status !== "settled")
    : duesFilter === "settled"
      ? baseList.filter((d) => d.status === "settled")
      : baseList;
  const filterBar = '<div class="chips" style="margin:0 0 14px 0;">' +
    ['all', 'open', 'settled'].map((f) => '<button type="button" class="chip ' + (duesFilter === f ? "selected" : "") + '" data-dues-filter="' + f + '">' + f.charAt(0).toUpperCase() + f.slice(1) + '</button>').join('') +
    '</div>';
  if (!list.length) return filterBar + '<div class="line-block" style="color:var(--text-muted);">No entries match this filter right now.</div>';

  const totalVisible = round2(list.reduce((s, d) => s + (Number(d.amount) || 0), 0));
  const settledVisible = round2(list.filter((d) => d.status === "settled").reduce((s, d) => s + (Number(d.amount) || 0), 0));
  const clearedPct = totalVisible > 0 ? Math.round((settledVisible / totalVisible) * 100) : 0;

  const cardsHtml = list
    .map((d) => {
      const isPayer = d.payerId === currentUserId;
      const isDebtor = d.debtorId === currentUserId && d.payerId !== currentUserId;
      const upiUri = isDebtor ? buildUpiLink(d) : "";
      const upiId = isDebtor ? (getMemberUpi(d.payerId) || DEMO_UPI_ID) : "";
      const statusText = d.status === "settled" ? "Settled" : d.status === "cash_requested" ? "Cash Requested" : "Pending";
      const cls = d.status === "settled" ? "debt-line" : d.debtorId === currentUserId ? "debt-line open-owe" : d.payerId === currentUserId ? "debt-line open-get" : "debt-line open-other";

      const qrBlock = isDebtor && d.status !== "settled" && (upiUri || d.fixedQrDataUrl)
        ? (
            '<div class="action-row">' +
              (upiUri ? '<a href="' + upiUri + '" class="btn btn-primary btn-sm">Pay \u20B9' + d.amount + ' using QR / UPI</a>' : "") +
              (upiId ? '<button type="button" class="btn btn-ghost btn-sm" data-copy-upi="' + escapeHtml(upiId) + '">Copy UPI ID</button>' : "") +
            '</div>' +
            '<div class="qr-line">' +
              (d.fixedQrDataUrl ? '<img src="' + d.fixedQrDataUrl + '" alt="Payment QR" />' : '<img data-qr-img="' + escapeHtml(d.id) + '" alt="Auto UPI QR" />') +
              '<div style="font-size:0.8rem; color:var(--text-secondary);">Scan or tap pay link for exact <b>\u20B9' + d.amount + '</b> to <b>' + escapeHtml(getMemberName(d.payerId)) + '</b>.</div>' +
            '</div>'
          )
        : "";

      return (
        '<div class="' + cls + '">' +
          '<div class="debt-top">' +
            '<div>' +
              '<div style="font-weight:700;">' + escapeHtml(getMemberName(d.debtorId)) + " \u2192 " + escapeHtml(getMemberName(d.payerId)) + '</div>' +
              '<div style="font-size:0.8rem; color:var(--text-muted);">' + escapeHtml(d.title) + (d.dueDate ? " \u00B7 Due " + escapeHtml(d.dueDate) : "") + '</div>' +
            '</div>' +
            '<div>' +
              '<div class="debt-amount">\u20B9' + d.amount + '</div>' +
              '<span class="badge ' + d.status + '">' + statusText + '</span>' +
            '</div>' +
          '</div>' +
          '<div style="font-size:0.8rem; color:var(--text-secondary); margin-top:6px;">' + (d.itemsBreakdown || []).map((b) => escapeHtml(b)).join(" \u00B7 ") + '</div>' +
          qrBlock +
          '<div class="action-row">' +
            (isDebtor && d.status === "pending" ? '<button type="button" class="btn btn-sm" data-req-cash="' + escapeHtml(d.id) + '">Pay in Cash</button>' : "") +
            ((isPayer || isAdmin) && d.status !== "settled" ? '<button type="button" class="btn btn-ok btn-sm" data-settle-debt="' + escapeHtml(d.id) + '">Mark Settled</button>' : "") +
            (isPayer && d.status !== "settled" ? '<label class="btn btn-ghost btn-sm" style="cursor:pointer;">Upload QR<input type="file" accept="image/*" data-upload-qr="' + escapeHtml(d.id) + '" hidden /></label>' : "") +
            (isAdmin ? '<button type="button" class="btn btn-ghost btn-sm" data-del-debt="' + escapeHtml(d.id) + '">Delete</button>' : "") +
          '</div>' +
        '</div>'
      );
    })
    .join("");

  return (
    '<div>' +
      '<div class="section-bar"><h2>' + (isAdmin ? "All Group Balances" : "Your Balances & Settlements") + '</h2><span>' + clearedPct + '% cleared (\u20B9' + settledVisible + ' / \u20B9' + totalVisible + ')</span></div>' +
      '<div class="split-bar-track" style="margin-bottom:14px;"><div class="split-bar-seg" style="width:' + clearedPct + '%; background:var(--ok);"></div></div>' + filterBar +
      cardsHtml +
    '</div>'
  );
}

function renderStatementTab(user) {
  const myEntries = state.debts.filter((d) => d.payerId === user.id || d.debtorId === user.id);
  const totalOwedByMe = round2(
    myEntries
      .filter((d) => d.debtorId === user.id && d.payerId !== user.id && d.status !== "settled")
      .reduce((s, d) => s + (Number(d.amount) || 0), 0)
  );
  const totalOwedToMe = round2(
    myEntries
      .filter((d) => d.payerId === user.id && d.debtorId !== user.id && d.status !== "settled")
      .reduce((s, d) => s + (Number(d.amount) || 0), 0)
  );
  const netBalance = round2(totalOwedToMe - totalOwedByMe);

  const q = statementQuery.trim().toLowerCase();
  const filtered = (statementFilter === "owe"
    ? myEntries.filter((d) => d.debtorId === user.id && d.payerId !== user.id)
    : statementFilter === "owed"
      ? myEntries.filter((d) => d.payerId === user.id && d.debtorId !== user.id)
      : myEntries).filter((d) => {
    if (!q) return true;
    const peerName = (d.debtorId === user.id ? getMemberName(d.payerId) : getMemberName(d.debtorId)).toLowerCase();
    const titleStr = String(d.title || "").toLowerCase();
    return titleStr.includes(q) || peerName.includes(q) || String(d.amount || "").includes(q);
  });

  const searchBox =
    '<div class="stmt-search-wrap">' +
      '<input id="stmtSearchInput" class="stmt-search-input" type="search" value="' + escapeHtml(statementQuery) + '" placeholder="Search bill title, person, or ₹ amount..." />' +
      (statementQuery ? '<button type="button" class="btn btn-ghost btn-sm" data-clear-stmt-q="1">Clear</button>' : '') +
    '</div>';

  const filterBar =
    searchBox +
    '<div class="chips" style="margin:0 0 14px 0;">' +
    [
      { id: "all", label: "All" },
      { id: "owe", label: "You Owe" },
      { id: "owed", label: "Owed to You" },
    ]
      .map((f) => '<button type="button" class="chip ' + (statementFilter === f.id ? "selected" : "") + '" data-stmt-filter="' + f.id + '">' + f.label + '</button>')
      .join("") +
    '</div>';

  const netStrip =
    '<div class="statement-net-strip">' +
      '<div class="statement-net-card"><div class="statement-net-label">Open Payables</div><div class="statement-net-val" style="color:var(--owe);">₹' + totalOwedByMe + '</div></div>' +
      '<div class="statement-net-card"><div class="statement-net-label">Open Receivables</div><div class="statement-net-val" style="color:var(--ok);">₹' + totalOwedToMe + '</div></div>' +
      '<div class="statement-net-card"><div class="statement-net-label">Net Position</div><div class="statement-net-val" style="color:' + (netBalance >= 0 ? "var(--ok)" : "var(--owe)") + ';">' + (netBalance >= 0 ? "+" : "-") + "₹" + Math.abs(netBalance) + '</div></div>' +
    '</div>';

  const rowsHtml = filtered.length
    ? filtered
        .map((h) => {
          const iOwe = h.debtorId === user.id && h.payerId !== user.id;
          const peer = iOwe ? getMemberName(h.payerId) : getMemberName(h.debtorId);
          const amtColor = iOwe ? "var(--owe)" : "var(--ok)";
          return (
            '<div class="line-block" style="display:flex; justify-content:space-between; align-items:center; gap:10px;">' +
              '<div>' +
                '<div style="font-weight:600;">' + escapeHtml(h.title || "Shared Bill") + '</div>' +
                '<div style="font-size:0.78rem; color:var(--text-muted);">' + (iOwe ? "You Owe " + escapeHtml(peer) : "Owed to You by " + escapeHtml(peer)) + " · " + escapeHtml(h.createdAt || "Recent") + '</div>' +
              '</div>' +
              '<div style="text-align:right;">' +
                '<div style="font-weight:700; font-variant-numeric:tabular-nums; color:' + amtColor + ';">' + (iOwe ? "-" : "+") + "₹" + h.amount + '</div>' +
                '<div style="font-size:0.72rem; color:var(--text-muted);">' + (h.status === "settled" ? "Settled" : h.status === "cash_requested" ? "Cash Requested" : "Open") + '</div>' +
              '</div>' +
            '</div>'
          );
        })
        .join("")
    : '<div class="line-block" style="color:var(--text-muted);">No statement entries match this filter.</div>';

  return (
    '<div>' +
      '<div class="section-bar"><h2>My Statement</h2><span>' + filtered.length + ' entries</span></div>' +
      netStrip +
      filterBar +
      rowsHtml +
    '</div>'
  );
}

function renderProfileTab(user) {
  const stats = computeUserInsights(user.id);
  const history = state.debts.filter((d) => d.payerId === user.id || d.debtorId === user.id).slice(0, 12);
  const hasPfp = Boolean(resolveAvatarSrc(user));
  const isLight = getThemeMode() === "light";
  const labelColor = isLight ? "#1e293b" : "#e2e8f0";
  const trackColor = isLight ? "rgba(15, 23, 42, 0.1)" : "rgba(255, 255, 255, 0.1)";
  const paidBarColor = isLight ? "#0f172a" : "#f8fafc";

  const recent = [...history].reverse().slice(-7);
  const series = recent.length
    ? recent.map((item) => {
        const isOut = item.debtorId === user.id && item.payerId !== user.id;
        return {
          val: Number(item.amount) || 0,
          label: (item.createdAt || "").slice(5) || "Item",
          stroke: isOut ? "#ef4444" : "#10b981",
        };
      })
    : [
        { val: stats.paidWholeTotal, label: "Paid", stroke: "#f59e0b" },
        { val: stats.receivedFromOthers, label: "Received", stroke: "#10b981" },
        { val: stats.currentDebt, label: "Debt", stroke: "#ef4444" },
      ];
  const peak = Math.max(...series.map((p) => p.val), 1);
  const w = 360;
  const h = 132;
  const topPad = 14;
  const botPad = 24;
  const plotH = h - topPad - botPad;
  const stepX = series.length > 1 ? w / (series.length - 1) : w / 2;
  const pts = series.map((p, idx) => {
    const x = series.length > 1 ? idx * stepX : w / 2;
    const y = topPad + plotH - (Math.max(0, p.val) / peak) * plotH;
    return { x, y, val: p.val, label: p.label, stroke: p.stroke };
  });

  let pathD = "";
  if (pts.length === 1) {
    pathD = "M 0 " + pts[0].y.toFixed(1) + " L " + w + " " + pts[0].y.toFixed(1);
  } else {
    pathD = "M " + pts[0].x.toFixed(1) + " " + pts[0].y.toFixed(1);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const midX = ((p0.x + p1.x) / 2).toFixed(1);
      pathD += " C " + midX + " " + p0.y.toFixed(1) + ", " + midX + " " + p1.y.toFixed(1) + ", " + p1.x.toFixed(1) + " " + p1.y.toFixed(1);
    }
  }
  const areaD = pathD + " L " + pts[pts.length - 1].x.toFixed(1) + " " + (topPad + plotH).toFixed(1) + " L " + pts[0].x.toFixed(1) + " " + (topPad + plotH).toFixed(1) + " Z";
  const lineColor = series[series.length - 1]?.stroke || "#10b981";

  const svgChart =
    '<svg viewBox="0 0 ' + w + " " + h + '" width="100%" role="img" style="display:block; overflow:visible; margin-bottom:16px;">' +
      '<defs><linearGradient id="udharAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0%" stop-color="' + lineColor + '" stop-opacity="0.36" />' +
        '<stop offset="100%" stop-color="' + lineColor + '" stop-opacity="0.02" />' +
      '</linearGradient></defs>' +
      '<line x1="0" y1="' + topPad + '" x2="' + w + '" y2="' + topPad + '" stroke="' + trackColor + '" stroke-dasharray="3 3" />' +
      '<line x1="0" y1="' + (topPad + plotH / 2).toFixed(1) + '" x2="' + w + '" y2="' + (topPad + plotH / 2).toFixed(1) + '" stroke="' + trackColor + '" stroke-dasharray="3 3" />' +
      '<line x1="0" y1="' + (topPad + plotH) + '" x2="' + w + '" y2="' + (topPad + plotH) + '" stroke="' + trackColor + '" />' +
      '<path d="' + areaD + '" fill="url(#udharAreaGrad)" />' +
      '<path d="' + pathD + '" fill="none" stroke="' + lineColor + '" stroke-width="2.5" stroke-linecap="round" />' +
      pts.map((p) => (
        '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="4" fill="' + p.stroke + '" stroke="' + paidBarColor + '" stroke-width="1.5" />' +
        '<text x="' + p.x.toFixed(1) + '" y="' + (h - 4) + '" fill="' + labelColor + '" font-size="10" text-anchor="middle">' + escapeHtml(p.label) + '</text>'
      )).join("") +
    '</svg>';

  const historyHtml = history.length
    ? history
        .map((hItem) => {
          const incoming = hItem.payerId === user.id;
          const peer = incoming ? getMemberName(hItem.debtorId) : getMemberName(hItem.payerId);
          return (
            '<div class="history-item">' +
              '<div>' +
                '<div style="font-weight:600;">' + escapeHtml(hItem.title) + '</div>' +
                '<div style="font-size:0.76rem; color:var(--text-muted);">' + (incoming ? "From " + escapeHtml(peer) : "To " + escapeHtml(peer)) + " \u00B7 " + escapeHtml(hItem.createdAt || "Recent") + '</div>' +
              '</div>' +
              '<div style="text-align:right;">' +
                '<div style="font-weight:700; color:' + (incoming ? "var(--ok)" : "var(--owe)") + ';">' + (incoming ? "+" : "-") + "\u20B9" + hItem.amount + '</div>' +
                '<div style="font-size:0.72rem; color:var(--text-muted);">' + (hItem.status === "settled" ? "Settled" : "Open") + '</div>' +
              '</div>' +
            '</div>'
          );
        })
        .join("")
    : '<div style="font-size:0.84rem; color:var(--text-muted);">No split history yet.</div>';

  return (
    '<div class="line-block">' +
      '<div class="profile-row">' +
        renderAvatar(user) +
        '<div>' +
          '<div style="font-size:1.1rem; font-weight:700;">' + escapeHtml(user.name) + '</div>' +
          '<div style="font-size:0.84rem; color:var(--accent); font-weight:600;">@' + escapeHtml(user.userId) + '</div>' +
          '<div style="font-size:0.78rem; color:var(--text-muted);">' + escapeHtml(user.email || "Member Account") + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="field-group">' +
        '<label>Profile Photo (Local Device Only)</label>' +
        '<div class="action-row" style="margin-top:0;">' +
          '<label class="btn btn-sm" style="cursor:pointer;">' + (isUploadingPfp ? "Saving Photo..." : "Upload Photo") + '<input type="file" accept="image/*" id="profileAvatarInput" hidden ' + (isUploadingPfp ? "disabled" : "") + ' /></label>' +
          (hasPfp ? '<button type="button" class="btn btn-ghost btn-sm" id="clearAvatarBtn">Remove Photo</button>' : "") +
        '</div>' +
        '<div style="font-size:0.75rem; color:var(--text-muted);">Saved locally on your device only; never uploaded to Firebase.</div>' +
      '</div>' +
      '<div class="field-group"><label for="profileNameInput">Display Name</label><input id="profileNameInput" type="text" value="' + escapeHtml(user.name) + '" /></div>' +
      '<div class="field-group"><label for="profileUserIdInput">Unique @userId</label><input id="profileUserIdInput" type="text" value="' + escapeHtml(user.userId) + '" style="text-transform:lowercase;" /></div>' +
      '<div class="field-group"><label for="profileUpiInput">UPI ID</label><input id="profileUpiInput" type="text" value="' + escapeHtml(user.upiId || "") + '" placeholder="' + DEMO_UPI_ID + '" /></div>' +
      '<div class="field-group"><label for="profilePasswordInput">Password</label><input id="profilePasswordInput" type="text" value="' + escapeHtml(user.password || defaultPasswordFromEmail(user.email)) + '" /></div>' +
      '<div style="display:flex; gap:8px; flex-wrap:wrap;"><button type="button" class="btn btn-primary" id="saveProfileBtn" style="flex:1;">Save Profile</button><button type="button" class="btn" id="enableNotifBtn">Enable Alerts</button></div>' +
    '</div>' +
    '<div class="line-block" style="margin-top:18px;">' +
      '<div class="section-bar" style="margin-top:0;"><h2>Activity &amp; Settlement Graph</h2><span>Your history</span></div>' +
      '<div class="summary-strip" style="margin-bottom:14px;">' +
        '<div class="stat-item"><div class="stat-label">Paid Whole Bills</div><div class="stat-value">\u20B9' + stats.paidWholeTotal + '</div></div>' +
        '<div class="stat-item"><div class="stat-label">Sent to You</div><div class="stat-value get">\u20B9' + stats.receivedFromOthers + '</div></div>' +
        '<div class="stat-item"><div class="stat-label">Your Debt</div><div class="stat-value owe">\u20B9' + stats.currentDebt + '</div></div>' +
      '</div>' +
      svgChart +
      '<div class="section-bar" style="margin-top:8px;"><h2>Transaction History</h2><span>' + history.length + ' recent</span></div>' +
      historyHtml +
    '</div>'
  );
}

function renderSettingsTab(activeUser, isAdmin) {
  const isDemo = Boolean(state.session?.isDemo);
  if (isDemo) isAdmin = false;
  const cfg = isDemo ? null : getFirebaseConfig();
  const inviteCodes = isDemo ? [] : getInviteCodes();
  const activePaletteId = getPaletteId();
  const activePaletteLabel = PALETTES[activePaletteId]?.label || "Amethyst";

  const paletteChips = Object.entries(PALETTES)
    .map(([pid, p]) => '<button type="button" class="chip ' + (activePaletteId === pid ? "selected" : "") + '" data-palette-id="' + pid + '">' + escapeHtml(p.label) + '</button>')
    .join("");

  const memberChips = state.members
    .map((m) => (
      '<span class="chip ' + (m.id === activeUser.id ? "selected" : "") + '">' +
        escapeHtml(m.name) + " (@" + escapeHtml(m.userId) + ")" +
        (isAdmin && m.id !== activeUser.id
          ? '<button type="button" class="btn-ghost" style="border:none; color:inherit; padding:0 2px; cursor:pointer;" data-rm-member="' + escapeHtml(m.id) + '">\u00D7</button>'
          : "") +
      '</span>'
    ))
    .join("");

  const adminBlock = isAdmin
    ? (
        '<div class="section-bar"><h2>Invitation Codes</h2><span>' + inviteCodes.length + ' active</span></div>' +
        '<div class="line-block">' +
          '<div style="font-size:0.82rem; color:var(--text-secondary); margin-bottom:10px;">Only codes generated here can be used by new accounts to join this room. Each code works once.</div>' +
          '<button type="button" class="btn btn-primary btn-sm" id="genInviteCodeBtn" style="width:auto;">Generate Invite Code</button>' +
          '<div class="chips" style="margin-top:12px;">' +
            (inviteCodes.length
              ? inviteCodes.map((code) => '<span class="chip" data-copy-invite="' + escapeHtml(code) + '">' + escapeHtml(code) + ' \u00B7 Copy</span>').join("")
              : '<span style="font-size:0.8rem; color:var(--text-muted);">No active invite codes. Generate one above.</span>') +
          '</div>' +
        '</div>' +
        '<div class="section-bar"><h2>Room Sync &amp; Security</h2><span>' + (state.session.isDemo ? "Local Demo" : syncMode === "cloud" ? (lastSyncError || "Cloud Live") : "Local Only") + '</span></div>' +
        '<div class="line-block">' +
          '<div class="action-row" style="margin-top:0; margin-bottom:12px;"><button type="button" class="btn btn-sm" id="changePinBtn">Change PIN</button><button type="button" class="btn btn-ghost btn-sm" id="lockAdminBtn">Lock Admin</button></div>' +
          '<div class="field-group"><label for="syncRoomInput">Room ID</label><input id="syncRoomInput" type="text" value="' + escapeHtml(state.groupCode || "hostel-circle") + '" /></div>' +
          '<div class="grid-2">' +
            '<div class="field-group"><label for="syncApiKeyInput">API Key</label><input id="syncApiKeyInput" type="text" value="' + escapeHtml(cfg?.apiKey || "") + '" /></div>' +
            '<div class="field-group"><label for="syncProjectIdInput">Project ID</label><input id="syncProjectIdInput" type="text" value="' + escapeHtml(cfg?.projectId || "") + '" /></div>' +
          '</div>' +
          '<div class="action-row"><button type="button" class="btn btn-sm" id="saveSyncBtn">Save Sync</button><button type="button" class="btn btn-ghost btn-sm" id="exportJsonBtn">Export JSON</button></div>' +
        '</div>'
      )
    : "";

  return (
    '<div>' +
      '<div class="section-bar"><h2>Glass Palette</h2><span>' + escapeHtml(activePaletteLabel) + '</span></div>' +
      '<div class="line-block"><div class="chips" style="margin-top:0;">' + paletteChips + '</div></div>' +
      '<div class="section-bar"><h2>UPI ID</h2><span>@' + escapeHtml(activeUser.userId) + '</span></div>' +
      '<div class="line-block">' +
        '<div class="field-group"><label for="settingsUpiInput">Your UPI ID (for receiving payments)</label><input id="settingsUpiInput" type="text" value="' + escapeHtml(activeUser.upiId || "") + '" placeholder="' + DEMO_UPI_ID + '" /></div>' +
        '<button type="button" class="btn btn-primary btn-sm" id="saveSettingsUpiBtn" style="width:auto;">Save UPI ID</button>' +
      '</div>' +
      '<div class="section-bar"><h2>Group Members</h2><span>' + state.members.length + ' active</span></div>' +
      '<div class="line-block">' +
        '<div class="chips">' + memberChips + '</div>' +
        (isAdmin ? '<div class="grid-2" style="margin-top:12px;"><input id="newMemberName" type="text" placeholder="Member name" /><button type="button" class="btn" id="addMemberBtn">Add Member</button></div>' : "") +
      '</div>' +
      (isDemo
        ? '<div class="line-block" style="font-size:0.84rem; color:var(--text-muted);">Admin PIN, member management, and Firebase sync keys are disabled in Local Demo.</div>'
        : (!isAdmin ? '<div class="line-block"><button type="button" class="btn btn-primary" id="unlockAdminBtn">Verify PIN</button></div>' : "")) +
      adminBlock +
    '</div>'
  );
}

function renderBottomBar(activeTab, pendingCount) {
  const items = [
    { id: "split", label: "Split", icon: "\u2702", badge: 0 },
    { id: "dues", label: "Dues", icon: "\u20B9", badge: pendingCount },
    { id: "statement", label: "Statement", icon: "\u2261", badge: 0 },
    { id: "profile", label: "Profile", icon: "\u25CB", badge: 0 },
  ];
  return (
    '<nav class="bottom-nav" aria-label="Bottom Navigation">' +
      items.map((it) => (
        '<button type="button" class="bnav-btn ' + (activeTab === it.id ? "active" : "") + '" data-nav="' + it.id + '">' +
          (it.badge > 0 ? '<span class="bnav-badge">' + it.badge + '</span>' : "") +
          '<span class="bnav-icon">' + it.icon + '</span>' +
          '<span>' + it.label + '</span>' +
        '</button>'
      )).join("") +
    '</nav>'
  );
}


function animateCountUps() {
  document.querySelectorAll(".stat-value").forEach((el) => {
    const raw = (el.textContent || "").replace(/[^0-9.]/g, "");
    const target = Number(raw);
    if (!target || Number.isNaN(target)) return;
    const prefix = (el.textContent || "").includes("₹") ? "₹" : "";
    const start = performance.now();
    const dur = 320;
    function step(now) {
      const p = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = Math.round(target * eased * 100) / 100;
      el.textContent = prefix + cur;
      if (p < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  });
}


function spawnBurst(el) {
  try {
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rect = el && el.getBoundingClientRect ? el.getBoundingClientRect() : null;
    const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;

    const layer = document.createElement("div");
    layer.className = "udhar-burst-layer";
    const colors = [
      getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#a855f7",
      getComputedStyle(document.documentElement).getPropertyValue("--accent-secondary").trim() || "#ec4899",
      getComputedStyle(document.documentElement).getPropertyValue("--ok").trim() || "#10b981",
    ];
    const count = 10;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count;
      const dist = 24 + (i % 3) * 10;
      const dx = Math.cos(angle) * dist;
      const dy = Math.sin(angle) * dist - 6;
      const dot = document.createElement("span");
      dot.className = "udhar-burst-dot";
      dot.style.left = cx + "px";
      dot.style.top = cy + "px";
      dot.style.background = colors[i % colors.length];
      dot.style.boxShadow = "0 0 8px " + colors[i % colors.length];
      dot.style.setProperty("--dx", dx.toFixed(1) + "px");
      dot.style.setProperty("--dy", dy.toFixed(1) + "px");
      layer.appendChild(dot);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 560);
  } catch {}
}

function showGlassLaunchCurtain() {
  try {
    if (document.getElementById("udharLaunchCurtain")) return;
    const curtain = document.createElement("div");
    curtain.id = "udharLaunchCurtain";
    curtain.innerHTML = '<div class="udhar-curtain-badge">U</div><div class="udhar-curtain-label">Udhar</div>';
    document.body.appendChild(curtain);
    requestAnimationFrame(() => {
      setTimeout(() => {
        curtain.classList.add("hide");
        setTimeout(() => curtain.remove(), 360);
      }, 180);
    });
  } catch {}
}


function ensurePreapprovedUsers() {
  if (!Array.isArray(state.users)) state.users = [];
  const seeds = [
    {
      id: "u_hem",
      name: "Hem",
      handle: "hem",
      email: "hemkdarji8@gmail.com",
      role: "member",
      upi: "",
      avatar: "",
      active: true,
      password: "hemkdarji8",
    },
    {
      id: "u_mohak",
      name: "Mohak",
      handle: "mohak",
      email: "mohakpatel83@gmail.com",
      role: "member",
      upi: "",
      avatar: "",
      active: true,
      password: "mohakpatel83",
    },
  ];
  let changed = false;
  for (const s of seeds) {
    const idx = state.users.findIndex(
      (u) =>
        String(u.email || "").trim().toLowerCase() === s.email ||
        String(u.handle || "").trim().toLowerCase() === s.handle ||
        u.id === s.id
    );
    if (idx === -1) {
      state.users.push({ ...s });
      changed = true;
    } else {
      const cur = state.users[idx];
      if (String(cur.email || "").trim().toLowerCase() !== s.email) { cur.email = s.email; changed = true; }
      if (String(cur.handle || "").trim().toLowerCase() !== s.handle) { cur.handle = s.handle; changed = true; }
      if (cur.password !== s.password) { cur.password = s.password; changed = true; }
      if (!cur.name) { cur.name = s.name; changed = true; }
      if (cur.active === false) { cur.active = true; changed = true; }
    }
  }
  return changed;
}


function tryPreapprovedPassThrough() {
  const emailEl = document.querySelector("input[type='email'], input[name='email'], #loginEmail, #emailInput");
  const userEl = document.querySelector("#loginHandle, #handleInput, #usernameInput, input[name='handle'], input[name='username']");
  const passEl = document.querySelector("input[type='password'], input[name='password'], #loginPassword, #passwordInput");
  const rawEmail = String((emailEl && emailEl.value) || "").trim().toLowerCase();
  const rawUser = String((userEl && userEl.value) || "").trim().toLowerCase().replace(/^@/, "");
  const rawPass = String((passEl && passEl.value) || "").trim();

  const allowed = [
    {
      id: "u_mohak",
      name: "Mohak",
      handle: "mohak",
      email: "mohakpatel83@gmail.com",
      pass: "mohakpatel83",
      role: "member",
    },
    {
      id: "u_hem",
      name: "Hem",
      handle: "hem",
      email: "hemkdarji8@gmail.com",
      pass: "hemkdarji8",
      role: "member",
    },
  ];

  const match = allowed.find(
    (a) =>
      rawEmail === a.email ||
      rawUser === a.handle ||
      rawEmail === a.handle
  );
  if (!match) return false;
  if (rawPass && rawPass !== match.pass && rawPass !== match.handle) return false;

  ensurePreapprovedUsers();
  let uObj = Array.isArray(state.users)
    ? state.users.find((u) => u.id === match.id || String(u.email || "").toLowerCase() === match.email || String(u.handle || "").toLowerCase() === match.handle)
    : null;
  if (!uObj) {
    uObj = { id: match.id, name: match.name, handle: match.handle, email: match.email, role: match.role, upi: "", avatar: "", active: true, password: match.pass };
    state.users.push(uObj);
  }
  uObj.active = true;
  if ("currentUserId" in state) state.currentUserId = uObj.id;
  if ("activeUserId" in state) state.activeUserId = uObj.id;
  if ("loggedInUserId" in state) state.loggedInUserId = uObj.id;
  if ("sessionUserId" in state) state.sessionUserId = uObj.id;
  try {
    localStorage.setItem("udhar_current_user_id", uObj.id);
    localStorage.setItem("udhar_active_user", uObj.id);
    localStorage.setItem("udhar_session_user", JSON.stringify(uObj));
  } catch {}
  if (typeof persistState === "function") {
    try { persistState(); } catch {}
  }
  render();
  return true;
}

function render() {
  ensurePreapprovedUsers();
  
applyPalette(getPaletteId());
  applyThemeMode(getThemeMode());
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

  const isDemo = Boolean(state.session?.isDemo);
  const isAdmin = !isDemo && activeUser.role === "admin" && isAdminUnlocked();
  const visibleDebts = isAdmin ? state.debts : state.debts.filter((d) => d.debtorId === activeUser.id || d.payerId === activeUser.id);
  const openDebts = visibleDebts.filter((d) => d.status !== "settled");
  const myPendingCount = state.debts.filter((d) => d.status !== "settled" && d.debtorId === activeUser.id).length;
  const myOwe = openDebts.filter((d) => d.debtorId === activeUser.id).reduce((s, d) => s + d.amount, 0);
  const owedToMe = openDebts.filter((d) => d.payerId === activeUser.id).reduce((s, d) => s + d.amount, 0);

  const tabContent =
    {
      split: () => renderSplitTab(),
      dues: () => renderDuesTab(activeUser.id, isAdmin),
      statement: () => renderStatementTab(activeUser),
      profile: () => renderProfileTab(activeUser),
      settings: () => renderSettingsTab(activeUser, isAdmin),
    }[state.activeTab]?.() || renderSplitTab();

  const toggleLabel = getThemeMode() === "light" ? "Dark" : "Light";

  const myAlerts = getUserUnreadAlerts(activeUser.id);
  const alertBanner = myAlerts.length
    ? (
        '<div class="subtle-notice" style="border-left-color:var(--ok);">' +
          '<div>' +
            '<div style="font-size:0.74rem; font-weight:700; color:var(--ok); text-transform:uppercase; letter-spacing:0.04em;">Personal Alert (' + myAlerts.length + ')</div>' +
            '<div>' + escapeHtml(myAlerts[0].text) + '</div>' +
          '</div>' +
          '<div style="display:flex; gap:6px; flex-shrink:0;">' +
            '<button type="button" class="btn btn-sm" id="openMyAlertBtn">View</button>' +
            '<button type="button" class="btn btn-ghost btn-sm" id="dismissUserAlertsBtn">\u2715</button>' +
          '</div>' +
        '</div>'
      )
    : "";

  const toastBanner = subtleAlertText
    ? '<div class="subtle-notice"><span>' + escapeHtml(subtleAlertText) + '</span><button type="button" class="btn btn-ghost btn-sm" id="dismissNoticeBtn">\u2715</button></div>'
    : "";

  const duesSummary = state.activeTab === "dues"
    ? (
        '<div class="summary-strip">' +
          '<div class="stat-item"><div class="stat-label">You Owe</div><div class="stat-value owe">\u20B9' + round2(myOwe) + '</div></div>' +
          '<div class="stat-item" style="text-align:right;"><div class="stat-label">Owed to You</div><div class="stat-value get">\u20B9' + round2(owedToMe) + '</div></div>' +
        '</div>'
      )
    : "";

  root.innerHTML =
    '<header class="app-header"><div class="app-header-inner">' +
      '<div class="brand-mark" id="homeBrandBtn"><span class="brand-glyph">U</span><div><div class="brand-name">Udhar</div><div class="brand-meta">@' + escapeHtml(activeUser.userId) + '</div></div></div>' +
      '<nav class="desktop-nav">' + TABS.map((t) => '<button type="button" class="nav-link ' + (state.activeTab === t.id ? "active" : "") + '" data-nav="' + t.id + '">' + t.label + (t.id === "dues" ? " (" + openDebts.length + ")" : "") + '</button>').join("") + '</nav>' +
      '<div class="header-controls">' +
        '<button type="button" class="theme-toggle-btn" id="themeToggleBtn" aria-label="Toggle color theme">' + toggleLabel + '</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" id="signOutBtn">Log Out</button>' +
        '<button type="button" class="hamburger-btn" id="hamburgerBtn" aria-label="Toggle menu">' + (menuOpen ? "\u2715" : "\u2630") + '</button>' +
      '</div>' +
    '</div></header>' +
    '<div class="drawer-backdrop ' + (menuOpen ? "open" : "") + '" id="drawerBackdrop"></div>' +
    '<aside class="nav-drawer ' + (menuOpen ? "open" : "") + '" id="navDrawer">' +
      '<div class="drawer-head">' +
        '<div class="profile-row" style="border:none; padding:0; margin:0; gap:10px;">' + renderAvatar(activeUser) + '<div><div style="font-weight:700;">' + escapeHtml(activeUser.name) + '</div><div style="font-size:0.78rem; color:var(--text-muted);">@' + escapeHtml(activeUser.userId) + '</div></div></div>' +
        '<button type="button" class="hamburger-btn" id="closeDrawerBtn">\u2715</button>' +
      '</div>' +
      TABS.map((t) => '<button type="button" class="drawer-link ' + (state.activeTab === t.id ? "active" : "") + '" data-nav="' + t.id + '"><span>' + t.drawerLabel + '</span><span>' + (t.id === "dues" ? openDebts.length : "\u2192") + '</span></button>').join("") +
    '</aside>' +
    '<main class="flow-wrap" + (shouldAnimateView ? " view-transitioning" : "") + ">' + alertBanner + toastBanner + duesSummary + tabContent + '</main>' +
    renderBottomBar(state.activeTab, myPendingCount);

  shouldAnimateView = false;
  document.querySelectorAll("form").forEach((f) => {
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
    });
  });
  bindMainEvents(activeUser);
  hydrateQrs();
  animateCountUps();
}

function bindAuthEvents() {
  document.querySelectorAll("[data-role-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.session.pendingRole = btn.dataset.roleMode;
      saveLocalOnly();
      render();
    });
  });

  document.getElementById("localDemoBtn")?.addEventListener("click", () => {
    enterLocalDemoSession();
  });

  document.getElementById("memberLoginBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("memberLoginBtn");
    const email = (document.getElementById("authEmailInput")?.value || "").trim().toLowerCase();
    const rawHandle = (document.getElementById("authHandleInput")?.value || "").trim();
    const rawPwd = (document.getElementById("authPasswordInput")?.value || "").trim();
    const inviteInput = (document.getElementById("authInviteCodeInput")?.value || "").trim().toUpperCase();

    if (!email || !email.includes("@")) { notify("Enter a valid email address."); return render(); }
    const defPwd = defaultPasswordFromEmail(email);
    const handle = sanitizeHandle(rawHandle || defPwd);
    const password = rawPwd || defPwd;
    if (handle.length < 2) { notify("Enter a username of at least 2 characters."); return render(); }

    if (btn) {
      btn.disabled = true;
      btn.textContent = "Signing in...";
    }

    try {
      await refreshFromCloudOnce();
      let member = state.members.find((m) => (m.email || "").trim().toLowerCase() === email);

      if (!member && cloudDb) {
        try {
          const userSnap = await getDoc(doc(cloudDb, "udhar_users", email));
          if (userSnap.exists()) {
            const uData = userSnap.data() || {};
            member = makeMemberRecord({
              id: uData.id,
              userId: uData.userId || handle,
              name: uData.name || defPwd.charAt(0).toUpperCase() + defPwd.slice(1),
              email,
              password,
              role: email === ADMIN_EMAIL ? "admin" : (uData.role || "member"),
              upiId: uData.upiId || "",
            });
            if (uData.passwordHash) member.passwordHash = uData.passwordHash;
            state.members.push(member);
          }
        } catch {}
      }

      if (member) {
        const matchesStored = member.passwordHash
          ? hashSecret(password) === member.passwordHash
          : password === (member.password || defaultPasswordFromEmail(member.email));
        if (!matchesStored) {
          notify("Incorrect password. Default password is your email prefix before @."); return render();
        }
        if (member.role === "admin" && !verifyAdminPin("Enter 4-digit Admin PIN for " + ADMIN_EMAIL + ":")) return;
        member = {
          ...member,
          userId: !state.members.some((x) => x.id !== member.id && sanitizeHandle(x.userId) === handle) ? handle : member.userId,
          passwordHash: member.passwordHash || hashSecret(password),
          avatarDataUrl: loadLocalPfpForMember(member),
          updatedAt: Date.now(),
        };
        state.members = state.members.map((m) => (m.id === member.id ? member : m));
      } else {
        if (email !== ADMIN_EMAIL && !consumeInviteCode(inviteInput)) {
          notify("New accounts require a valid Admin Invitation Code."); return render();
        }
        if (state.members.some((x) => sanitizeHandle(x.userId) === handle)) {
          notify("@" + handle + " is already taken. Pick another username."); return render();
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

      state.session = { loggedIn: true, userId: member.id, role: member.role, isDemo: false, pendingEmail: email, pendingName: handle, pendingRole: member.role };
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
    if (email !== ADMIN_EMAIL) { notify("Only " + ADMIN_EMAIL + " is authorized as Admin."); return render(); }
    if (pin !== getAdminPin()) { notify("Incorrect Admin PIN."); return render(); }

    await refreshFromCloudOnce();
    sessionStorage.setItem(ADMIN_UNLOCK_KEY, "1");
    state.members = enforceAdminEmail(state.members);
    const admin = state.members.find((m) => m.role === "admin");

    state.session = { loggedIn: true, userId: admin.id, role: "admin", isDemo: false, pendingEmail: "", pendingName: "", pendingRole: "admin" };
    localDraft = loadUserDraft(admin.id, state.members);
    saveState();
    await syncUserRecordsToFirestore(admin);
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

    const palBtn = t.closest("[data-palette-id]");
    if (palBtn) {
      applyPalette(palBtn.getAttribute("data-palette-id"));
      notify("Updated glass palette");
      return render();
    }

    if (t.closest("#themeToggleBtn")) {
      e.preventDefault();
      const next = getThemeMode() === "light" ? "dark" : "light";
      applyThemeMode(next);
      return render();
    }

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
      shouldAnimateView = true;
      menuOpen = false;
      state.activeTab = nav.getAttribute("data-nav");
      saveLocalOnly();
      render();
      if (!state.session.isDemo) {
        refreshFromCloudOnce().then(() => render());
      }
      return;
    }

    if (t.closest("#signOutBtn")) {
      const wasDemo = Boolean(state.session?.isDemo);
      sessionStorage.removeItem(ADMIN_UNLOCK_KEY);
      menuOpen = false;
      if (wasDemo) {
        state = loadState();
        localDraft = loadUserDraft(state.session.userId, state.members);
      }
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

    const splitBtn = t.closest("#saveSplitBtn");
    if (splitBtn) { spawnBurst(splitBtn); return createDebts(); }

    const reqCash = t.closest("[data-req-cash]");
    if (reqCash) {
      const d = state.debts.find((x) => x.id === reqCash.getAttribute("data-req-cash"));
      if (d) {
        d.status = "cash_requested";
        d.updatedAt = Date.now();
        markAlertKeysSeen(me.id, ["cash:" + d.id, "new:" + d.id]);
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
        spawnBurst(settle);
        persistAndSync("Settled \u20B9" + d.amount);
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
      notify("Copied UPI ID: " + val); return render();
    }

    if (t.closest("#genInviteCodeBtn")) {
      const code = generateAdminInviteCode();
      notify("Generated invite code: " + code);
      return render();
    }

    const copyInvite = t.closest("[data-copy-invite]");
    if (copyInvite) {
      const code = copyInvite.getAttribute("data-copy-invite") || "";
      navigator.clipboard?.writeText(code).catch(() => {});
      notify("Copied invite code: " + code);
      return;
    }

    if (t.closest("#clearAvatarBtn")) {
      saveLocalPfpForMember(me, "");
      me.avatarDataUrl = "";
      me.avatarUrl = "";
      me.updatedAt = Date.now();
      saveLocalOnly();
      notify("Removed local profile photo");
      return render();
    }

    if (t.closest("#saveProfileBtn")) {
      const nameVal = (document.getElementById("profileNameInput")?.value || "").trim();
      const handleVal = sanitizeHandle(document.getElementById("profileUserIdInput")?.value || "");
      const upiVal = (document.getElementById("profileUpiInput")?.value || "").trim();
      const pwdVal = (document.getElementById("profilePasswordInput")?.value || "").trim();
      if (!nameVal) { notify("Display name cannot be empty."); return render(); }
      if (handleVal && state.members.some((m) => m.id !== me.id && sanitizeHandle(m.userId) === handleVal)) {
        notify("@" + handleVal + " is already taken."); return render();
      }
      me.name = nameVal;
      if (handleVal) me.userId = handleVal;
      me.upiId = upiVal;
      if (pwdVal) me.passwordHash = hashSecret(pwdVal);
      me.updatedAt = Date.now();
      saveState();
      syncUserRecordsToFirestore(me).catch(() => {});
      notify("Profile saved");
      return render();
    }

    if (t.closest("#saveSettingsUpiBtn")) {
      me.upiId = (document.getElementById("settingsUpiInput")?.value || "").trim();
      me.updatedAt = Date.now();
      saveState();
      syncUserRecordsToFirestore(me).catch(() => {});
      notify("UPI ID saved");
      return render();
    }

    if (t.closest("#addMemberBtn")) {
      const inp = document.getElementById("newMemberName");
      const rawName = (inp?.value || "").trim();
      if (!rawName) return;
      const base = sanitizeHandle(rawName) || "member";
      let handle = base;
      let n = 2;
      while (state.members.some((m) => sanitizeHandle(m.userId) === handle)) handle = base + n++;
      const added = makeMemberRecord({ userId: handle, name: rawName, password: handle });
      state.members.push(added);
      if (inp) inp.value = "";
      saveState();
      syncUserRecordsToFirestore(added).catch(() => {});
      notify("Added " + rawName);
      return render();
    }

    const rmMem = t.closest("[data-rm-member]");
    if (rmMem) {
      const mid = rmMem.getAttribute("data-rm-member");
      if (mid && mid !== me.id) {
        state.members = state.members.filter((m) => m.id !== mid);
        return persistAndSync("Removed member");
      }
    }

    if (t.closest("#unlockAdminBtn")) {
      if (state.session?.isDemo) return;
      if (verifyAdminPin()) return render();
      return;
    }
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
    if (t.id === "stmtSearchInput") {
      statementQuery = t.value;
      const pos = typeof t.selectionStart === "number" ? t.selectionStart : statementQuery.length;
      render();
      const nextInp = document.getElementById("stmtSearchInput");
      if (nextInp) {
        nextInp.focus();
        try { nextInp.setSelectionRange(pos, pos); } catch {}
      }
      return;
    }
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
        saveLocalPfpForMember(me, dataUrl);
        me.avatarDataUrl = dataUrl;
        me.updatedAt = Date.now();
        saveLocalOnly();
        notify("Profile photo saved locally");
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
  if (document.visibilityState === "visible" && cloudDocRef && syncMode === "cloud" && !state.session.isDemo) {
    refreshFromCloudOnce().then(() => render());
  }
});

window.addEventListener("focus", () => {
  if (cloudDocRef && syncMode === "cloud" && !state.session.isDemo) {
    refreshFromCloudOnce().then(() => render());
  }
});

applyPalette(getPaletteId());
applyThemeMode(getThemeMode());
showGlassLaunchCurtain();
initCloudSync();
render();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/udhar-app/sw.js").catch(() => {});
  });
}
