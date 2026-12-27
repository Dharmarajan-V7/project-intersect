# AGENTS.md

Project rules and constraints for all stages of this build.

- **Product**: Field visit app for an iPhone distributor in Tamil Nadu. 12 BDMs visit about 820 retail outlets. One manager oversees them. Build for the BDM first.
- **Stack**: Next.js (App Router), TypeScript, Tailwind, Supabase (Postgres, Auth, row level security), Vercel.
- **Platforms**: Mobile first for BDM screens, desktop first for manager screens. Must work in Safari on iPhone and Chrome on Android. Do not use the Web NFC API.
- **Security & Access Control**: A BDM reads and writes only their own outlets and visits, enforced in the database (Row Level Security).
- **Data Integrity**: Visit times are set by the server and never typed or edited.
- **Checklist Limit**: Exactly 5 required items per outlet type (shared 1–3: sales vs last month, blocker, help action with owner & due date; type-specific 4–5). Collection and next order are separate fields. No duplicate follow-ups.
- **Locale & Secrets**: Timezone `Asia/Kolkata`. Indian rupee formatting (`INR` / `₹`). Secrets only in `.env.local`.
- **Testing & Reporting**: After each task, test it and tell the user what you tested and what you did not.
