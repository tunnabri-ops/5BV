// 5BV — AI Agent Skills for VS Code. Entry point: registers the sidebar,
// all commands, the status-bar auto-suggest and the @ai-skills chat participant.
import * as vscode from 'vscode';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  addToRecent,
  buildChainPrompt,
  buildInsertText,
  buildSelectionPrompt,
  getBundledSkills,
  getChainById,
  getChains,
  getSkillByName,
  searchSkills,
  suggestSkillsForFile,
  toggleFavorite
} from './skills';
import type { Skill } from './skills';
import { deleteCustomSkill, loadCustomSkills, saveCustomSkill } from './customSkills';
import { getTemplate, TEMPLATES, writeTemplateFiles } from './templates';
import { updateSkillsData } from './update';
import { SkillsTreeProvider } from './skillsTree';

const FAVORITES_KEY = '5bv.favorites';
const RECENT_KEY = '5bv.recent';
const OVERRIDE_FILE = 'skills-override.json';
const CUSTOM_SKILLS_DIR = 'my-skills';

interface QuickPickSkill extends vscode.QuickPickItem {
  skill: Skill;
}

export function activate(context: vscode.ExtensionContext): void {
  let skills: Skill[] = getBundledSkills();

  // A previous "Update from GitHub" may have saved a merged override.
  const overridePath = join(context.globalStorageUri.fsPath, OVERRIDE_FILE);
  try {
    if (existsSync(overridePath)) {
      const parsed = JSON.parse(readFileSync(overridePath, 'utf8')) as { skills?: Skill[] };
      if (Array.isArray(parsed.skills) && parsed.skills.length > 0) {
        skills = parsed.skills;
      }
    }
  } catch {
    // Corrupt override: fall back to the bundled skills.
    skills = getBundledSkills();
  }

  const customDir = join(context.globalStorageUri.fsPath, CUSTOM_SKILLS_DIR);
  const loadAll = (): Skill[] => [...skills, ...loadCustomSkills(customDir)];

  let favorites: string[] = context.globalState.get<string[]>(FAVORITES_KEY, []);
  let recent: string[] = context.globalState.get<string[]>(RECENT_KEY, []);

  const provider = new SkillsTreeProvider(loadAll(), favorites, recent);
  const treeView = vscode.window.createTreeView('fiveBvSkillsView', { treeDataProvider: provider });
  context.subscriptions.push(treeView);

  const refreshTree = (): void => provider.refresh(loadAll(), favorites, recent);

  const rememberUse = (name: string): void => {
    recent = addToRecent(recent, name);
    void context.globalState.update(RECENT_KEY, recent);
    refreshTree();
  };

  const pickSkill = async (placeHolder: string, list?: Skill[]): Promise<Skill | undefined> => {
    const items: QuickPickSkill[] = (list || loadAll()).map((skill) => ({
      label: skill.custom ? `${skill.name} (custom)` : skill.name,
      description: skill.category,
      detail: `${skill.banglaDescription} — ${skill.description}`,
      skill
    }));
    const picked = await vscode.window.showQuickPick(items, {
      placeHolder,
      matchOnDescription: true,
      matchOnDetail: true
    });
    return picked?.skill;
  };

  const resolveSkillArg = async (arg: unknown, placeHolder: string): Promise<Skill | undefined> => {
    if (typeof arg === 'string') {
      return getSkillByName(loadAll(), arg);
    }
    return pickSkill(placeHolder);
  };

  const insertAtCursor = async (skill: Skill): Promise<void> => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      await vscode.env.clipboard.writeText(buildInsertText(skill));
      void vscode.window.showInformationMessage(
        `No editor open — the "${skill.name}" skill was copied to the clipboard instead.`
      );
      return;
    }
    await editor.edit((edit) => {
      edit.insert(editor.selection.active, buildInsertText(skill));
    });
    rememberUse(skill.name);
  };

  // --- Commands -----------------------------------------------------------

  context.subscriptions.push(
    vscode.commands.registerCommand('5bv.browseSkills', async () => {
      const skill = await pickSkill('Pick a skill to insert at the cursor');
      if (skill) {
        await insertAtCursor(skill);
      }
    }),

    vscode.commands.registerCommand('5bv.insertSkill', async (arg?: unknown) => {
      const skill = await resolveSkillArg(arg, 'Pick a skill to insert at the cursor');
      if (skill) {
        await insertAtCursor(skill);
      }
    }),

    vscode.commands.registerCommand('5bv.applyToSelection', async (arg?: unknown) => {
      const skill = await resolveSkillArg(arg, 'Pick a skill to apply to the selected code');
      if (!skill) {
        return;
      }
      const editor = vscode.window.activeTextEditor;
      const selection = editor?.document.getText(editor.selection) || '';
      if (!selection) {
        void vscode.window.showWarningMessage('Select some code first, then apply a skill to it.');
        return;
      }
      const prompt = buildSelectionPrompt(skill, selection, editor!.document.languageId);
      if (editor) {
        await editor.edit((edit) => {
          edit.insert(editor.selection.active, prompt + '\n');
        });
      } else {
        await vscode.env.clipboard.writeText(prompt);
      }
      rememberUse(skill.name);
    }),

    vscode.commands.registerCommand('5bv.sendToChat', async (arg?: unknown) => {
      const skill = await resolveSkillArg(arg, 'Pick a skill to send to Copilot Chat');
      if (!skill) {
        return;
      }
      const prompt = `@ai-skills ${skill.name}\n\n${skill.description}\n\n${skill.instructions}`;
      // Pre-fill Copilot Chat if the running VS Code supports a query
      // argument; otherwise fall back to clipboard + opening chat.
      try {
        await vscode.commands.executeCommand('workbench.action.chat.open', { query: prompt });
        rememberUse(skill.name);
      } catch {
        await vscode.env.clipboard.writeText(prompt);
        await vscode.commands.executeCommand('workbench.action.chat.open');
        void vscode.window.showInformationMessage(
          'This VS Code did not accept a pre-filled chat query — the skill prompt was copied to the clipboard instead. Paste it into Copilot Chat.'
        );
        rememberUse(skill.name);
      }
    }),

    vscode.commands.registerCommand('5bv.updateFromGitHub', async () => {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: '5BV: updating skills from GitHub…' },
        async () => {
          try {
            const result = await updateSkillsData(getBundledSkills());
            skills = result.skills;
            mkdirSync(context.globalStorageUri.fsPath, { recursive: true });
            writeFileSync(overridePath, JSON.stringify({ skills: result.skills }, null, 2), 'utf8');
            refreshTree();
            void vscode.window.showInformationMessage(
              `5BV updated: ${result.fetched} skills fetched from GitHub (${result.updated} updated, ${result.added} new)` +
                (result.skipped > 0
                  ? ` — ${result.skipped} upstream skill(s) skipped (not part of this bundle).`
                  : '.')
            );
          } catch (err) {
            // Offline or GitHub unreachable: keep the old data, say so plainly.
            void vscode.window.showErrorMessage(
              `5BV could not update from GitHub (${err instanceof Error ? err.message : 'unknown error'}). Your existing skills were kept.`
            );
          }
        }
      );
    }),

    vscode.commands.registerCommand('5bv.addCustomSkill', async () => {
      const name = await vscode.window.showInputBox({
        prompt: 'Custom skill name (lower-case letters, digits, dashes)',
        placeHolder: 'my-skill'
      });
      if (!name) {
        return;
      }
      const description = await vscode.window.showInputBox({
        prompt: 'One-line English description',
        placeHolder: 'Use when…'
      });
      if (!description) {
        return;
      }
      const bangla = await vscode.window.showInputBox({
        prompt: 'One-line Bangla description (optional)',
        placeHolder: 'বাংলায় এক লাইনে'
      });
      const instructions = await vscode.window.showInputBox({
        prompt: 'Full instructions for the skill',
        placeHolder: 'Write the instructions an agent should follow…'
      });
      if (!instructions) {
        return;
      }
      try {
        saveCustomSkill(customDir, { name, description, banglaDescription: bangla || '', instructions });
        refreshTree();
        void vscode.window.showInformationMessage(`Custom skill "${name.trim().toLowerCase()}" added under My Skills.`);
      } catch (err) {
        void vscode.window.showErrorMessage(err instanceof Error ? err.message : 'Could not save the custom skill.');
      }
    }),

    vscode.commands.registerCommand('5bv.deleteCustomSkill', async (arg?: unknown) => {
      let name: string | undefined;
      if (typeof arg === 'string') {
        name = arg;
      } else {
        const custom = loadCustomSkills(customDir);
        if (custom.length === 0) {
          void vscode.window.showInformationMessage('You have no custom skills to delete.');
          return;
        }
        const picked = await vscode.window.showQuickPick(custom.map((s) => s.name), {
          placeHolder: 'Pick a custom skill to delete'
        });
        name = picked;
      }
      if (!name) {
        return;
      }
      const yes = await vscode.window.showWarningMessage(
        `Delete custom skill "${name}"?`,
        { modal: true },
        'Delete'
      );
      if (yes === 'Delete' && deleteCustomSkill(customDir, name)) {
        refreshTree();
        void vscode.window.showInformationMessage(`Custom skill "${name}" deleted.`);
      }
    }),

    vscode.commands.registerCommand('5bv.toggleFavorite', async (arg?: unknown) => {
      let name: string | undefined;
      if (typeof arg === 'string') {
        name = arg;
      } else {
        const skill = await pickSkill('Pick a skill to star / unstar');
        name = skill?.name;
      }
      if (!name) {
        return;
      }
      favorites = toggleFavorite(favorites, name);
      await context.globalState.update(FAVORITES_KEY, favorites);
      refreshTree();
    }),

    vscode.commands.registerCommand('5bv.runChain', async () => {
      const chains = getChains();
      const picked = await vscode.window.showQuickPick(
        chains.map((c) => ({ label: c.name, description: c.steps.join(' → '), detail: c.banglaDescription, chain: c })),
        { placeHolder: 'Pick a skill chain to run', matchOnDetail: true }
      );
      if (!picked) {
        return;
      }
      const prompt = buildChainPrompt(picked.chain, loadAll());
      const editor = vscode.window.activeTextEditor;
      if (editor) {
        await editor.edit((edit) => {
          edit.insert(editor.selection.active, prompt + '\n');
        });
      } else {
        await vscode.env.clipboard.writeText(prompt);
        void vscode.window.showInformationMessage('No editor open — the chain prompt was copied to the clipboard.');
      }
      for (const step of picked.chain.steps) {
        rememberUse(step);
      }
    }),

    vscode.commands.registerCommand('5bv.createProject', async () => {
      const picked = await vscode.window.showQuickPick(
        TEMPLATES.map((t) => ({ label: t.name, description: t.description, detail: t.banglaDescription, template: t })),
        { placeHolder: 'Pick a project template', matchOnDetail: true }
      );
      if (!picked) {
        return;
      }
      const folders = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Create project here'
      });
      if (!folders || folders.length === 0) {
        return;
      }
      const template = getTemplate(picked.template.id)!;
      const result = writeTemplateFiles(template, folders[0].fsPath);
      void vscode.window.showInformationMessage(
        `5BV created ${template.name}: ${result.written.length} files written` +
          (result.skipped.length > 0 ? `, ${result.skipped.length} skipped (already exist)` : '') +
          `.`
      );
    }),

    vscode.commands.registerCommand('5bv.searchSkills', async () => {
      const query = await vscode.window.showInputBox({
        prompt: 'Search skills (name, category, English or Bangla description)',
        value: provider.getFilter()
      });
      if (query !== undefined) {
        provider.setFilter(query);
      }
    }),

    vscode.commands.registerCommand('5bv.clearSearch', () => {
      provider.setFilter('');
    }),

    vscode.commands.registerCommand('5bv.refreshSkills', () => {
      refreshTree();
    }),

    vscode.commands.registerCommand('5bv.showSuggestedSkills', async () => {
      const file = vscode.window.activeTextEditor?.document.fileName;
      if (!file) {
        void vscode.window.showInformationMessage('Open a file first — suggestions depend on the file type.');
        return;
      }
      const suggested = suggestSkillsForFile(loadAll(), file);
      const skill = await pickSkill(`Skills for ${file.split(/[\\/]/).pop()}`, suggested);
      if (skill) {
        await insertAtCursor(skill);
      }
    })
  );

  // --- Status bar: auto-suggest by file type ------------------------------

  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBar.command = '5bv.showSuggestedSkills';
  context.subscriptions.push(statusBar);

  const updateStatusBar = (): void => {
    if (!vscode.workspace.getConfiguration('5bv').get<boolean>('autoSuggest', true)) {
      statusBar.hide();
      return;
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      statusBar.hide();
      return;
    }
    const suggested = suggestSkillsForFile(loadAll(), editor.document.fileName);
    if (suggested.length === 0) {
      statusBar.hide();
      return;
    }
    statusBar.text = `$(sparkle) 5BV: ${suggested[0].name} +${suggested.length - 1}`;
    statusBar.tooltip = `Best 5BV skills for this file:\n${suggested.map((s) => `• ${s.name} — ${s.banglaDescription}`).join('\n')}\n\nClick to pick one.`;
    statusBar.show();
  };
  context.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(updateStatusBar));
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('5bv.autoSuggest')) {
        updateStatusBar();
      }
    })
  );
  updateStatusBar();

  // --- Chat participant: @ai-skills ---------------------------------------

  const participant = vscode.chat.createChatParticipant('ai-skills', async (request, _context, stream, _token) => {
    const prompt = request.prompt.trim();
    const all = loadAll();
    // Find a skill by exact name, by name appearing in the prompt, or by search.
    let skill =
      getSkillByName(all, prompt) ||
      all.find((s) => prompt.toLowerCase().includes(s.name.toLowerCase()));
    if (!skill) {
      const matches = searchSkills(all, prompt);
      skill = matches.length === 1 ? matches[0] : undefined;
      if (!skill && matches.length > 1) {
        stream.markdown(
          `I found ${matches.length} skills matching "${prompt}":\n\n${matches
            .map((m) => `- **${m.name}** — ${m.description}`)
            .join('\n')}\n\nType \`@ai-skills <skill name>\` with one of these names.`
        );
        return {};
      }
    }
    if (!skill) {
      stream.markdown(
        `I could not find a skill matching "${prompt}".\n\nAvailable skills include: ${all
          .slice(0, 10)
          .map((s) => s.name)
          .join(', ')}, and ${all.length - 10} more.\n\nTry \`@ai-skills mern-stack\` or browse the 5BV sidebar.`
      );
      return {};
    }
    stream.progress(`Using the ${skill.name} skill…`);
    stream.markdown(`## ${skill.name}\n\n${skill.description}\n\n${skill.banglaDescription}\n\n${skill.instructions}`);
    rememberUse(skill.name);
    return {};
  });
  context.subscriptions.push(participant);

  // Optional: check for updates on startup if the user enabled it.
  if (vscode.workspace.getConfiguration('5bv').get<boolean>('updateOnStartup', false)) {
    void updateSkillsData(getBundledSkills())
      .then((result) => {
        skills = result.skills;
        mkdirSync(context.globalStorageUri.fsPath, { recursive: true });
        writeFileSync(overridePath, JSON.stringify({ skills: result.skills }, null, 2), 'utf8');
        refreshTree();
      })
      .catch(() => {
        // Silent on startup: offline is normal, bundled skills stay in place.
      });
  }
}

export function deactivate(): void {
  // Nothing to clean up — VS Code disposes the registered items.
}
