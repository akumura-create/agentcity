# Agent City

An industrial night city where a team of AI agents runs a portfolio of small online money-making ventures on autopilot. Safe work is filed by itself; anything that spends money, goes public, contacts people, or touches accounts or legal waits for you.

## Start
- **Start Agent City.bat**: real agents (uses your Claude Code sign-in and plan usage). http://localhost:5190
- **Try Demo.bat**: canned output, no usage. http://localhost:5191

Needs Node 20+. No `npm install` needed.

## How it runs
1. **Start**: one tap in Overview and the team works shift after shift (a 10-minute breather between them) until you press **Stop**. When the day's agent runs are used up it pauses and carries on by itself after midnight. In Settings you can space shifts out (every 30 minutes up to every 2 hours) or give the workday a fixed length.
2. **Right now**: Overview lists what every agent is doing at this moment, how long they have been at it and which venture it is for. Tap an agent (in the list, the dock or the city) for their current task, what is queued for them, everything they finished, their latest moves, and a chat.
3. **Autopilot** (on by default): between workdays, every 4 hours while the app is open, the team meets at the helix, the manager (Atlas) updates the venture portfolio and hands out up to 4 tasks. It never starts a shift that would go past the daily run limit.
4. **Ventures**: Atlas keeps 3 to 5 different money-making ventures alive (store, flipping, digital product, content channel, web tool, service). Nova researches new ones. Each venture moves idea → testing → active, or gets dropped with a reason so it is not retried. Each venture shows who is on it now and the team's own next move (never "owner confirms").
5. **Filed by autopilot**: safe drafts are saved to `outbox/` straight away. Video scripts become videos straight away.
6. **Needs you**: only things that spend money, contact people, or involve accounts or legal. Approve, Later, Redo with a note, or Reject. Notes are remembered by that agent.
7. **Self-improvement**: the manager writes a team playbook from what was approved, rejected and logged; agents also keep their own short lessons. Both go into every future prompt.
8. The **Control Center** on the right shows today's work, the ventures, what needs you, and everything that happened. Tap the ring to log a sale. Tap an agent in the dock or in the city to talk to them.

In **Settings**: the mission, what already exists, the monthly goal, how often autopilot runs, and an optional fixed daily shift time. The switch in Overview turns autopilot off, so every draft waits for you again.

## What it actually does on its own
- **Builds web tools and pages** (Forge, "site"): they go live on this computer straight away at `http://localhost:5190/sites/...` and show up under **Built by the team**.
- **Makes products to sell** (Forge, "printable"): planners, templates and workbooks become finished PDFs in `products/`, with a listing file next to them.
- **Makes and posts videos** from Quill's scripts: each finished video is scheduled through vidIQ for the next free 6 PM slot, one a day, to your connected accounts.
- **Publishes sites to the web** by itself once publishing is set up (GitHub Pages, free, see below).
Both are on by default. Turn either off in Settings and they come back to one tap each.
- **Researches** with real web searches, keeps the venture portfolio up to date, and learns from what worked.

Red cards in **Needs you** are things only you can do with your own hands or accounts (for example putting a PDF up on Gumroad, which does not let apps create products, or anything that spends money). Normal cards are one tap.

## Publishing sites (one-time setup, about 2 minutes)
1. Make a **public** repository called `sites`: https://github.com/new?name=sites&visibility=public (public is needed for free GitHub Pages).
2. Make a token: https://github.com/settings/personal-access-tokens/new?name=Agent+City+publishing&description=Publishes+Agent+City+sites+to+GitHub+Pages&contents=write&pages=write&administration=write&expires_in=90
   The link fills in the permissions (Contents, Pages and Administration: read and write). Under **Repository access** choose **Only select repositories** and pick `sites`, then **Generate token** and copy it.
3. In Agent City, open **Settings**, put `your-name/sites` under "Publish sites to this GitHub repo", paste the token under "GitHub token for publishing", and Save.
The token is saved only in `data/github-token.txt` on this computer and is never shown again. Sites that were waiting go live straight away, at `https://your-name.github.io/sites/<page>/`. When the token expires, paste a new one the same way.

## Safety
- Agents run with `claude -p --restricted --safe-mode --strict-mcp-config`: no shell, no files, no connectors, no personal settings. Only the researcher can search the web.
- Approving (by you or by autopilot) saves a file. It does not publish, send, buy or trade. Posting to Instagram or YouTube always needs your confirmation on screen.
- The server listens on this computer only and rejects other websites.
- At most 30 agent runs a day (`maxRunsPerDay` in `data/config.json`).

## Change the team
Edit `data/config.json` and restart: name, role, colour, model, brief. The first agent is the manager. Up to 8 appear in the city. The only tool that can be granted is `WebSearch`. Nova (ventures) is added once to older teams; set `"noVenturesAgent": true` to keep it out.

## Files
`server.js` (API) · `lib/` (engine, runner, storage, workshop, risk, video) · `public/` (city and dashboard) · `data/` (your state) · `outbox/` (approved work) · `npm test`

## Ideas borrowed from
[AI Town](https://github.com/a16z-infra/ai-town) (a town of agents you can watch), [Voyager](https://voyager.minedojo.org) (an automatic curriculum and a growing skill library, here the venture portfolio and playbook), [pixel-agents](https://github.com/pixel-agents-hq/pixel-agents) (agents as characters, waiting states), [agent-office-3d](https://github.com/vitormenoli/agent-office-3d) (loopback and origin checks), [AI-Office](https://github.com/halilbaris/AI-Office) ("needs you" queue). No code was copied. three.js is bundled under MIT (`public/vendor/LICENSE`).

## Sales from Gumroad
Put your Gumroad access token (Gumroad settings, Advanced, create an application, Generate access token) in `data/gumroad-token.txt`. The city then reads this month's sales every 10 minutes, before Gumroad fees. The app only reads, but the token itself may be able to do more, so keep it private.

## Posting from the city
The **Posts** button schedules a video from `../fresh-start/videos` to your connected Instagram and YouTube. It uses the vidIQ connector in your Claude Code, one tool per step, and sends nothing until you confirm it on screen. Each step uses a little of your Claude plan. To change or cancel a scheduled post, ask Claude in a chat or use vidIQ.

## Videos from scripts
A filed or approved draft from the video agent becomes a video straight away (or use **Make video** in **Posts** for any approved draft). The format follows what keeps people watching on Shorts and Reels: a hook in the first second, a split screen (the story on top, a looping neon tunnel below), big captions 2 or 3 words at a time with the spoken word highlighted, quick punch-in cuts with a soft whoosh, a progress bar, and an ending that loops back to the start. Drop royalty-free music you own into `assets/music/` and it is mixed in quietly. The city fills in the title, caption and next free 6 PM. You watch it and confirm before anything is posted. Needs `npm install` here and Microsoft Edge. If npm blocks the install scripts, run `npm install-scripts approve ffmpeg-static onnxruntime-node` and install again.

## Shipped and self-evolving

- **Shipped** tab: every site, product and video that went out, with its link, status, YouTube views and Gumroad sales. Views are read from the public YouTube page every 6 hours (tap Check now to refresh). Sales come from your Gumroad token, if you added one.
- **What is working**: each venture gets a verdict from real numbers: double down (sales, or 500+ views), keep testing, ship something, ship or drop (6+ pieces of work and nothing live), drop (live 10 days with under 100 views and no sales; the city drops these by itself).
- **Daily results review**: once a day, before the first shift, the manager reads the scoreboard and rewrites the playbook, gives each agent a coaching note, and drops ventures the numbers call dead. Guardrails: the safety rules and the money/accounts/legal gate live in code and cannot be changed; notes about spending, logins, accounts or skipping rules are thrown away; a venture is only dropped when its verdict says so; every review can be undone from the Shipped tab.

## Backup poster (Windsor.ai)

When vidIQ cannot post (YouTube's 3 uploads a day are used, out of credits, or not connected), Agent City posts the Instagram Reel through Windsor.ai instead, and YouTube waits in line for vidIQ. A post that may already have gone out is never sent again. The video is hosted on your GitHub Pages repo first, because Instagram needs a public link to fetch it.

1. In claude.ai, open Settings, then Connectors, add "Windsor.ai for Social Media", and sign in.
2. In Windsor.ai, connect your Instagram (Business or Creator) account.
3. Restart Agent City, open Settings, tap **Test backup**, and keep the box ticked. Save.

## New ideas and launch sprints

- New venture ideas arrive in **Needs you** with Accept and Decline. Nothing is built for an idea until you accept it. A declined idea is never proposed again.
- **Auto-accept new ideas** (top of Needs you) starts ideas straight away, for when you are away.
- Each accepted venture runs a 5-day sprint: a paid product, a live landing page and 2 videos. When all three are out it is marked launched (active). If it is not launched by day 5 it is dropped. Once launched it gets 10 days of marketing (an article page and a video every shift, plus pins); with under 100 views and no sales by then it is dropped and the team proposes a new idea in a different niche. The team works on at most 2 unlaunched ventures at a time and finishes them before starting new ones.
- Video posts never sit in Needs you while automatic posting is on. They show in Shipped with when they go out.

## Getting found

- **Store home page and sitemap**: every publish also updates the repo's home page (links to every page and product), `sitemap.xml` and `robots.txt`.
- **Google**: add `https://<you>.github.io/sites/` in Google Search Console as a URL-prefix property, pick "HTML tag", paste the tag into Settings → Google Search Console verification, Save, then press Verify in Search Console and submit `sitemap.xml`.
- **Pinterest**: connect Pinterest in Windsor.ai, then Settings → Test backup. Every product and live page gets two pins (what it is, and the problem it solves), a few a day, on a board per venture, linking back with `utm_source=pinterest`.
- Every video caption links to what its venture sells (`utm_source=shorts`).
- Etsy is not automated: Etsy no longer gives new apps API access.

## Selling with no hands (Stripe)

Finished printables go on sale by themselves: the city makes a Stripe product, price and Payment Link, and sends buyers to a download page at a long random address on your GitHub Pages site (marked noindex). One-time setup: in Stripe, Developers → API keys → Create restricted key with write access to Products, Prices and Payment Links and read access to Checkout Sessions; paste it in Settings → Stripe key. Note: the sites repo is public, so someone digging through it could find the files.

Fully automatic rule: drafts that would need your hands (money, logins, outreach, listings) are dropped and the agent learns not to make them. Set `"noManual": false` in data/config.json to get them as cards instead.
