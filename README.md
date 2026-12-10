# Agent City

A small 3D city where a team of AI agents drafts work for your business, and nothing goes anywhere until you approve it.

## Start
- **Start Agent City.bat**: real agents (uses your Claude Code sign-in and plan usage). http://localhost:5190
- **Try Demo.bat**: canned output, no usage. http://localhost:5191

Needs Node 20+. No `npm install` needed.

## The day
1. **Run shift**: the team meets in the plaza, the manager picks up to 4 tasks, the others draft them (about 40 seconds, 5 agent runs).
2. **Needs your OK**: Approve (saves a `.md` file to `outbox/`), Hold, Redo with a note, or Reject. Notes are remembered by that agent.
3. **Morning brief**: what happened and what the manager suggests.
4. Click a building or a name to talk to that agent.
5. Click the goal bar to log a sale. Only logged sales count.

In **Settings**: describe your business, set the monthly goal, and optionally a daily shift time (the app has to be running).

## Safety
- Agents run with `claude -p --restricted --safe-mode --strict-mcp-config`: no shell, no files, no connectors, no personal settings. Only the researcher can search the web.
- Approving saves a file. It does not publish, send, buy or trade.
- The server listens on this computer only and rejects other websites.
- At most 30 agent runs a day (`maxRunsPerDay` in `data/config.json`).

## Change the team
Edit `data/config.json` and restart: name, role, colour, model, brief. The first agent is the manager. Up to 8 appear in the city. The only tool that can be granted is `WebSearch`.

## Files
`server.js` (API) · `lib/` (engine, runner, storage) · `public/` (city and dashboard) · `data/` (your state) · `outbox/` (approved work) · `npm test`

## Ideas borrowed from
[pixel-agents](https://github.com/pixel-agents-hq/pixel-agents) (agents as characters, waiting states), [agent-office-3d](https://github.com/vitormenoli/agent-office-3d) (loopback and origin checks), [AI-Office](https://github.com/halilbaris/AI-Office) ("needs you" queue). No code was copied. three.js is bundled under MIT (`public/vendor/LICENSE`).

## Sales from Gumroad
Put your Gumroad access token (Gumroad settings, Advanced, create an application, Generate access token) in `data/gumroad-token.txt`. The city then reads this month's sales every 10 minutes, before Gumroad fees. The app only reads, but the token itself may be able to do more, so keep it private.

## Posting from the city
The **Posts** button schedules a video from `../fresh-start/videos` to your connected Instagram and YouTube. It uses the vidIQ connector in your Claude Code, one tool per step, and sends nothing until you confirm it on screen. Each step uses a little of your Claude plan. To change or cancel a scheduled post, ask Claude in a chat or use vidIQ.

## Videos from scripts
Approve a draft from a video agent and the city builds the video (or use **Make video** in **Posts** for any approved draft). It uses real app screens, captions and a voiceover, then fills in the title, caption and next free 6 PM. You watch it and confirm before anything is posted. Needs `npm install` here and Microsoft Edge. If npm blocks the install scripts, run `npm install-scripts approve ffmpeg-static onnxruntime-node` and install again.
