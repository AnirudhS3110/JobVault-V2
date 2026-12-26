# JobVault browser extension

The extension collects job posts while you scroll LinkedIn and sends the ones you tick to JobVault, where they wait on
the **Pending posts** page for review. It runs in Chrome and Brave (Manifest V3, Chrome 120 or newer).

## Build

Requirements: Node.js 24 or newer.

```sh
cd extension
npm ci
npm run build    # writes dist/
npm run package  # builds, then writes jobvault-extension.zip
npm test
```

The extension talks to JobVault at `JOBVAULT_URL`. It defaults to `http://localhost:5173` for development. For a live
site, build with an `https://` address, for example `JOBVAULT_URL=https://jobs.example.com npm run build`. Any other
address stops the build.

`dist/` contains `manifest.json`, the side panel, `background.js`, the classic content scripts `feed.js` and `page-ids.js`,
icons and `THIRD_PARTY_NOTICES.md`. The manifest's fixed `key` gives the extension the same ID
(`dkbeagedmaoafbmjlfebanbjnopghmdc`) in every browser. The extension does not scroll, click or change LinkedIn's page.

## Install from JobVault

The **Get the extension** page (`/extension`, linked from Pending posts) has the download and the steps, and says when
the extension is installed. A website cannot install an extension itself; that needs the Chrome Web Store.

- **Live site:** the download is built with the site, for its `SITE_ADDRESS` (`client/Dockerfile`).
- **Development:** it is the file that `npm run package` made. Run that first, and again after a change.

The page asks the extension for its version through `externally_connectable`, which allows JobVault's address only. The
extension answers nothing else there.

## Install from the code

1. Open `chrome://extensions` (Chrome) or `brave://extensions` (Brave).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension/dist` folder.
4. Pin **JobVault** to the toolbar if you want to see the count on its icon.

## First use

1. Sign in to JobVault in the same browser at the JobVault address the extension was built for.
2. Click the JobVault icon to open the side panel. It stays open while you scroll; click the icon again to close it.
3. Press **Start scan**. It starts at once in every open LinkedIn tab, and stays on until you press **Stop scan**.

If you are not signed in, the panel shows **Sign in**. If no Gemini key is saved, the panel links to **Profile** and
sends nothing.

## Use

- Scroll LinkedIn's feed and Jobs section while the scan is on. The icon shows how many posts have been collected.
  Nothing is added to LinkedIn's page.
- The panel lists the posts, newest first. Tick the posts you want (**Select all** ticks or unticks every row).
  **Send** sends the ticked posts in groups of 10. Posts that are refused stay in the list with the reason and stay
  ticked; choose **Clear list** to remove everything and remember those posts so they are not collected again.
- **Read more** on a row shows the whole text that was collected. **Open post** opens it on LinkedIn.
- Press **×** on a row to remove a post that is not a job or not for you. It is not collected again.
  When posts on the page are hidden because you sent or removed them before, the panel says how many.
- **Add this page** is for other `http(s)` pages, not LinkedIn or JobVault, and adds the page's address and title. Click
  the JobVault icon on that page first: only then may the extension see its address.
- **Open Pending posts** opens JobVault's Pending posts page. Review each post there, fill in anything missing, choose
  who can see it and post it. Nothing is published before that step.
- The browser keeps at most 300 posts for 7 days. Each post is sent only when you press **Send**.

## Update

An extension installed from JobVault does not update itself: download it again and load the new folder. It replaces the
old one. When you work on the code, pull the new version, then run `npm ci && npm run build` in `extension/`. On `chrome://extensions` or
`brave://extensions`, click **Reload** on JobVault. If the scan was on, it goes on in open LinkedIn tabs by itself.

## Test on the real feed

The first test uses only the scanner and the panel; nothing is sent.

1. Build and load the extension, open `https://www.linkedin.com/feed/` and press **Start scan**.
2. Scroll for a few minutes, then look at the panel.
3. Open **Scan report** at the bottom of the panel and press **Copy report**. It copies numbers only (no post text or
   names): cards on the page, posts seen, hiring posts, jobs, cut off, links by source, audience marks and how much
   longer a post became after "see more".
4. For a few long posts, note the numbers, open "see more" on LinkedIn and compare the growth lines (`before -> after`).
5. On the Jobs section, check that job cards and an opened job's description are collected, and that the panel says
   "Scanning, but no posts recognised on this page" only when the page has no recognised cards.

Re-run `npm test` before and after changes; the unit tests use made-up markup and never contact LinkedIn.

## Permissions

| Permission | Why |
|---|---|
| `storage` | Keeps the collected list, remembered keys and the sending status in the browser |
| `activeTab` | Reads the current tab's address and title after you click the icon there, for **Add this page** |
| `sidePanel` | Shows the panel next to the page |
| `scripting` | Registers and removes the LinkedIn content scripts when scanning is turned on or off |
| Host permission for the JobVault address | Sends posts and checks sign-in with your existing JobVault session cookie |
| `https://www.linkedin.com/*` | Reads posts while the scan is on. Given when the extension is loaded, so **Start scan** asks nothing |

The extension never reads passwords or API keys; it uses the existing JobVault sign-in cookie. It never runs on sites
other than LinkedIn except when you click **Add this page**.

LinkedIn's rules do not allow extensions like this, and LinkedIn may limit an account.
