# Voice for Pi Roam
> [!NOTE]
> **Archived.** Turns out I should’ve checked whether the Godfather himself, Mario Zechner, had already built this before I spent all those tokens. 😉
>
> Use [Mario’s pi-roam-voice](https://github.com/badlogic/pi-roam-voice) instead. The notes below are here for posterity.

> [!WARNING]
> **This is pure slop.** An AI agent wrote all of it, code, tests and this text, in one long vibe-coding session. One person uses it, on one laptop. Nobody has reviewed it line by line. It listens to your microphone, presses buttons on your page and sends messages to your coding agents. It has tests and asks before the dangerous things, but don't trust it with anything you'd miss, and expect it to break when Pi Roam changes. No support, no promises.

Talk to [Pi Roam](https://pi.dev), and let it talk back.

![Pi answers "How many tabs are open?" out loud, with subtitles](docs/talking.png)

## Get going

1. In Pi, open **Plugins**, choose **Add plugin** and paste `git:github.com/wbg/pi-roam-voice`.
2. Reload the page. **Set up voice** opens by itself and leads you through:
   - **[Hex](https://github.com/anomalyco/hex)**, which turns speech into text. You get the command for your system and run it yourself.
   - its **speech model**, 731 MB, once
   - **Pi's voice**, about 250 MB, if you want one
3. Allow the microphone and say **"help"**.

After that, press the microphone in the title bar, or Alt+Shift+V.

## Try these

| Say | What happens |
| --- | --- |
| "Which threads are working?" | It tells you |
| "Go to Scout" | Opens that thread |
| "Start a session in Airflow and ask it to fix the flaky test" | Starts one and gives it the task |
| "What did Scout say?" | Reads you its last answer |
| "Spin up two agents, one for the changelog, one for the docs" | Starts both |
| "Tell me when Scout is done" | Speaks up when it is, or when it asks you something |
| "Tell me when anything needs me" | Speaks up for every session that does |
| "Search the web for the Node release notes", then "What does the first one say about breaking changes?" | Reads the page and answers |
| "Remind me in ten minutes to call Anna" | Does |
| "Start dictating" | Writes down what you say |
| "Keep listening" / "Stop listening" | Hands-free, on and off |
| "Be quiet" / "Talk to me" | Pi's voice, off and on |

![A web search with its answer and sources](docs/search.png)

## Know before you use it

- **English only**, tried on Omarchy with Chrome, nowhere else.
- **Your recordings stay** on the machine Pi runs on. **What you said, as text, and the text of the page do not:** they go to a small model at your Pi's provider.
- **Always on** hears everyone in the room, and most of what it hears goes to that model. Switch it off in calls.
- Deleting, sharing and changing settings wait for a spoken **"confirm"**. Messages to your agents do not.
- **Web search** sends the words searched for to [Exa](https://exa.ai), which needs no account and costs nothing within its free limits. Do not search for secrets. A web page you ask about is fetched by the machine Pi runs on.

## Get rid of it

Remove it on the Plugins page. Pi's voice stays in `~/.local/share/rwbg-voice` until you delete that folder. Hex and its model go the way you installed Hex. The private "Voice operator" session is yours to delete.

## More

How it works, what is safe and what isn't, and how to work on it: [plugins/voice/README.md](plugins/voice/README.md). MIT license. Built on Hex (MIT) and [Piper](https://github.com/OHF-Voice/piper1-gpl) (GPL-3.0, run as a program of its own).
