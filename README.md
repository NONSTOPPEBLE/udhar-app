# Udhar Ledger (`udhar-app`)

A lightweight, ₹0-cost itemized expense and debt tracker built with Vite and Vanilla JS, hosted via GitHub Pages.

- **Live App:** https://nonstoppeble.github.io/udhar-app/
- **Author:** NONSTOPPEBLE

## Features
- Flexible itemized bill splitting (per-item quantity, price, and custom participant selection).
- Automated per-member debt calculation with due dates.
- Fixed-amount QR image upload and QR/Cash settlement tracking (`Unpaid` → `Pending Check` → `Settled`).
- Local-first `localStorage` + JSON export/import, with optional Firebase Firestore room sync.

## Local Development
```bash
npm install
npm run dev