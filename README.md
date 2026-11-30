# Udhar Ledger (udhar-app)

A glassmorphic, local-first group expense splitter and UPI settlement ledger built with Vanilla JS, Vite, and Firebase Firestore, deployed via GitHub Pages and packaged as an Android TWA/PWA.

- Live Web App: [https://nonstoppeble.github.io/udhar-app/](https://nonstoppeble.github.io/udhar-app/)
- Author: Vatsal Gavit (@NONSTOPPEBLE)

## Key Features
- Itemized portion splitting with per-person quantity multipliers (1x-5x) and live split bars.
- Automated UPI payment links and QR generation (qrcode) with Pending, Cash Requested, and Settled states.
- Admin room (hostel-circle) gated by invitation codes and a 4-digit Admin PIN.
- Local-first localStorage persistence with real-time Firestore sync and JSON backup export.
- Local-only profile photos compressed in-browser and stored in localStorage (never uploaded to Firestore).
- Dark and Light modes, subtle translucent header, solid inputs, and smooth SVG activity chart.

## Local Development
npm install
npm run dev
npm run build
