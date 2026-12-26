# JobVault browser extension

The extension collects jobs while you browse LinkedIn, job boards such as Naukri, and company career pages. It sends the
ones you tick to JobVault, where they wait on the **Pending posts** page for review. It runs in Chrome and Brave (Manifest V3, Chrome 120 or newer).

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

`dist/` contains `manifest.json`, the side panel, `background.js`, the classic content scripts `feed.js` and `page-ids.js`
(LinkedIn) and `web.js` (every other website), icons and `THIRD_PARTY_NOTICES.md`. The manifest's fixed `key` gives the extension the same ID
(`dkbeagedmaoafbmjlfebanbjnopghmdc`) in every browser. The extension does not scroll, click or change any page.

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
3. Press **Start scan**. It starts at once in every open tab, and stays on until you press **Stop scan**.

If you are not signed in, the panel shows **Sign in**. If no Gemini key is saved, the panel links to **Profile** and
sends nothing.

## Use

- Browse as usual while the scan is on. The icon shows how many posts have been collected. Nothing is added to the pages.
- The panel lists the posts, newest first. Tick the posts you want (**Select all** ticks or unticks every row).
  **Send** sends the ticked posts in groups of 10. Posts that are refused stay in the list with the reason and stay
  ticked; choose **Clear list** to remove everything and remember those posts so they are not collected again.
- **Read more** on a row shows the whole text that was collected. **Open post** opens its page.
- The **Website** buttons (LinkedIn, Naukri, Indeed, …) and the **Role** buttons (Software Developer, AI/ML, Data, …)
  show only those posts. You can press several, and use both groups together. Only websites and roles that are in the
  list have a button; the rest are under **Others**. While a filter is on, **Select all**, **Send** and
  **Clear shown** work on the shown posts only. The role comes from words in the job's title, or in the post's text
  when it has no title, so it can be wrong for unusual titles.
- Press **×** on a row to remove a post that is not a job or not for you. It is not collected again.
  When posts on the page are hidden because you sent, removed or cleared them before, the panel says how many, and
  **Show them** puts them back in the list.
- **Add this page** adds the address and title of the page you are on, when the scan did not find a job there. It is not
  for LinkedIn or JobVault.
- **Open Pending posts** opens JobVault's Pending posts page. Review each post there, fill in anything missing, choose
  who can see it and post it. Nothing is published before that step.
- The browser keeps at most 300 posts for 7 days. When a big job board fills the list, its unopened jobs make room first. Each post is sent only when you press **Send**.

## Which pages are scanned

| Page | What is collected |
|---|---|
| LinkedIn | Posts that offer a job, and every job in the Jobs section |
| A list of jobs on a job board or career page | Each job, with the text of its card |
| A job's own page | The whole text of the job. It completes the entry from the list |
| Posts on X, Reddit, Facebook and pages made of articles | Posts that offer a job |
| A company page that only writes about its jobs | The page's text |

A job from a list has little text. JobVault opens its page to read the rest. Some job boards refuse JobVault's own
browser; **open such a job yourself before you send it**, and the whole text is sent.

Not scanned: JobVault, mail (Gmail, Outlook, Yahoo, Proton), Google Docs and Drive, chats (WhatsApp, Telegram, Messenger,
Discord, Slack, Teams), search results (Google, Bing, DuckDuckGo) and AI chats (ChatGPT, Gemini, Claude). The list is in
`extension/src/background/sites.ts`. A page inside another page is read only when it comes from a known job system such as
Greenhouse.

A career page often only links to its job board. Open the board, and its jobs are collected. Rules for a job's address are
in `extension/src/content/web/addresses.ts`.

## Update

An extension installed from JobVault does not update itself: download it again and load the new folder. It replaces the
old one. When you work on the code, pull the new version, then run `npm ci && npm run build` in `extension/`. On `chrome://extensions` or
`brave://extensions`, click **Reload** on JobVault. If the scan was on, it goes on in open tabs by itself.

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
| `sidePanel` | Shows the panel next to the page |
| `scripting` | Registers and removes the content scripts when scanning is turned on or off |
| `https://*/*` and `http://*/*` | Reads jobs on websites while the scan is on, and sends posts to JobVault with your existing session cookie. Given when the extension is loaded, so **Start scan** asks nothing |

The extension never reads passwords or API keys; it uses the existing JobVault sign-in cookie. Pages are read in
the browser, and only while the scan is on. Nothing leaves it until you press **Send**.

LinkedIn's rules do not allow extensions like this, and LinkedIn may limit an account.
