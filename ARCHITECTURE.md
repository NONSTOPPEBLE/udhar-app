# System Architecture (ARCHITECTURE.md)

## Data Flow
- Primary UI and state live in src/main.js with localStorage persistence (udhar_ledger_v8).
- Optional cloud sync writes room/user/debt data to Firestore while stripping local profile images.
- Local profile photos stay strictly on-device under udhar_local_pfp_v1_*.
- Local Demo mode isolates temporary demo state so signing out restores clean persisted state.
