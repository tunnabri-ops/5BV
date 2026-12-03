# 5BV

## AI Agent Skills for VS Code

5BV brings the 30 production-ready agent skills from [ai-agent-skills](https://github.com/tunnabri-ops/ai-agent-skills) into VS Code — browse them in the sidebar, insert them at the cursor, apply them to selected code, send them to Copilot Chat, chain them, and scaffold projects from templates. Every skill carries a one-line Bangla description alongside the English one.

## Install from GitHub (git clone)

No Marketplace publish is needed to use it:

```bash
git clone https://github.com/tunnabri-ops/5BV
cd 5BV
npm install
```

Then open the folder in VS Code and press **F5** — a new Extension Development Host window opens with 5BV running.

To install it permanently in your own VS Code:

```bash
npx @vscode/vsce package
# then in VS Code: Extensions view → … → Install from VSIX → pick the .vsix file
```

## Features

1. **Sidebar skill browser** — the 5BV icon in the Activity Bar lists all 30 skills grouped by category (Full-Stack, Planning & Architecture, Quality & Security, DevOps & Workflow, AI & Automation, Media & Content). Search filters the tree live.
2. **Insert skill at cursor** — `5BV: Insert Skill at Cursor` inserts the skill's full instruction text where the cursor is.
3. **Apply to selected code** — `5BV: Apply Skill to Selected Code` builds a prompt of skill + your selected code and inserts it at the cursor (or copies it if no editor is open).
4. **Auto-suggest by file type** — the status bar shows the best skills for the file you have open (e.g. `.py` → fastapi-stack, `.go` → go-backend). Click it to pick one.
5. **Send to Copilot Chat + @ai-skills participant** — `5BV: Send Skill to Copilot Chat` opens Copilot Chat with the skill prompt pre-filled. In chat you can also type `@ai-skills mern-stack` and the participant answers with that skill's instructions.
6. **Update from GitHub** — `5BV: Update Skills from GitHub` fetches the latest skills list and SKILL.md files from the ai-agent-skills repo and refreshes the bundled data, reporting how many were fetched. Upstream names that are not part of this bundle are skipped, never added. Offline, it shows an error and keeps the old data.
7. **Custom skills** — `5BV: Add a Custom Skill` (name + description + instructions). Your skills live under "My Skills" in the tree and work like built-ins. They are stored in the extension's global storage folder.
8. **Skill chains** — `5BV: Run a Skill Chain` runs a chain such as Plan → Build → Test → Ship (`stack-architect` → `mern-stack` → `test-writer` → `quality-gate`), inserting each step's prompt in order.
9. **Command Palette** — every command is in Ctrl+Shift+P under "5BV: …", plus `5BV: Browse Skills` with fuzzy search.
10. **Favorites** — star any skill from its context menu; favorites appear at the top of the tree and persist across restarts.
11. **Project templates** — `5BV: Create Project from Template` scaffolds a real starter: **MERN Starter** (Express + Mongoose API with a health route, Vite React client), **Python CLI** (argparse app with real pytest tests), or **Static Site** (HTML/CSS/JS with a working dark-mode toggle).

Plus: **Recent** — the last 10 skills you used, shown in the tree. **Bangla** — every skill shows its one-line Bangla description in the tree tooltip and in the quick-pick details.

## Regenerating the bundled skills

The 30 skills are bundled in `src/skills-data.json`. To rebuild it from the ai-agent-skills repo:

```bash
npm run build-skills-data
```

## Tests

```bash
npm test
```

Unit tests (`node:test`, no framework) cover skill loading, search, file-type mapping, chains, templates, custom skills and the GitHub update logic — all pure functions, no VS Code needed.

## Honest limits

- **The UI has not been tested in a real VS Code yet.** What was verified here: `tsc` compiles cleanly and the unit tests pass. Press F5 and check the sidebar, status bar and chat participant yourself before trusting them.
- **The extension does not run AI itself.** It delivers skill instructions to the editor or to Copilot Chat; the AI work is done by Copilot Chat (or whatever chat tool you paste into).
- **Send to Chat needs GitHub Copilot Chat installed.** The pre-filled query uses VS Code's `workbench.action.chat.open` command — if the running VS Code does not accept the query argument, the prompt is copied to the clipboard instead and chat is opened empty.
- **Update from GitHub needs internet** and the upstream repo's `skills.json` format to stay the same. If it changes, the update fails loudly and your existing skills are kept. Note: the live `skills.json` currently lists an older 16-skill set, so an update today reports those 16 as skipped and leaves the bundled 30 untouched — the update only starts refreshing content once the repo's index lists the 30 bundled skills.
- **A prebuilt `5bv-1.0.0.vsix` is in the repo root** for direct download — Extensions view → … → Install from VSIX, no build needed.
- **Insert Skill inserts the full skill text** (5–13 KB of Markdown per skill). That is the point — but do not be surprised by the size of the paste.
- **Custom skills and the update override live in VS Code's global storage** for this extension; they do not sync across machines.

## License

MIT — Copyright (c) 2026 tunnabri-ops
