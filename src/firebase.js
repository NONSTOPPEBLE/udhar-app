import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  onSnapshot,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDg9yDla0yrbyjGlmH4FqXR1IvTwcOF_ps",
  authDomain: "udhar-app-9c23e.firebaseapp.com",
  databaseURL: "https://udhar-app-9c23e-default-rtdb.firebaseio.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "udhar-app-9c23e",
  storageBucket: "udhar-app-9c23e.firebasestorage.app",
  messagingSenderId: "750033284553",
  appId: "1:750033284553:web:27634be5d0452cb7dccc18",
  measurementId: "G-QDK3PR64KJ",
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const ADMIN_EMAIL = "vatsalgame28@gmail.com";

export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function logoutFirebase() {
  await signOut(auth);
}

export function subscribeAuth(callback) {
  return onAuthStateChanged(auth, callback);
}

export function getLedgerRef(roomId = "main-room") {
  return doc(db, "rooms", roomId);
}

export async function loadRoomOnce(roomId = "main-room") {
  const snap = await getDoc(getLedgerRef(roomId));
  return snap.exists() ? snap.data() : null;
}

export async function saveRoomData(data, roomId = "main-room") {
  await setDoc(
    getLedgerRef(roomId),
    {
      ...data,
      updatedAt: Date.now(),
    },
    { merge: true }
  );
}

export function subscribeRoom(roomId, onData, onError) {
  return onSnapshot(
    getLedgerRef(roomId),
    (snap) => {
      if (snap.exists()) onData(snap.data());
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}
