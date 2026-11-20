# @pidev/brew-context

Tells the agent which command-line tools are installed on this machine. An agent
developing Pi — or working on anything else — otherwise guesses whether `jq`,
`rg`, `gh`, `gh`-adjacent helpers, or a specific cask exist, and either asks or
wastes a turn checking. This package removes the guess.

On each session it runs `brew bundle dump`, reads the Brewfile it produces, and
contributes a `brew_tools` section to the system prompt. The dump is piped to
stdout (`--file=-`), so nothing is written to disk and no user Brewfile is
touched. Taps are excluded: they name package sources, not tools.

## What the agent sees

The section is set on the first user prompt of the session and stays in the
prompt for the rest of that session. Pi reuses one mutable prompt-options object
across runs, so setting it once is enough; it survives compaction and is not
recomputed on later turns. A run started by an extension's own custom message is
left alone — only a real user prompt triggers the injection.

```xml
<brew_tools>

The following tools are installed on this machine (snapshot of `brew bundle dump`).
Treat this list as the inventory of available command-line tools.

<available_tools>
  <tool>
    <name>actionlint</name>
    <kind>brew</kind>
    <description>Static checker for GitHub Actions workflow files</description>
  </tool>
  <tool>
    <name>docker</name>
    <kind>cask</kind>
  </tool>
</available_tools>
</brew_tools>
```

- `<name>` is the quoted first argument of the Brewfile directive.
- `<kind>` is the directive: `brew`, `cask`, `mas`, `vscode`, `go`, `npm`, and
  any other kind Homebrew emits. Taps are dropped.
- `<description>` is the comment line `brew bundle dump` writes directly above
  the entry. It is omitted when there is no comment.

The block is capped by bytes. Descriptions are kept while they fit; over the cap
they are dropped first, and only if the names alone still do not fit is the list
truncated with a pointer to `/brew`. Packages are never silently dropped without
a note.

## When the dump fails

`brew` missing, a non-zero exit, a timeout, or empty output is reported to the
user with `ctx.ui.notify(error, "error")` at session start rather than swallowed.
The agent then gets no section. If the session-start dump failed, the first user
prompt retries once; a retry that succeeds injects the list, a retry that fails
does not. Modes without a UI (print, JSON) run silently.

## The `/brew` command

`/brew` re-runs the dump on demand and lists the inventory to the user, grouped
by kind with descriptions:

```
brew (107)
  actionlint - Static checker for GitHub Actions workflow files
  age - Simple, modern, secure file encryption
cask (20)
  docker
```

This covers the cases the prompt section cannot: a failed session-start dump, or
a tool installed after the session began. It reports failures as errors and its
output is bounded by a byte cap. With no UI it does nothing rather than throw.

The extension registers two event handlers and one command — no model-callable
tool.

## Testing

Co-located `*.test.ts` files exercise the package through its two seams: the
command runner (`dumpBrewfile`, with an injected fake `exec`) and the extension
registration (`registerWith`, driven through a mock Pi with stubbed `ctx.ui`).
`ship-manifest.test.ts` proves the npm tarball ships every production module.

## Out of scope

- **Non-Homebrew tools.** Only what `brew bundle dump` reports. A tool installed
  by another package manager, or a system binary, is not advertised.
- **A cached or versioned inventory.** The dump runs per session; there is no
  cache to invalidate and no file to keep in sync.
- **Editing the Brewfile.** The extension reads the dump; it never writes one.
