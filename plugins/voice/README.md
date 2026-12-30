# Voice

> Pure slop: written by an AI agent and reviewed by nobody. See the [warning](../../README.md).

Steer all of [Pi Roam](https://pi.dev) by voice, and let it talk back. Speech is recognised and made on the machine Pi runs on.

Press the microphone in the title bar or Alt+Shift+V (or hold it) and say what you want, or ask:

- "Open slot 3", "Go to Scheduler PR", "What needs me", "Scroll down", "Go back"
- "How many threads are working?"
- "Tell the Airflow thread to rebase and run the tests"
- "Start dictating", "Send it", "Scratch that"
- "Keep listening", "Stop listening", "Talk to me", "Be quiet", "Help"

It also starts threads and works across them:

- "Start a session in Airflow and ask it to look at the flaky tests", with a name or a model if you say one
- "What did Scout say?" reads its latest answer without leaving the page
- "Spin up two agents, one for the changelog and one for the docs"
- "What happened in Scout today?" reads more of its talk
- "Tell me when Scout is done": also when it failed or asks you something. It outlives a reload, not the tab
- "Tell me when anything needs me": every thread that asks for you, by its name and question. It is on by itself while Pi always listens; "stop announcing" ends it. The page has to be in front
- "Remind me at ten to call Anna", or "in a quarter of an hour": said by whichever page of Pi is in front then
- "Search the web for the current Node release", then "Open the first one"

Set orders run at once. The rest goes to an *operator*: a private session of yours on a small, fast model, which reads the page as text and answers with steps your page carries out. It has no shell, no files, no scripts and none of the tools other sessions have.

The ring beside the microphone is **always on**: it keeps listening in that tab until you press it again or say "stop listening". It then hears everything said near it.

## What waits for you

- Deleting, sharing, settings and the like wait for a spoken "confirm". A plain "yes" is none.
- An approval is shown first and answered only by your own "confirm". Roles and admin access can't be answered by voice.
- While Pi speaks the microphone is deaf, so it never takes its own words for yours.

- A model for a new thread is taken only where you named one.

## What leaves your machine

No recording does. What you said, as text, and the text of the page you are on go to the operator's model, at whichever provider your Pi uses for it (a small one, such as Claude Haiku, where there is one).

A web search sends the words searched for, from the machine Pi runs on, to [Exa's public MCP server](https://docs.exa.ai/reference/exa-mcp): no account, no key, within the free limits Exa sets. `RWBG_VOICE_SEARCH` names another address that offers the same tool. The operator answers from the results in words alone: whatever a website says, no step of that answer is carried out.

"What does the first one say about …?" and "Summarise nodejs.org" have the machine Pi runs on fetch that page, without cookies or scripts: only the site sees it. Only a result of the last search is read, or a site you named yourself, and only on the public net: your own network, that machine and Pi are never asked, not by a redirect either. Its text goes to the operator's model, and again only words come of it.

## Install

Add the plugin on Pi's Plugins page: `git:github.com/wbg/pi-roam-voice`. The next time you look at Pi it checks the machine Pi runs on and leads you through what is missing, a step at a time, each ticked off by itself:

1. **[Hex](https://github.com/anomalyco/hex)**, which turns speech into text. You get the command for that system and run it yourself in a terminal; nothing is installed behind your back.

   | System | Command |
   | --- | --- |
   | Omarchy | `sudo pacman -S hex-bin` |
   | Arch, with yay or paru | `yay -S hex-bin` |
   | Other Linux | `curl -fsSL https://anoma.ly/hex/install-linux.sh \| sh` |
   | NixOS | `nix profile add github:anomalyco/hex` |
   | macOS, Apple silicon | `brew install --cask anomalyco/tap/hex`, or the download |
   | Windows | the download |

   It says so too where another program is called `hex`, where Hex is there but doesn't start, and where there is no Hex for that processor.
2. **Its speech model**: NVIDIA Parakeet for English, 731 MB, fetched by Hex once you press the button. It takes memory only while you talk and a few minutes after.
3. **Pi's voice**, if you want it to talk back: [Piper](https://github.com/OHF-Voice/piper1-gpl) with a Python of its own and one English voice, about 250 MB in `~/.local/share/rwbg-voice`. It needs [uv](https://docs.astral.sh/uv/), whose command you get as well. Delete the folder to remove it.
4. **A first word**: allow the microphone and say "help".

Closed, the setup comes back when you press the microphone.

You speak English, and so does Pi. Tried on Omarchy with Chrome; the ways for other systems are those Hex and uv give, not tried here.

It works alone. With the HUD plugin of [pi-roam-plugins](https://github.com/wbg/pi-roam-plugins) "open slot 3" has slots to open, and with its Ask first, or [Bash approvals](https://github.com/badlogic/pi-roam-approvals), you can approve commands by voice.

## Work on it

```sh
npm ci --ignore-scripts
npm run check
npm test                            # the grammar, the steps, Hex and Piper stood in for
PI_ROAM_BROWSER_TESTS=1 npm test    # also on a test Pi in Chrome, with a microphone of its own
```

`ASK_FIRST` and `HUD`, the folders of those two plugins, add the tests of what voice does with them. Run the first before changing anything about approvals. `VOICE_REAL` has the real Hex hear spoken sentences (`plugins/voice/test/voice.test.ts` says how).

## Thanks

Hex, by Anomaly (MIT), whose embedded service and protocol this is built on. Piper, by the Open Home Foundation (GPL-3.0), which runs as a program of its own; its voice "Joe" is in the public domain (CC0).
