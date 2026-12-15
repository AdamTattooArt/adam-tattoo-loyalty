# Adam Tattoo Art — Loyalty Card App

A mobile-first web app (PWA) for Adam Tattoo Art clients in Peterborough: clients register with name + mobile + 4-digit PIN, collect stamps after each tattoo, and unlock discount vouchers. The studio owner uses a password-protected admin page to add sessions and redeem vouchers.

## Loyalty rules (built in)

| Session | Stamp tier | Stamps to unlock | Discount |
|---|---|---|---|
| Full-day session | Full Day | 3 | 25% off next tattoo |
| £150 or more | £150+ | 4 | 20% off |
| £100–£149 | £100+ | 5 | 15% off |
| Under £100 | — | no stamp (still recorded) | — |

- Each session earns **one stamp in the highest tier it qualifies for**.
- When a tier reaches its target, a **discount voucher** unlocks for the client's next tattoo.
- Redeeming a voucher resets that tier's stamps to 0 and records the redemption.
- Stamp targets and discount percentages are settings in Admin (defaults above).

## Run it locally

```bash
npm install
npm start
```

Then open:

- Client app: http://localhost:3000
- Admin: http://localhost:3000/admin  (default password: `adam-admin-2026` — **change it**, see below)

A demo client is seeded so you can see it working: mobile `07000000000`, PIN `1234` (labelled DEMO). Delete it from Admin → "Delete DEMO data" before real clients join.

## Put it online free (Render.com)

1. Create a free account at https://render.com (sign in with GitHub is easiest).
2. Push this folder to a GitHub repository (private is fine).
3. In Render: **New → Web Service** → connect the repository.
4. Settings:
   - Runtime: **Node**
   - Build command: `npm install`
   - Start command: `npm start`
   - Instance type: **Free**
5. Add environment variables (Environment tab):
   - `ADMIN_PASSWORD` = a strong password only you know
   - `SESSION_SECRET` = any long random text
   - `APP_URL` = your Render URL, e.g. `https://adam-tattoo-loyalty.onrender.com`
6. Deploy. Your app is live at the Render URL. Note: the free tier sleeps when idle (first open of the day takes ~30s) and the SQLite file resets on redeploy — for a permanent database, attach a Render persistent disk and set `DB_PATH` to a file on it (paid), or move to a hosted database later.

## Change the admin password

Set the `ADMIN_PASSWORD` environment variable (locally: `ADMIN_PASSWORD=yourpassword npm start`; on Render: Environment tab). If unset, the default `adam-admin-2026` is used — do not leave the default on a public site.

## Change stamps or discounts

Admin page → Settings: each tier (Full Day / £150+ / £100+) has its own "Stamps needed" and "Discount %" — change and Save. Defaults: Full Day 3 stamps → 25%, £150+ 4 stamps → 20%, £100+ 5 stamps → 15%.

## Portfolio — "My Work" gallery

The client app has a **My Work** gallery (visible to everyone, even before login): a photo grid of your tattoos with title + style, tap any photo for a larger view, and filter chips appear automatically when you have more than one style.

**Add or remove works:** Admin page → **Portfolio — My Work** → choose a photo (JPG/PNG/WebP/GIF, max 8 MB), add a title, a style/category (e.g. Black & Grey, Fine Line, Japanese, Realism, Cover-up) and an optional short description → **Add to My Work**. In the list below you can move works up/down (controls the gallery order) or delete them. The gallery starts seeded with five of your real work photos; delete or reorder them like any other work.

Uploaded photos are stored as files on the server's disk (in `public/uploads/`, or the folder set by the `UPLOADS_DIR` environment variable) with their titles/styles in the database. **Honest note for Render's free tier:** both the SQLite database and uploaded photos live on the instance's disk, which **resets on every redeploy** — so works you upload after deploying would disappear on the next redeploy. For permanence, attach a Render persistent disk (paid) and point `DB_PATH` and `UPLOADS_DIR` at it, or move photos to hosted storage later. The five seeded photos are part of the project files, so they come back on every deploy.

## QR poster for the studio

1. Set your real app URL in **one place**: `APP_URL` in `config.js` (or the `APP_URL` env var).
2. Run `npm run poster` — this regenerates `poster/poster.html` with a QR code pointing at that URL.
3. Open `poster/poster.html` in a browser and print (Ctrl/Cmd+P) — it's sized for A5. Choose "Save as PDF" in the print dialog if you want a PDF for a print shop.

## Files

- `server.js` — Express server + API + SQLite database (`loyalty.db`, created on first run)
- `config.js` — app URL, booking link, tier targets
- `public/` — client app (loyalty card + My Work gallery), admin page, PWA manifest + service worker + icons
- `public/uploads/` — portfolio photos (seeded works + admin uploads; or `UPLOADS_DIR` if set)
- `make-poster.js` / `poster/poster.html` — printable A5 poster with QR code

Clients install it by opening the link and choosing "Add to Home Screen" — no app store needed.
