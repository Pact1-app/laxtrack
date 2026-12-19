# LaxTrack

Field and box lacrosse stat tracker for coaches and parents, built for iPad and iPhone.

- `public/` — the app (plain HTML/CSS/JS). Also served as the parent web link on GitHub Pages.
- `supabase/functions/laxtrack/` — the shared live-game API (Supabase Edge Function + Postgres).
- `ios/` — the native iOS app (Capacitor). Built in the cloud by `.github/workflows/ios.yml`.
- `server.py` — the original local development server (not used in production).
