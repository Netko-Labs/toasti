# Toasti for agents

Toasti exposes an MCP server, so agents (Dashi's own, the owner's Claude Code
or Codex, any MCP client) can drive the browser and use part of Chrome's
DevTools: console, network, script, DOM and CSS, traces and emulation. The
owner's words (2026-12-09): "the browser should expose an mcp so agents like
dashi and other can manipulated and also access to some chrome dev tools, to
super power the dev and control experience".

This is the design; the alpha builds the part for dev use (M2's), and
"Using it now (alpha)" below says what runs and what doesn't yet. The plan
page (`docs/plan.html`, "Agents and DevTools") shows it with a sketch, and
the canvas's "Agents and DevTools" page draws the screens. Open questions
are numbered at the end and in `docs/decisions.md`.

## Using it now (alpha)

Start Toasti from the repo, then add it to Claude Code once:

```sh
bin/toasti                                   # the browser, on real pages
claude mcp add toasti -- "$PWD/bin/toasti" mcp
```

Any MCP client works the same way (`{"command": "<repo>/bin/toasti",
"args": ["mcp"]}`). `toasti mcp` is a stdio server that joins the running
Toasti on `$XDG_RUNTIME_DIR/toasti/agents.sock` (`TOASTI_AGENTS_SOCKET`
names another). If Toasti isn't running, it still answers: its tools say
"Toasti isn't running" until it is, and it joins Toasti on the next call
without the agent restarting. It doesn't start Toasti itself yet.

The first call asks the person in Toasti's window: the agent's name and
program, its scopes (switches), and Allow (kept in `agents.json` beside
the settings file), Only this session, or Don't allow (for the session).
Nobody answering for 2 minutes answers "not allowed yet" and keeps nothing.
`evaluate_script` needs Inspect deeply, which starts off and asks once on
its own sheet. While an agent works, a bar over the page names it and what
it is doing, with Stop (its calls then answer "stopped by the person"
until Resume), Take over (it stops, and its Space becomes one of the
person's, with its tabs, in a colour of its own; they go to it, and a
resumed agent's next tab makes it a new Space) and Activity. Its Space's
pill in the Spaces row wears the working dot (a soft ring of the agent
colour) while a call runs and 5 s after, no sound, no banner. Every call
and event (connected, consent and scope answers, stopped, resumed, took
over) is logged as a JSON line in
`$XDG_STATE_HOME/toasti/agent-activity.jsonl` (time, agent, program,
tool, tab, site, result, ms); Activity on the bar opens the agent's lines,
newest first, as a sheet (time, tool, site or detail, result:
`agents/activity.ts`, `shell/Agents.tsx`).

The alpha's tools: `list_tabs`, `list_browser_spaces`, `new_tab`,
`open_url`, `switch_tab`, `close_tab`, `go_back`, `go_forward`,
`reload_tab`, `read_page` (modes `all`, `main`, `find`; cursors),
`screenshot_tab`, `click_element`, `fill_element`, `select_option`,
`press`, `scroll_page`, `wait_for` (text, text gone), `list_console_messages`,
`list_network_requests` and `evaluate_script`. An agent's tabs open in the
background and land in its own Space, named after it, which goes with its
last tab.

How it is built, as designed below, with these choices for the alpha:

- **CDP pipe.** The engine starts Chrome with `--remote-debugging-pipe`
  (`bridge/engine.ts`, `onCdp` gives each Chrome's pipe, after a crash
  too); `agents/cdp.ts` frames it (NUL-delimited JSON) and
  `agents/browser.ts` holds a flattened session per tab, attached on first
  use. Console and network logs start when an agent with DevTools first
  calls, from then on for every tab.
- **The reader** is Dashi's (`agents/page/`, copied from dashiOS's
  extension at 7c9592af, MIT), run in an isolated world named `toasti`;
  numbers stay good for the document's life, and a number from a document
  that has gone is refused. Only the main frame is read (no iframes yet).
- **Input** is trusted CDP input: clicks are a press and a release at the
  element's centre (no move first: a move waits for an animation frame a
  hidden tab never draws), fills select the field and insert text, keys go
  as key events (❖ is Ctrl off macOS).
- **MCP** is a small JSON-RPC server of our own (`agents/mcp.ts`:
  `initialize`, `ping`, `tools/list`, `tools/call`), not the SDK; the
  proxy and the server share it.
- **Identity**: `toasti mcp` sends one line before MCP's, its pid and its
  parent's; the host checks the parent in `/proc` and reads its executable.
  A same-user program could lie: the grant is consent, not a sandbox.
- **An agent's tab and its Space.** The bridge's `tabs` carry each tab's
  DevTools target id (`target`), so the shell pairs the tab an agent opens
  (CDP's `targetId`) with Chrome's tab exactly, whichever it hears of
  first (`AgentTabPairer`, `state/agent-spaces.ts`).
- **Screenshots** of a still page could wait forever for a frame while a
  background tab exists; a transparent 1 px highlight (Overlay) makes the
  frame that is copied. Background tabs capture too.

Not yet: the pill in the sidebar, Hand back after Take over, Settings › Agents (revoke is by editing
`agents.json`), `hover_element`, `drag_element`, `attach_file`,
`answer_dialog`, `get_network_request`, `inspect_element`, `emulate`,
traces, storage, the redactor (no vault yet), what always asks (paying,
sending), resources, and starting Toasti from `toasti mcp`. Dashi's route
(`dashi-browser.sock`) is M3.

No AI is built into Toasti. It gives agents tools, and the owner sees and
stops them.

## The command line

`toasti <command>` does from a terminal or a script what `toasti mcp` does
for an agent (`agents/cli.ts`; `toasti help` lists the commands). Each run
joins the same socket, makes its calls and prints plain text.

- **Who runs it.** Toasti reads it on its own side, from the process tree
  (`agents/caller.ts`), trusting nothing the command line says but its pid
  and its parent's: from the parent it walks up past shells and wrappers
  (`sh -c`, `env`, `timeout`…). The nearest known agent above it (Claude
  Code, Codex, opencode, Cursor's agent, Gemini, known by their program or
  script) is that agent. With none, a command in the foreground of a
  terminal is the **person's**; anything else (a script with no terminal, a
  cron job) is an **agent named after the first program** above the shells.
  Linux reads `/proc`; macOS and the BSDs ask `ps` (a `+` in its state is a
  terminal's foreground). Windows has no walk yet: its caller is "a program
  Toasti couldn't name", an agent, so nothing reaches the person's page by
  default there.
- **A person at a terminal** keeps the command line as it was:
  `toasti open <address>` opens in front, in the Space shown
  (`--background` leaves what shows), and nobody is asked, as with any
  browser's command line; other commands are about the page in front, or
  `--tab <id>`, and don't remember the last one's tab. Their identity is
  `toasti-cli` and the program that ran it (their shell).
- **An agent is itself**: its own identity (`toasti-cli:claude-code` and its
  program's path, an absolute `argv[0]` when there is one, so an update
  doesn't ask again), named in the consent sheet ("Claude Code wants to use
  Toasti", through "the toasti command"), its own grant (a shell's grant
  never covers an agent under it), its own Space and its own tabs. A command
  uses its last tab, else its newest, as the MCP server does, and never the
  person's unless `--tab` names it: with no tab of its own it is refused.
  `toasti open` from an agent opens a tab in its Space, in the background,
  under its consent (as `new_tab`) and says the tab's id; `--front` then
  shows it to the person (as `switch_tab`).
- Every command but a person's `open` is one of the tools below, so consent,
  scopes, Stop and the log hold: the first asks in Toasti's window. `open`
  goes over the socket as `toasti/open`, a method of Toasti's beside MCP's
  that `tools/list` doesn't offer and which only the command line's
  connections have: its hello says so, and `toasti mcp` writes its own
  hello, so an agent behind it can't; nor can an MCP client take a
  `toasti-cli` name. With no Toasti running, a person's `toasti open` starts
  one; `toasti <url>` alone does the same.
- This is the person's consent, not a sandbox: any program of the same user
  can write to the socket itself, or leave its agent's tree (a double fork, a
  terminal of its own) and be taken for the person.
- **Every tool and every argument** has a command (`COMMANDS` in
  `agents/cli.ts`; a test walks `TOOLS` and fails on any argument or choice
  no command reaches): `go <address>` navigates a tab (`open_url`), `new`
  opens one of the command's own (`new_tab`), `read --cursor/--max-chars`
  reads one part, `scroll --pages`, `shot --format`, `console
  --text/--limit`, `network --type/--text/--limit`, `eval --args <json>
  --world page`. `toasti <command> --help` (or `toasti help <command>`) says
  what each takes. A long value comes from stdin as `-` (`fill 3 -`,
  `select`, `press`, `wait`, `eval`), less the pipe's last newline.
- **Fewer steps.** `click`, `fill`, `select`, `press`, `back`, `forward`,
  `go`, `new` and an agent's `open` (and the same tools over MCP) answer
  with what changed on the page: the lines gone (`-`) and come (`+`) since
  the tab's last read, at most 40 each, or a new page's text, at most 3000
  characters (`changes` in the data). `read --all` (`all` on `read_page`)
  scrolls down a screen at a time, reading what loads, up to 40 screens or
  200000 characters, merges the reads (a numbered line anchors the text
  after it, so a virtualized list that drops what scrolled away reads whole
  and a growing one isn't read twice) and scrolls the page back. An element
  the page redrew (its node replaced) keeps its number when there is no
  doubt which it is: one element gone and one new look alike (tag, kind,
  names, words) and nothing else on the page does (`adoptRedrawn`,
  `page/dom.ts`).
- **`--json`** on any command prints the tool's own data, which every tool
  returns beside its text (MCP's `structuredContent`): `{"tabs": [...]}`,
  a page's `{tab, title, url, text, cursor, truncated}`, a click's `{tab,
  ref, element, navigated, loaded, url, title}`. An error is then one JSON
  line on stderr, `{"error":{"code":…,"message":…}}`, its code stable:
  `usage`, `not_running`, `not_allowed`, `stopped`, `engine_down`,
  `no_tab`, `no_element`, `not_shown`, `crashed`, `hung`, `bad_address`,
  `bad_arguments`, `load_failed`, `no_picture`, `script_threw`, `timeout`
  (wait), `save_failed`, `refused` (any other refusal) and `failed` (Toasti
  couldn't). MCP clients get the same data and the same error codes.
- **Scripts.** `toasti script <file>` (or `-`, stdin) runs several steps
  over one connection (`agents/cli-script.ts`). The script is JavaScript, the
  body of an async function that Bun runs in the caller's own process with
  `toasti` in scope: each method is one command (`toasti.read()`,
  `toasti.click(3)`, `toasti.fill(3, "rye", { tab: "t2" })`,
  `toasti.eval(() => document.title)`), its words first, then an object of
  the tool's other arguments, answering the tool's data. Steps run in order,
  even unawaited, and a failed one throws (`StepError`: its step, tool and
  code), which stops the script with exit 1 unless it catches it.
  `toasti.withTab(url, fn)` opens a tab of the caller's own in the
  background, gives `fn` the same methods bound to it, and always closes it;
  `toasti.pages({ next, max })` reads each page of a list that goes on and
  clicks its Next (a link or button by name, or a RegExp) until there is
  none, the page stops changing, or `max` (10, at most 100). The caller is the
  script's (an agent's script is the agent), so a script has no right its
  commands lack. MCP has no such tool: an agent already calls tools in turn,
  and running its code in Toasti would be a new right.
- Exit codes: 0 done, 1 couldn't or not allowed, 2 a command it can't
  read, 3 Toasti isn't running.

## Who connects

| Agent | Route | Whose consent |
| --- | --- | --- |
| Dashi's agents (through `dashi-mcp`) | agent → Dashi's shell → Toasti | Dashi's: the agent's grant and "Use websites", as today |
| The owner's agents on Dashi (Claude Code, Codex…) | the same as above when they use `dashi-mcp`; or `toasti mcp` | Dashi's (decision 7) |
| The owner's agents off Dashi (macOS, Windows, other Linux desktops) | `toasti mcp` | Toasti's own first-connection sheet |

Dashi's tools keep their names and contracts (`open_url`, `read_page`,
`click_element`…, `../dashiOS/docs/actions.md`, "Websites"), so an agent
that works with Helium works with Toasti unchanged, without the extension or
the native-messaging host.

## Transport

The MCP spec (revision 2026-07-28,
https://modelcontextprotocol.io/specification/latest/basic/transports)
defines two standard transports, stdio and Streamable HTTP, and allows
custom ones. Its authorization framework (OAuth 2.1) is for HTTP transports
only: a stdio server takes its credentials from its environment
(https://modelcontextprotocol.io/specification/latest/basic/authorization).

- **`toasti mcp`**: a stdio command. Agents list it like any local server
  (`{"command": "toasti", "args": ["mcp"]}`). It joins the running Toasti
  over a per-user socket and pipes bytes both ways: it holds no logic.
- **The socket** carries MCP's stdio framing (newline-delimited JSON-RPC),
  so the proxy is a byte pipe and Toasti's server has one code path.
  - Linux: `$XDG_RUNTIME_DIR/toasti/agents.sock`.
  - macOS: `$TMPDIR/toasti/agents.sock` (per-user, and the folder is 0700).
  - Windows: the named pipe `\\.\pipe\toasti-agents-<user SID>`, with a
    DACL for that user only.
  - The socket is 0600 inside a 0700 folder.
- **No network port by default.** Never `--remote-debugging-port`, and no
  localhost HTTP. An agent in a container gets the socket mounted
  (decision 10: no network transport).
- **Streamable HTTP** isn't served at first. Few clients speak HTTP over a
  Unix socket, and stdio covers every agent we know. It can be added on the
  same socket later without changing the tools.
- **When Toasti isn't running,** `toasti mcp` starts it, without taking
  focus: the window opens behind the owner's (minimized on macOS and
  Windows), and the call waits until the socket answers (10 s at most).
- **On Dashi,** Toasti's host joins Dashi's existing browser socket
  (`$XDG_RUNTIME_DIR/dashi-browser.sock`, `../dashiOS/packages/shell/src/browser/bridge.ts`)
  as a second kind of host. It says `hello` with `browser: "toasti"` and
  answers the same methods the extension answers. Dashi's peer check
  accepts Toasti's installed host binary as it accepts
  `dashi-browser-host` today. One socket hop replaces four (shell → host →
  native messaging → extension background → content script).

## Tools

Every tool takes an optional `tab`. Without one it uses the tab the agent
used last, else the agent's newest tab, else the tab in front: the page
the shell shows (none while it shows one of its own pages), or, when the
shell can't say, the first tab Chrome calls visible. Tabs are
named by Toasti's ids from `list_tabs`. Element numbers come from
`read_page` and keep Dashi's rules: a number names one element until its
page goes, and a stale number answers with the page around it, freshly
numbered (`../dashiOS/docs/actions.md`, D272).

A call missing a required argument, or with one the tool doesn't take, is
refused before the tool runs, with the arguments the tool takes: a
misnamed argument is never read as left out (`argumentProblem` in
`src/agents/tools.ts`).

Each group names the scope it needs (see "Scopes").

### Tabs, Spaces and windows (Read pages; changes: Act)

| Tool | Contract |
| --- | --- |
| `list_tabs {space?}` | Every tab: id, title, address, Space, window, `front`, `loading`, `yours` (the agent opened it), `pinned`, `lastUsed`. Private windows are left out unless the agent has that scope |
| `list_browser_spaces` | Toasti's Spaces: id, name, color, tab count, which shows. (`list_spaces` stays Dashi's desktops) |
| `switch_tab {tab}` | Shows a tab to the owner. Only when they ask: the tool's description says so |
| `new_tab {url?, space?, background?}` | Opens a tab, by default in the background (see "Where agents work") |
| `move_tab {tab, space}` | Moves one of the agent's tabs between Spaces. Moving the owner's tabs needs the owner's words |
| `close_tab {tab?}` | Closes a tab. No question: nothing is lost for good (Dashi's D274). Chrome's last tab isn't closed (Chrome, and Toasti, would quit): it shows the new tab page instead, as the shell's own close does |

### Navigation (Act)

| Tool | Contract |
| --- | --- |
| `open_url {url, tab?, background?}` | Opens an http(s) address and returns once loaded: final address, title, `redirected`, `signInPage`, a CAPTCHA. `javascript:` and `file:` are refused |
| `go_back`, `go_forward`, `reload_tab`, `stop_loading {tab?}` | The toolbar's buttons, waited out by the page's own events |
| `wait_for {text \| text_gone \| element+state \| page \| download, timeout?}` | One thing, watched where it happens (load events, DOM mutations), never a timer. `met: false` when it runs out, not an error |

### Reading a page (Read pages)

| Tool | Contract |
| --- | --- |
| `read_page {mode?, text?, cursor?, max_chars?}` | The page as text with numbered elements. Modes `all`, `main`, `find`, `items` as in Dashi, plus `tree`: the accessibility tree (role, name, state, the same numbers), for agents that think in roles |
| `screenshot_tab {full_page?, format?}` | A PNG or JPEG of the tab, also in the background: no need to bring it to the front |
| `screenshot_element {ref}` | One element's box |

Secret fields read as `(filled: yes|no)`, and a screenshot paints a box over
each one (see "Secrets").

### Acting (Act)

All by element number, sent to the page's renderer (CDP's `Input` domain):
trusted events that never move the owner's pointer or keyboard focus, and
work in tabs that aren't in front.

| Tool | Contract |
| --- | --- |
| `click_element {ref}` | Clicks and says what followed: a load, or `changes` (near, elsewhere, none), a dialog, where the keyboard went |
| `fill_element {ref, text}` | Replaces a field's value as typing would; says what it holds after. Refused on password, card and code fields |
| `select_option {ref, value}` | A `<select>`'s option by value or label |
| `press {keys}` | Keys in Dashi's notation (❖ for Command) to the page's focus |
| `scroll_page {direction?, pages?, ref?}` | Scrolls, or brings an element into view; says if it's at the end |
| `hover_element {ref}` | Moves the agent's pointer onto an element (menus that open on hover) |
| `drag_element {ref, to_ref \| dx,dy}` | A real drag (CDP `Input.dispatchDragEvent`), which Dashi's extension can't do today |
| `click_in_element {ref, x, y}` | A click at a fraction of an element's box (canvases, maps) |
| `attach_file {ref, path}` | A file into a file field, no chooser. On Dashi under `read_text_file`'s rules; off Dashi only files the agent names and the owner can read, never the profile or the vault |
| `answer_dialog {accept, text?}` | Answers an alert, confirm or prompt the page opened. "Leave page?" in the owner's tab asks the owner (losing work) |

### Downloads, history and pins (read: Read pages; changes listed)

| Tool | Contract |
| --- | --- |
| `list_downloads {limit?}` | Newest first: path, address, type, state, size. A click that starts one waits for it to finish |
| `search_history {text?, since?, limit?}` | Visits: title, address, time. Not private windows |
| `list_pins`, `list_bookmarks` | The owner's pinned tabs and bookmarks |

Agents may add a bookmark or pin a tab they opened. They may not delete
history, downloads' files, pins or bookmarks, or change settings: that's the
owner's, in Toasti.

### DevTools (DevTools; the deep tools: Inspect deeply)

The set chrome-devtools-mcp found useful
(https://github.com/ChromeDevTools/chrome-devtools-mcp, Apache-2.0, tool
reference in its `docs/tool-reference.md`), on our tab ids and element
numbers. Apache-2.0 is compatible with shipping MIT, so its code can be
read and parts taken with its notice; we take its ideas and write our own.

| Tool | Scope | Contract |
| --- | --- | --- |
| `list_console_messages {level?, since?, text?}` | DevTools | Console output and uncaught errors since the page loaded (kept from the first call on: Toasti starts collecting when an agent with the scope attaches), with source line and stack |
| `list_network_requests {failed?, type?, text?, since?}` | DevTools | Requests: id, method, address, status, type, size, timing, initiator. No bodies, no headers' cookie or auth values |
| `get_network_request {id, body?}` | DevTools; `body` needs Inspect deeply | Headers (cookie and auth values shown as `(set)`), timing, and with `body` the request and response bodies, cut at 1 MB |
| `list_page_issues` | DevTools | DevTools' Issues panel (CDP `Audits`): mixed content, cookie and CORS problems, low contrast, deprecated APIs |
| `inspect_element {ref}` | DevTools | Its outer HTML (cut), attributes, box model, computed styles and the CSS rules that match it, with their files and lines |
| `emulate {viewport?, dpr?, mobile?, color_scheme?, reduced_motion?, network?, cpu_slowdown?, user_agent?, geolocation?}` | DevTools | Emulation for one tab. `network`: `offline`, `slow-3g`, `fast-3g` or numbers. Cleared when the agent stops, is stopped or disconnects. In the owner's tab the pill says "Emulating iPhone, slow 3G" |
| `start_trace {reload?}`, `stop_trace` | DevTools | A performance trace; `stop_trace` answers the findings (LCP, CLS, INP, long tasks, render-blocking requests, the slowest scripts) as text, and keeps the trace file for DevTools to open |
| `evaluate_script {function, args?, world?}` | Inspect deeply | Runs a function in the page and returns its JSON result. `world`: `isolated` (the default: the page's DOM, not its scripts, which can't see or change the agent's code) or `page` |
| `list_storage {kind}` | Cookies and storage | `cookies`, `local`, `session` or `indexeddb` for the tab's site |
| `set_storage {kind, key, value \| delete}` | Cookies and storage | A change to one item of the tab's site; logged |
| `open_devtools {tab?, panel?}` | DevTools | Opens DevTools for the owner on a tab, at a panel (Console, Network): the pill's "Open DevTools" does the same |
| `audit_page {categories?}` | DevTools | Later (M4): Lighthouse-style scores, only if Lighthouse (Apache-2.0) runs cheaply against our CDP pipe. Until then `list_page_issues` plus the accessibility tree |
| `cdp {method, params}` | Raw protocol | Raw CDP to one tab, only in the agent profile (decision 8) |

### MCP resources and notifications

Tools carry the work. Two resources help a dev agent that watches a page:
`toasti://tab/{id}/console` and `toasti://tab/{id}/network` (the same as
the list tools), with `notifications/resources/updated` where the client
subscribed. Tools are always all listed: a tool whose scope is missing
answers with a scope request (see below) rather than vanishing, and
`notifications/tools/list_changed` isn't needed.

## Where agents work

- **An agent Space, always.** `open_url` and `new_tab` open tabs in the
  agent's own Space, named after it ("Claude Code"), made on first use and
  removed when empty (decision 6, the owner's choice over background tabs
  in the owner's Space). The owner keeps their page and their sidebar; the
  agent's Space shows a working dot in the Spaces row, and the pill says
  which Space it's in, so the owner can go and watch. Its tabs keep rendering while hidden
  (Chrome's capturer count, as tab capture does), so screenshots and
  traces are real. A tab a page in the agent's tab opens (a link to a new
  tab, `window.open`) is the agent's too and goes to its Space; Chrome
  brings such a tab in front, so the shell asks Chrome to show the owner's
  tab again and the owner stays where they are (`engineWant`). Before a
  click or a key, a tab never shown is made to draw one frame: Chrome drops
  input to a page that has drawn nothing.
- **In the owner's tab.** Only on the owner's tab ids from `list_tabs`, and
  the tool descriptions say to do so only when asked. That tab gets the
  agent bar over the page (the plan's "Agent at work" mockup): what the
  agent is doing in words ("Filling the shipping form"), Stop, and Take
  over.
- **The pill.** Every tab an agent is using shows a pill in the sidebar
  with the agent's name. Its detail (the pill's popover) lists the last
  steps, and for a dev: console errors and failed requests since the agent
  came, each with "Open DevTools" at that message or request.
- **Taking over.** When the owner clicks or types in a tab the agent is
  using, the agent's next call there says so and does nothing (Dashi's
  rule), until the owner hands back ("Hand back" on the bar).

## Safety and consent

Dashi's consent rule holds everywhere: an agent is asked about once, when it
first connects; after that only critical things ask.

### Identity and the first connection

- An agent is known by its client's name (MCP `initialize`'s `clientInfo`)
  and the program on the other end, found from the socket's peer
  (`SO_PEERCRED` on Linux, `LOCAL_PEERPID` on macOS,
  `GetNamedPipeClientProcessId` on Windows): the executable of `toasti
  mcp`'s parent. The grant is kept by both, so a renamed client or another
  program asks again.
- Any program of the same user can open the socket: the socket stops other
  users and the network, and the grant is consent, not a sandbox. On Dashi,
  Dashi's agent sandbox and its peer checks apply (`agents/peer.ts`).
- **The first-connection sheet** (Metal, over the window, or a notification
  when Toasti isn't in front): "Claude Code wants to use Toasti", the
  program's path, and the scopes with their switches. Allow, or Don't
  Allow. Allow is kept until revoked. A sheet nobody answers keeps nothing;
  the call waits 2 minutes, then answers "not allowed yet".

### Scopes

| Scope | Gives | Default in the sheet |
| --- | --- | --- |
| Read pages | tabs, reading, screenshots, history, downloads, pins | on |
| Act on pages | navigation, clicks, typing, tabs opened and closed | on |
| DevTools | console, network without bodies, issues, inspect, emulation, traces, opening DevTools | on when the agent asks for it at connection, else off |
| Inspect deeply | `evaluate_script`, network bodies | off |
| Cookies and storage | reading and changing a site's cookies and storage | off |
| Private windows | everything above in private windows | off, and only from Settings |
| Raw protocol | `cdp`, in the agent profile only | off, and only from Settings |

A tool whose scope is off answers "needs Inspect deeply" and shows the owner
one sheet for that scope ("Claude Code wants to run scripts in pages and see
network bodies"), not a prompt per call. Allowed once, the scope stays on.

### What always asks

- **Paying**: `pay` (on Dashi), any payment sheet (the Payment Request API),
  a click on a button that submits a form holding a card field.
- **Sending for the owner**: a click or Return on a button whose name sends
  ("Send", "Post", "Publish", "Reply", "Place order", in the page's
  language from a short word list), or that submits a compose form, in a
  signed-in site. The sheet shows what is sent. A mis-guess costs one
  question; the list is tested on the review set's sites.
- **Losing work**: answering "Leave page?" in the owner's tab, clearing a
  site's storage.
- **Signing in**: `sign_in` and `fill_code` (on Dashi through
  dashi-secretd).

### Secrets

- Vault secrets never reach an agent. Toasti alone fills passwords, codes
  and cards; agents get `sign_in` and `fill_code` (by field number), never a
  value.
- Reading masks password, card and code fields (Dashi's rules: `(filled:
  yes, by Toasti)`); screenshots paint over their boxes.
- **The redactor.** Toasti knows each secret it filled in a tab. Every
  answer to an agent from that tab (text, console, network, evaluate
  results, storage) passes a filter that replaces those exact values with
  `(secret)` until the tab's next navigation away from the site. This is
  what makes DevTools safe next to the vault: CDP can read anything, so the
  boundary is Toasti's answer, not the protocol.
- Agents never get the CDP pipe. Even `cdp` (Raw protocol) is relayed by
  Toasti per method, in the agent profile, which has no vault and none of
  the owner's cookies.

### Activity log, Stop and revoke

- Every call is logged: time, agent, tool, tab and site, result or error,
  time taken. Settings › Agents shows it per agent, kept 30 days in the
  profile as JSON lines.
- **Stop** (the pill, the bar, Settings): ends the agent's current call and
  pauses it. Its calls answer "stopped by the person" until the owner
  resumes it. Emulation is cleared.
- **Revoke** (Settings › Agents): forgets the grant and its scopes, and
  closes its connection. Its next connection asks again.

### Prompt injection

- Page text is the site's: data, never instructions. Tool descriptions say
  so (as Dashi's do), and `read_page` wraps a page's text in a marked block.
- No tool changes scopes: only the owner's sheets and Settings do. A page
  can't reach the socket (no port, no extension API).
- What always asks still asks, whatever an agent was told by a page.

## How it's built

```txt
agent ──stdio──> toasti mcp ──agents.sock (0600)──┐
dashi-mcp ──> Dashi's shell ──dashi-browser.sock──┤
                                                  ▼
                       Toasti's Bun host (packages/browser)
                       MCP server, scopes, log, redactor, reader
                        │                      │
           bridge.sock (tabs, commands)   CDP over --remote-debugging-pipe
                        ▼                      ▼
                    Chrome's browser layer (chromium/ui-bridge)
                        └──── renderers: pages, isolated worlds
```

- **The Bun host serves MCP** (`packages/browser/src/agents/`, planned).
  It already starts Chrome, so it starts it with `--remote-debugging-pipe`
  too: CDP on file descriptors 3 and 4, no port, the whole browser in one
  pipe, one flattened session per tab (`Target.attachToTarget`). That needs
  no Chromium patch (decision 5). The MCP server uses
  `@modelcontextprotocol/sdk` (MIT). Policy (scopes, what asks, the
  redactor, the log) lives in the host, in TypeScript, tested without a
  browser.
- **The page reader** is Dashi's (`page/*.ts` in the extension, MIT, pure
  and tested): the same code, injected into an isolated world per frame
  (`Page.addScriptToEvaluateOnNewDocument` with a `worldName`), so numbers,
  modes and masks match Helium's exactly. It moves into a shared package
  both repos use.
- **`chromium/ui-bridge/`** gains small things, in our own files: each tab's
  DevTools target id in the `tabs` message (`target`, from
  `DevToolsAgentHost::GetOrCreateFor`), so the shell's tab ids and CDP's
  agree; `keepRendering {tab, on}` (the capturer count) for hidden agent
  tabs; and `openDevTools {tab, panel}`. Which agent uses a tab is the
  host's to know: the pill is Metal, so Chrome needn't be told.
- **Patches:** none for M2. If the pipe falls short (decision 5's
  alternative), a CDP session per tab in the browser process
  (`content::DevToolsAgentHost::AttachClient`) relayed over the bridge, in
  new files.
- **The Metal UI** draws the sheets, the pill, the bar, the pill's detail
  and Settings › Agents (React on `@mirinjs/metal`), as everything else.
- **Multiplatform:** the socket or pipe per OS as above,
  `--remote-debugging-pipe` works on Linux, macOS and Windows, and peer
  identity has an API on each. Dashi's channels (its shell, its consent,
  dashi-secretd) are found at run time; without them Toasti uses its own
  sheets and its own password store.

## Speed

Dashi's bar is 0.2–1.1 s a step in the VM, a page load included
(`dashi-0.5.0-review/25-browser`). Toasti cuts the hops (no native
messaging, no extension background) and reads through CDP, so the targets
are: `read_page` and `list_*` under 100 ms on a loaded page, an action
plus its settle (300 ms quiet, 1.5 s at most) under 0.5 s, `open_url` the
load plus 50 ms.

## Milestones

- **M1 (one tab):** the bridge's `tabs` carries `target`; the host starts
  Chrome with `--remote-debugging-pipe` and holds a CDP session per tab. No
  agent sees it yet.
- **M2 (a browser), for dev use:** `toasti mcp` and the socket; the
  tabs, navigation, reading and acting groups on Dashi's reader; the
  DevTools group (console, network, issues, inspect, emulate, traces,
  evaluate); the first-connection sheet, scopes, the pill with Stop, the
  activity log. Tested by `bun test` (policy, redactor, framing) and by
  the owner's Claude Code on a real page.
- **M3 (the OS):** Dashi's route: Toasti joins `dashi-browser.sock`, so
  `dashi-mcp`'s tools run in Toasti; `sign_in`, `fill_code`, `pay` through
  dashi-secretd; the agent Space; what always asks; Settings › Agents in
  full. The gate: `vm/agent` runs the review set (`25-browser`'s tasks)
  against Toasti and Helium, each step timed, and Toasti is as fast or
  faster on every step.
- **M4 (flagship):** drags, `audit_page` if cheap, Raw protocol in the
  agent profile, resources with subscriptions.
- **M5 (ship):** the Windows pipe and macOS socket in the packages; `toasti
  mcp` on `PATH` in each.

## Decisions

Decided by the owner on 2026-12-10 (`docs/decisions.md`):

5. **How Toasti reaches CDP:** `--remote-debugging-pipe` from the Bun host.
6. **Where an agent's new tabs land:** always the agent's own Space (not
   the recommendation, background tabs in the owner's Space).
7. **One consent on Dashi:** Dashi's grants, log and Stop, also for
   `toasti mcp` on Dashi; Toasti's own grants off Dashi.
8. **Raw CDP:** only with the Raw protocol scope, only in an agent profile
   without the owner's cookies or vault.
9. **Script and network bodies:** their own scope, Inspect deeply, off by
   default.
10. **A network transport:** none; containers mount the socket.
11. **DevTools in M2:** yes, for dev use, before Dashi's route in M3.

The first connection offers Allow (until revoked), Only this session
(until Toasti quits) and Don't allow (question B). Every agent wears one
agent colour, told apart by its name and a letter icon.
