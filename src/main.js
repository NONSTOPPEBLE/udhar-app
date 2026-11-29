import "./style.css";
import {
  ADMIN_EMAIL,
  loginWithGoogle,
  logoutFirebase,
  subscribeAuth,
  loadRoomOnce,
  saveRoomData,
  subscribeRoom,
} from "./firebase.js";
import {
  slugHandle,
  formatINR,
  hashPin,
  computeBalances,
  simplifyDebts,
} from "./ledger.js";

const LOCAL_DATA_KEY = "udhar_v2_room_data";
const SESSION_KEY = "udhar_v2_session";
const PIN_HASH_KEY = "udhar_v2_admin_pin_hash";

function loadLocalRoom() {
  try {
    const raw = localStorage.getItem(LOCAL_DATA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        roomId: parsed.roomId || "main-room",
        members: Array.isArray(parsed.members) ? parsed.members : [],
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        settlements: Array.isArray(parsed.settlements) ? parsed.settlements : [],
      };
    }
  } catch {}
  return { roomId: "main-room", members: [], expenses: [], settlements: [] };
}

function loadSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { loggedIn: false, role: "member", email: "", name: "", handle: "", googleVerified: false };
}

let room = loadLocalRoom();
let session = loadSession();
let authMode = "member"; // "member" | "admin"
let activeTab = "split"; // "split" | "dues" | "members" | "settings"
let syncStatus = "Connecting...";
let unsubscribeRoom = null;

function persistLocal() {
  localStorage.setItem(LOCAL_DATA_KEY, JSON.stringify(room));
  localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

async function syncToCloud() {
  persistLocal();
  try {
    await saveRoomData(
      {
        members: room.members,
        expenses: room.expenses,
        settlements: room.settlements,
      },
      room.roomId
    );
    syncStatus = "Cloud Synced";
  } catch (err) {
    syncStatus = "Local Saved (Offline/Rules)";
  }
}

function attachRoomSync() {
  if (unsubscribeRoom) unsubscribeRoom();
  unsubscribeRoom = subscribeRoom(
    room.roomId,
    (cloud) => {
      room = {
        ...room,
        members: Array.isArray(cloud.members) ? cloud.members : room.members,
        expenses: Array.isArray(cloud.expenses) ? cloud.expenses : room.expenses,
        settlements: Array.isArray(cloud.settlements) ? cloud.settlements : room.settlements,
      };
      syncStatus = "Cloud Live";
      persistLocal();
      render();
    },
    () => {
      syncStatus = "Local Mode";
    }
  );
}

function ensureMemberExists({ name, email = "", handle = "" }) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanHandle = slugHandle(handle || name || cleanEmail.split("@")[0]);
  let existing = room.members.find(
    (m) =>
      (cleanEmail && m.email?.toLowerCase() === cleanEmail) ||
      (cleanHandle && m.handle === cleanHandle)
  );
  if (!existing) {
    existing = {
      id: "m_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      name: (name || cleanHandle.replace("@", "") || "Member").trim(),
      email: cleanEmail,
      handle: cleanHandle || "@member",
    };
    room.members.push(existing);
  }
  return existing;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderLogin() {
  const hasSavedPin = Boolean(localStorage.getItem(PIN_HASH_KEY));
  return `
    <div class="shell">
      <div class="brand-hero">
        <div class="udhar-emblem" aria-hidden="true">
          <svg width="34" height="34" viewBox="0 0 36 36" fill="none">
            <rect x="4" y="4" width="28" height="28" rx="8" stroke="#FFFFFF" stroke-width="2.4"/>
            <path d="M12 12H24M12 16.5H24M14 12C17.5 12 19.5 14 19.5 16.5C19.5 19 17.5 20.8 14 20.8H13L21.5 26" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="26.5" cy="25.5" r="3" fill="#A7F3D0"/>
          </svg>
        </div>
        <h1 class="brand-title">
          Udhar <span class="official-badge">Official</span>
        </h1>
        <p class="brand-sub">Split expenses, track group balances &amp; settle dues cleanly</p>
      </div>

      <div class="card">
        <div class="tabs">
          <button class="tab-btn ${authMode === "member" ? "active" : ""}" data-auth-mode="member">Member Sign In</button>
          <button class="tab-btn ${authMode === "admin" ? "active" : ""}" data-auth-mode="admin">Admin Sign In</button>
        </div>

        <button id="googleBtn" class="btn btn-google" type="button">
          <svg width="18" height="18" viewBox="0 0 48 48">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
          </svg>
          Continue with Google
        </button>

        ${
          authMode === "member"
            ? `
          <div class="divider">or join instantly with @username</div>
          <label for="memberName">Your Name</label>
          <input id="memberName" type="text" placeholder="e.g. Vatsal" />
          <label for="memberHandle">@username Handle</label>
          <input id="memberHandle" type="text" placeholder="e.g. @vatsal" />
          <button id="quickJoinBtn" class="btn btn-primary" type="button">Enter Ledger as Member</button>
        `
            : `
          <div class="divider">Admin Verification (${ADMIN_EMAIL})</div>
          <label for="adminPinInput">${hasSavedPin ? "Enter 4-Digit Admin PIN" : "Create New 4-Digit Admin PIN"}</label>
          <input id="adminPinInput" type="password" inputmode="numeric" maxlength="4" placeholder="••••" />
          <button id="adminPinBtn" class="btn btn-primary" type="button">
            ${session.googleVerified && session.email === ADMIN_EMAIL ? "Unlock Admin Dashboard" : "Verify Google & Unlock Admin"}
          </button>
          <p class="muted" style="margin:0.6rem 0 0; text-align:center;">
            Requires Google sign-in as <strong>${ADMIN_EMAIL}</strong> + 4-digit PIN.
          </p>
        `
        }
      </div>

      <div class="creator-card">
        <div class="creator-eyebrow">Built by</div>
        <div class="creator-name">Vatsal Gavit</div>
        <div class="creator-chips">
          <a class="chip-link" href="https://github.com/NONSTOPPEBLE" target="_blank" rel="noopener noreferrer">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56v-2.02c-3.2.7-3.87-1.54-3.87-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.18-3.08-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.83 1.18 3.08 0 4.41-2.69 5.39-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/></svg>
            <span>GitHub</span>
            <span class="chip-handle">@NONSTOPPEBLE</span>
          </a>
          <a class="chip-link" href="https://instagram.com/vatsal.gavitt" target="_blank" rel="noopener noreferrer">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/></svg>
            <span>Instagram</span>
            <span class="chip-handle">@vatsal.gavitt</span>
          </a>
          <a class="chip-link" href="https://www.linkedin.com/in/vatsal-gavit-787608274" target="_blank" rel="noopener noreferrer">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M19 3A2 2 0 0 1 21 5V19A2 2 0 0 1 19 21H5A2 2 0 0 1 3 19V5A2 2 0 0 1 5 3H19ZM8.34 17.34V10.67H6.12V17.34H8.34ZM7.23 9.76C8.01 9.76 8.5 9.24 8.5 8.59C8.48 7.92 8.01 7.42 7.25 7.42C6.49 7.42 6 7.92 6 8.59C6 9.24 6.47 9.76 7.22 9.76H7.23ZM17.88 17.34V13.57C17.88 11.55 16.8 10.61 15.36 10.61C14.2 10.61 13.68 11.25 13.39 11.7V10.67H11.17C11.2 11.15 11.17 17.34 11.17 17.34H13.39V13.62C13.39 13.42 13.41 13.22 13.47 13.08C13.63 12.68 13.99 12.27 14.6 12.27C15.39 12.27 15.66 12.87 15.66 13.75V17.34H17.88Z"/></svg>
            <span>LinkedIn</span>
            <span class="chip-handle">Vatsal Gavit</span>
          </a>
        </div>
      </div>
    </div>
  `;
}

function renderDashboard() {
  const balances = computeBalances(room.members, room.expenses, room.settlements);
  const transfers = simplifyDebts(room.members, room.expenses, room.settlements);
  const memberMap = Object.fromEntries(room.members.map((m) => [m.id, m]));

  let tabHtml = "";

  if (activeTab === "split") {
    tabHtml = `
      <div class="card">
        <h3 style="margin:0 0 0.8rem;">Add New Expense</h3>
        ${
          room.members.length === 0
            ? `<p class="muted">Add at least one member in the <strong>Members</strong> tab first.</p>`
            : `
          <label for="expTitle">Expense Description</label>
          <input id="expTitle" type="text" placeholder="e.g. Hostel Dinner, Chai, Auto" />

          <label for="expAmount">Total Amount (₹)</label>
          <input id="expAmount" type="number" step="0.01" min="1" placeholder="e.g. 240" />

          <label for="expPayer">Paid By</label>
          <select id="expPayer">
            ${room.members
              .map((m) => `<option value="${m.id}">${escapeHtml(m.name)} (${escapeHtml(m.handle)})</option>`)
              .join("")}
          </select>

          <label>Split Equally Among</label>
          <div class="check-grid">
            ${room.members
              .map(
                (m) => `
              <label class="check-item">
                <input type="checkbox" name="splitMember" value="${m.id}" checked />
                <span>${escapeHtml(m.name)}</span>
              </label>
            `
              )
              .join("")}
          </div>

          <button id="addExpenseBtn" class="btn btn-primary" type="button">Save Expense Split</button>
        `
        }
      </div>

      <div class="card">
        <h3 style="margin:0 0 0.6rem;">Recent Expenses (${room.expenses.length})</h3>
        ${
          room.expenses.length === 0
            ? `<p class="muted">No expenses logged yet.</p>`
            : room.expenses
                .slice()
                .reverse()
                .map((e) => {
                  const payer = memberMap[e.payerId];
                  return `
                  <div class="row">
                    <div>
                      <strong>${escapeHtml(e.title)}</strong>
                      <div class="muted">Paid by ${escapeHtml(payer?.name || "Unknown")} • ${Object.keys(e.splits || {}).length} split</div>
                    </div>
                    <div style="text-align:right;">
                      <div class="pos">${formatINR(e.amount)}</div>
                      ${
                        session.role === "admin"
                          ? `<button class="btn btn-danger btn-sm" data-del-exp="${e.id}" style="margin-top:0.25rem;">Delete</button>`
                          : ""
                      }
                    </div>
                  </div>
                `;
                })
                .join("")
        }
      </div>
    `;
  } else if (activeTab === "dues") {
    tabHtml = `
      <div class="card">
        <h3 style="margin:0 0 0.6rem;">Simplified Settlements</h3>
        ${
          transfers.length === 0
            ? `<p class="muted">All settled up! Zero pending transfers.</p>`
            : transfers
                .map((t) => {
                  const from = memberMap[t.fromId];
                  const to = memberMap[t.toId];
                  return `
                  <div class="row">
                    <div>
                      <strong>${escapeHtml(from?.name || "?")}</strong> pays <strong>${escapeHtml(to?.name || "?")}</strong>
                      <div class="muted">${escapeHtml(from?.handle || "")} → ${escapeHtml(to?.handle || "")}</div>
                    </div>
                    <div style="text-align:right;">
                      <div class="neg" style="margin-bottom:0.3rem;">${formatINR(t.amount)}</div>
                      <button class="btn btn-primary btn-sm" data-settle-from="${t.fromId}" data-settle-to="${t.toId}" data-settle-amt="${t.amount}">
                        Mark Paid
                      </button>
                    </div>
                  </div>
                `;
                })
                .join("")
        }
      </div>

      <div class="card">
        <h3 style="margin:0 0 0.6rem;">Net Member Balances</h3>
        ${
          room.members.length === 0
            ? `<p class="muted">No members yet.</p>`
            : room.members
                .map((m) => {
                  const bal = balances[m.id] || 0;
                  const cls = bal > 0.01 ? "pos" : bal < -0.01 ? "neg" : "muted";
                  const label = bal > 0.01 ? `Gets ${formatINR(bal)}` : bal < -0.01 ? `Owes ${formatINR(-bal)}` : "Settled";
                  return `
                  <div class="row">
                    <div>
                      <strong>${escapeHtml(m.name)}</strong>
                      <div class="muted">${escapeHtml(m.handle)}</div>
                    </div>
                    <div class="${cls}">${label}</div>
                  </div>
                `;
                })
                .join("")
        }
      </div>
    `;
  } else if (activeTab === "members") {
    tabHtml = `
      <div class="card">
        <h3 style="margin:0 0 0.8rem;">Add Group Member</h3>
        <label for="newMemberName">Display Name</label>
        <input id="newMemberName" type="text" placeholder="e.g. Sandhya" />
        <label for="newMemberHandle">@username Handle</label>
        <input id="newMemberHandle" type="text" placeholder="e.g. @sandhya" />
        <button id="addMemberBtn" class="btn btn-primary" type="button">Add Member</button>
      </div>

      <div class="card">
        <h3 style="margin:0 0 0.6rem;">Members (${room.members.length})</h3>
        ${
          room.members.length === 0
            ? `<p class="muted">No members added yet.</p>`
            : room.members
                .map(
                  (m) => `
              <div class="row">
                <div>
                  <strong>${escapeHtml(m.name)}</strong>
                  <div class="muted">${escapeHtml(m.handle)} ${m.email ? "• " + escapeHtml(m.email) : ""}</div>
                </div>
                ${
                  session.role === "admin"
                    ? `<button class="btn btn-danger btn-sm" data-del-member="${m.id}">Remove</button>`
                    : `<span class="pill">Active</span>`
                }
              </div>
            `
                )
                .join("")
        }
      </div>
    `;
  } else {
    tabHtml = `
      <div class="card">
        <h3 style="margin:0 0 0.6rem;">Room &amp; Security</h3>
        <p class="muted">Signed in as <strong>${escapeHtml(session.name || session.handle)}</strong> (${session.role.toUpperCase()})</p>
        <label for="roomIdInput">Shared Room ID</label>
        <input id="roomIdInput" type="text" value="${escapeHtml(room.roomId)}" />
        <button id="switchRoomBtn" class="btn btn-ghost" type="button" style="margin-bottom:0.65rem;">Switch / Sync Room</button>
        ${
          session.role === "admin"
            ? `<button id="resetRoomBtn" class="btn btn-danger" type="button" style="margin-bottom:0.65rem;">Reset All Room Expenses &amp; Settlements</button>`
            : ""
        }
        <button id="logoutBtn" class="btn btn-ghost" type="button">Sign Out</button>
      </div>
    `;
  }

  return `
    <div class="shell">
      <div class="topbar">
        <div>
          <strong style="font-size:1.15rem;">Udhar Ledger</strong>
          <div class="muted">${escapeHtml(room.roomId)} • ${escapeHtml(syncStatus)}</div>
        </div>
        <span class="pill">${session.role === "admin" ? "ADMIN" : escapeHtml(session.handle || "MEMBER")}</span>
      </div>

      <div class="tabs four">
        <button class="tab-btn ${activeTab === "split" ? "active" : ""}" data-tab="split">Split</button>
        <button class="tab-btn ${activeTab === "dues" ? "active" : ""}" data-tab="dues">Dues</button>
        <button class="tab-btn ${activeTab === "members" ? "active" : ""}" data-tab="members">Members</button>
        <button class="tab-btn ${activeTab === "settings" ? "active" : ""}" data-tab="settings">Settings</button>
      </div>

      ${tabHtml}
    </div>
  `;
}

function bindEvents() {
  document.querySelectorAll("[data-auth-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      authMode = btn.getAttribute("data-auth-mode");
      render();
    });
  });

  document.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.getAttribute("data-tab");
      render();
    });
  });

  document.getElementById("googleBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("googleBtn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Connecting to Google...";
    }
    try {
      const user = await loginWithGoogle();
      const email = (user.email || "").toLowerCase();
      const member = ensureMemberExists({
        name: user.displayName || email.split("@")[0],
        email,
      });

      if (authMode === "admin" && email === ADMIN_EMAIL) {
        session = {
          loggedIn: false,
          role: "admin",
          email,
          name: member.name,
          handle: member.handle,
          googleVerified: true,
        };
        persistLocal();
        render();
        return;
      }

      session = {
        loggedIn: true,
        role: "member",
        email,
        name: member.name,
        handle: member.handle,
        googleVerified: true,
      };
      await syncToCloud();
      attachRoomSync();
      render();
    } catch (err) {
      if (err?.code !== "auth/popup-closed-by-user") {
        window.alert(`Google Sign-In error (${err?.code || "error"}): ${err?.message || "Try again."}`);
      }
      render();
    }
  });

  document.getElementById("quickJoinBtn")?.addEventListener("click", async () => {
    const name = document.getElementById("memberName")?.value.trim();
    const rawHandle = document.getElementById("memberHandle")?.value.trim();
    const handle = slugHandle(rawHandle || name);
    if (!handle) {
      window.alert("Enter your name or @username handle.");
      return;
    }
    const member = ensureMemberExists({ name: name || handle.replace("@", ""), handle });
    session = {
      loggedIn: true,
      role: "member",
      email: member.email || "",
      name: member.name,
      handle: member.handle,
      googleVerified: false,
    };
    await syncToCloud();
    attachRoomSync();
    render();
  });

  document.getElementById("adminPinBtn")?.addEventListener("click", async () => {
    const pin = (document.getElementById("adminPinInput")?.value || "").trim();
    if (!/^\d{4}$/.test(pin)) {
      window.alert("Enter a valid 4-digit numeric PIN.");
      return;
    }
    if (!session.googleVerified || session.email !== ADMIN_EMAIL) {
      window.alert(`Tap "Continue with Google" using ${ADMIN_EMAIL} first.`);
      return;
    }
    const enteredHash = await hashPin(pin);
    const savedHash = localStorage.getItem(PIN_HASH_KEY);
    if (!savedHash) {
      localStorage.setItem(PIN_HASH_KEY, enteredHash);
    } else if (savedHash !== enteredHash) {
      window.alert("Incorrect 4-digit Admin PIN.");
      return;
    }
    const member = ensureMemberExists({ name: session.name || "Vatsal Gavit", email: ADMIN_EMAIL });
    session = {
      ...session,
      loggedIn: true,
      role: "admin",
      name: member.name,
      handle: member.handle,
    };
    await syncToCloud();
    attachRoomSync();
    render();
  });

  document.getElementById("addMemberBtn")?.addEventListener("click", async () => {
    const name = document.getElementById("newMemberName")?.value.trim();
    const handle = slugHandle(document.getElementById("newMemberHandle")?.value.trim() || name);
    if (!name || !handle) {
      window.alert("Enter both display name and @username.");
      return;
    }
    ensureMemberExists({ name, handle });
    await syncToCloud();
    render();
  });

  document.querySelectorAll("[data-del-member]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-del-member");
      room.members = room.members.filter((m) => m.id !== id);
      await syncToCloud();
      render();
    });
  });

  document.getElementById("addExpenseBtn")?.addEventListener("click", async () => {
    const title = document.getElementById("expTitle")?.value.trim();
    const amount = parseFloat(document.getElementById("expAmount")?.value || "0");
    const payerId = document.getElementById("expPayer")?.value;
    const selectedIds = Array.from(document.querySelectorAll('input[name="splitMember"]:checked')).map(
      (el) => el.value
    );

    if (!title || !(amount > 0) || !payerId || selectedIds.length === 0) {
      window.alert("Fill in description, positive amount, payer, and at least one split member.");
      return;
    }

    const perHead = Math.round((amount / selectedIds.length) * 100) / 100;
    const splits = {};
    let allocated = 0;
    selectedIds.forEach((id, idx) => {
      if (idx === selectedIds.length - 1) {
        splits[id] = Math.round((amount - allocated) * 100) / 100;
      } else {
        splits[id] = perHead;
        allocated += perHead;
      }
    });

    room.expenses.push({
      id: "e_" + Date.now().toString(36),
      title,
      amount,
      payerId,
      splits,
      createdAt: Date.now(),
    });

    await syncToCloud();
    render();
  });

  document.querySelectorAll("[data-del-exp]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.getAttribute("data-del-exp");
      room.expenses = room.expenses.filter((e) => e.id !== id);
      await syncToCloud();
      render();
    });
  });

  document.querySelectorAll("[data-settle-from]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const fromId = btn.getAttribute("data-settle-from");
      const toId = btn.getAttribute("data-settle-to");
      const amount = parseFloat(btn.getAttribute("data-settle-amt") || "0");
      if (!(amount > 0)) return;
      room.settlements.push({
        id: "s_" + Date.now().toString(36),
        fromId,
        toId,
        amount,
        createdAt: Date.now(),
      });
      await syncToCloud();
      render();
    });
  });

  document.getElementById("switchRoomBtn")?.addEventListener("click", async () => {
    const nextRoom = (document.getElementById("roomIdInput")?.value || "").trim();
    if (!nextRoom) return;
    room = { roomId: nextRoom, members: [], expenses: [], settlements: [] };
    const existing = await loadRoomOnce(nextRoom);
    if (existing) {
      room = { ...room, ...existing };
    }
    persistLocal();
    attachRoomSync();
    render();
  });

  document.getElementById("resetRoomBtn")?.addEventListener("click", async () => {
    if (!window.confirm("Clear all expenses and settlements in this room?")) return;
    room.expenses = [];
    room.settlements = [];
    await syncToCloud();
    render();
  });

  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    try {
      await logoutFirebase();
    } catch {}
    session = { loggedIn: false, role: "member", email: "", name: "", handle: "", googleVerified: false };
    persistLocal();
    render();
  });
}

function render() {
  const root = document.getElementById("app");
  if (!root) return;
  root.innerHTML = session.loggedIn ? renderDashboard() : renderLogin();
  bindEvents();
}

subscribeAuth((user) => {
  if (user?.email) {
    session.googleVerified = true;
    session.email = user.email.toLowerCase();
  }
});

if (session.loggedIn) {
  attachRoomSync();
}
render();
