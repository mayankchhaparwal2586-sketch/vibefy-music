# VibeFy — Ad-Free Full Music Streaming & Free Download App

Spotify-inspired music player with full-length songs (320kbps), unlimited skips, zero ads, artist discographies (Lana Del Rey, Billie Eilish, Sabrina Carpenter, Arijit Singh, Yo Yo Honey Singh & any artist), custom playlists, and one-click free downloads.

## Deploy to Netlify via GitHub (Zero Build Errors — 2 Minutes)

> **Important:** Do NOT use Netlify Drop (drag-and-drop) because Netlify Drop does not activate `netlify/functions/music.mjs`. Deploy via GitHub instead so the server-side full-song proxy and download engine work automatically.

1. **Upload to GitHub**
   - Create a new repository on GitHub (e.g., `vibefy-music`).
   - Upload all files from this folder (`index.html`, `package.json`, `netlify.toml`, and the `netlify` folder) to the repository root.

2. **Connect to Netlify**
   - Go to [app.netlify.com](https://app.netlify.com) -> **Add new site** -> **Import an existing project** -> **GitHub**.
   - Select your `vibefy-music` repository.
   - Keep **Build command** completely EMPTY (leave blank).
   - Keep **Publish directory** as `.` (dot).
   - Click **Deploy site**.

3. **Done!**
   - Netlify automatically installs `crypto-js` (pure JS, zero build errors) and deploys `/.netlify/functions/music` along with `index.html`.
