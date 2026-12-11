# Brainy Pics – guest photo page (Cloud mode)

This public repo holds only the guest web page for **Brainy Pics / PhotoboothPro 0.17.1 Cloud mode**.
Guests scan the QR on the booth screen or the table sign and see their photos here:
`https://spidermanjr25.github.io/brainypics/?e=…&k=…`

Nothing secret is in this repo. The photos stay in Google Drive; a small Google Apps Script lists them
only for a link with the right secret code (the key is kept in the script's settings, never here).

| File | What it is |
|---|---|
| `index.html` | The guest page. Made by PhotoboothPro `tools/make_cloud_page.py` from `assets/guestweb/index.html`: change it there, not here. |
| `config.json` | `{"script": "<Web app URL of the Google Apps Script>"}` |
| `apps-script/Code.gs` | The Google Apps Script to paste into script.google.com (also made from PhotoboothPro). |
| `.nojekyll` | Tells GitHub Pages to serve the files as they are. |

## One-time set-up (in this order)

**A. Google Drive on the booth PC**
1. Install **Google Drive for desktop**, sign in, Preferences › Google Drive › **Mirror files**.
2. In My Drive make two folders: **BrainyPics** (photos, one sub-folder per event) and **BrainyPics_web**.
3. drive.google.com › right-click **BrainyPics** › Share › General access: **Anyone with the link** › Viewer › Done.
   (Do NOT share BrainyPics_web.)

**B. The Google script**
1. Go to script.google.com › **New project**. Name it "Brainy Pics list".
2. Delete what is in `Code.gs`, paste all of `apps-script/Code.gs` from this repo, press Save (disk icon).
3. Booth program: Settings › Guest QR › Cloud › **Copy key**. In the script: **Project Settings** (gear) ›
   Script properties › Add script property: name `KEY`, value = paste › **Save script properties**.
4. **Deploy › New deployment** › gear next to "Select type" › **Web app** › Execute as: **Me** › Who has access:
   **Anyone** › Deploy › Authorize access › choose your Google account › Advanced › Go to … (unsafe) › Allow.
5. Copy the **Web app URL** (ends with `/exec`). Paste it into the booth (Cloud list link) and into
   `config.json` here (or send it to Claude, who makes the change by pull request).
   After you change Code.gs later: Deploy › Manage deployments › pencil › Version: New version › Deploy
   (the URL stays the same).

**C. GitHub Pages (this repo)**
1. github.com/spidermanjr25/brainypics › **Settings** › **Pages** (left menu).
2. Source: **Deploy from a branch** › Branch: **main**, folder **/ (root)** › Save.
3. After about a minute the page is at `https://spidermanjr25.github.io/brainypics/`.

**D. Booth program**
Settings › Guest QR › **Cloud - internet**: Cloud page address (already filled in), Cloud list link (from B5),
Web folder (synced) = `…\My Drive\BrainyPics_web`; Settings › Folders › Saved images = a folder inside
`…\My Drive\BrainyPics`. Save settings, wait until Drive has synced, then press **Test cloud**.
