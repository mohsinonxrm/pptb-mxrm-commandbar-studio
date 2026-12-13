# Command Bar Studio for Power Platform ToolBox

A fully featured visual designer for Dataverse **classic ribbon / command bar
customizations** — the spiritual successor to [Ribbon Workbench](https://www.develop1.net/public/rwb/ribbonworkbench.aspx)
reimagined with React 18, Fluent UI v9, and live Dataverse integration via
[Power Platform ToolBox](https://www.powerplatformtoolbox.com/).

![Version](https://raw.githubusercontent.com/mohsinonxrm/pptb-mxrm-commandbar-studio/refs/tags/v1.1.0-beta.1/assets/badges/version.svg)
![Power Platform ToolBox 1.2.8 or later](https://raw.githubusercontent.com/mohsinonxrm/pptb-mxrm-commandbar-studio/refs/tags/v1.1.0-beta.1/assets/badges/pptb.svg)
![@pptb/types 1.2.8](https://raw.githubusercontent.com/mohsinonxrm/pptb-mxrm-commandbar-studio/refs/tags/v1.1.0-beta.1/assets/badges/pptb-types.svg)
![React 18](https://raw.githubusercontent.com/mohsinonxrm/pptb-mxrm-commandbar-studio/refs/tags/v1.1.0-beta.1/assets/badges/react.svg)
![TypeScript 5.8](https://raw.githubusercontent.com/mohsinonxrm/pptb-mxrm-commandbar-studio/refs/tags/v1.1.0-beta.1/assets/badges/typescript.svg)
![Fluent UI v9](https://raw.githubusercontent.com/mohsinonxrm/pptb-mxrm-commandbar-studio/refs/tags/v1.1.0-beta.1/assets/badges/fluent-ui.svg)
![License AGPL-3.0-only](https://raw.githubusercontent.com/mohsinonxrm/pptb-mxrm-commandbar-studio/refs/tags/v1.1.0-beta.1/assets/badges/license.svg)

> **Classic commands only.** CBS targets Dataverse `RibbonDiffXml` — the
> classic commanding system. It does not modify Power Fx / Modern Commanding
> defined in the Command Designer.

---

## ✨ Features

### 🎨 Visual Ribbon Canvas
- **Classic ribbon view** — faithful tabbed ribbon with groups, large icon tiles, and @dnd-kit drag-and-drop reorder with a styled `DragOverlay` ghost (brand border, shadow, `grabbing` cursor) and animated 2 px drop-line indicators between button slots
- **Command designer view** — laid out like the Power Apps command designer: a toolbar (New, Duplicate, Hide, Delete, Switch command bar), a searchable list of the location's commands, and the whole bar in Unified Interface's order, wrapped onto rows, with hidden commands struck through. Buttons are added, moved and dropped from Solution elements right on the bar ([#303](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/303))
- **List view** — sortable data grid of all buttons with inline visibility toggle
- **Menus** — drag items within and between flyout and split button menus, and between the bar and a menu (Alt+↑/↓ and Move to from the keyboard). Items that aren't yours move as your copy, the original hidden ([#350](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/350))
- **Modern commands** (`appaction`) show read-only beside the classic buttons. A migrated command is matched to its classic button by name, and an entity's command hides a global one with the same name. Properties shows each command's scope, its layer and whether your solution holds it ([#207](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/207))
- **Create, edit and delete JavaScript modern commands** in your solution. A command can be a button, a dropdown or a split button, for this entity or every entity, in one app or all. It runs a JavaScript function with parameters. **Override for this entity** replaces a global command for the entity. They go out with Publish, with your ribbon changes, and undo and drafts cover them. Publish checks nobody changed a command since you loaded it. Unified Interface can take up to about 25 minutes to show them ([#208](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/208), [#210](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/210))
- **Customise Microsoft's modern commands:** relabel, hide, fall back to the classic button, or revert. Changes go in a layer over the managed command, which joins your solution with Publish ([#209](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/209))
- **Power Fx commands** show read-only, with the functions they use and a link to the app designer, where the command designer edits them ([#211](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/211))
- All 4 ribbon locations: **Home Grid**, **Sub Grid**, **Form**, **Application**
- Built-in buttons show their captions (managed solutions' label texts; a platform key shows its last segment, e.g. "New") and icons (out-of-the-box `ModernImage` names, `$webresource:` images)
- Tab drag-to-reorder, inline rename (double-click), `+ Add tab`
- Context menus on buttons, groups and tabs — hide/show (a whole tab or group too, #323), duplicate, move, rename, delete, override OOB
  (an out-of-the-box flyout or split button is overridden with its whole menu, so its label, icon
  and command can change, its items can be reordered (#112) and its sections added, renamed or
  removed (#326, also on your own flyout whose items are all yours). **Remove override** in Properties
  takes your override away again on publish, so the original control shows (#324)
- **New button** can start from a template (#38, a button or split button): **Open a URL** or **Open a web resource**, optionally passing the record (`id` and `typename`; on a grid the button then needs exactly one selected). The command is created with that `Url` action, and stays editable in the command editor
- A copy (duplicate, customise button) keeps the labels another solution defines, so it shows the same text; edit its text to give it labels of its own. A duplicated group with a platform or another solution's title keeps it: rename the copy before publishing if it should read differently
- If your unmanaged ribbon customizations can't be read when an entity loads, a warning says so (labels may show as ids, ownership is unknown), with **Retry**
- Controls Unified Interface doesn't draw (Label, ToggleButton, DropDown, CheckBox, Spinner, ComboBox, TextBox) are marked **Not rendered**: they import fine but show as an empty, zero-size item. They're shown read-only, left out of "How users see it", and the publish dialog warns when a publish adds or changes one

### 📋 Properties Pane
- Identity: label, translations (multi-LCID), tooltip, icon picker, image16/32, kind (for new controls: a button, flyout or split button; a menu item is a button or a flyout), sequence, template alias
- Translations edit the labels a button publishes to; another solution's label, shared with every control that uses it, is read-only there
- Command binding with action summary chips
- Display rules + Enable rules pill lists with inline add/remove
- Scaling summary (read-only: the tab's groups and scaling steps)
- Advanced: `Mscrm.OpenRecordItem` override toggle, client-type filter shortcuts (Unified Interface evaluates as `Modern`; one filter per command)
- Provenance notice — names the managed solution and publisher a button comes from

### ⚡ Command Editor
- JavaScript function: library (with Browse… to Web Resource Browser, which lists every web resource and uploads one with the publisher and name you choose, [#341](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/341)), function name, positional CrmParameter editor
- URL action: address, PassParams, WinMode, named CrmParameters with querystring key; for a web resource, **Values for data** packs name / value pairs into its one `data` parameter and shows the page code that reads them back
- Power Fx and Custom API actions belong to modern commands (`appaction`), not the classic ribbon: they aren't offered, and an existing one shows as not supported ([#28](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/28))
- Enable rules + Display rules binding
- References tab showing exact buttons + tab/group breadcrumb
- Versions tab from history
- Security advisory: all command definitions are visible in browser source

### 📐 Rule Editor
- All 30 RuleStep kinds from `RibbonTypes.xsd` — Enable rules and Display rules
- Drag-to-reorder steps
- OrRule with nested "Add nested step"
- InvertResult + Default value toggles per step
- Plain-English `summarizeRule()` output
- CustomRule async note (Promise\<boolean\> on Unified Interface)
- Editing a Microsoft or another solution's rule copies it into your layer; **Uncustomise** removes the copy so the original applies again (per layer, read-only until you reload the entity)

### 🔤 Translations
- A view of the editor drawer: changes apply as you type, and one Ctrl Z undoes the whole edit
- Label / tooltip title / tooltip body per language; the base language is the button's own text
- Languages by name (20 built in); add any other by its LCID
- A line-break button in each label field (Dataverse's `&#x200b;&#x200b;`)
- A built-in or another solution's button is read-only until you customise it

### 🖼️ Icon Picker
- **Fluent icons** tab — 87 icons with search, a category filter and Regular / Filled; arrow keys move between them, Enter picks one. **Use** uploads it as an SVG web resource in your solution
- **Web resources** tab — the environment's SVG web resources with search; the first 300 show, and the count says when to search for the rest
- **Upload SVG** tab — drop an SVG or choose one; it's uploaded as a web resource in your solution, named with the publisher and name you choose ([#341](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/341))

### 🗂️ Scaling
- Read-only for now: Properties shows a tab's groups and scaling steps. Scaling only shapes the classic ribbon; Unified Interface ignores it.
- Editing returns once changes to scaling can be published ([#165](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/issues/165)).

### 🗃️ Tab Display Rules Editor
- One display rule per tab; the tab shows where any of its steps matches
- `EntityRule` (all 4 contexts, or any) + `PageRule`
- Info note: entity-scoped tabs can only use EntityRule; global tabs can use both
- Read-only for a tab your customizations don't add
- A view of the editor drawer: changes apply as you edit, and one Ctrl Z undoes the whole edit

### 🌐 Web Resource Browser
- Virtualized list with type filter, custom-only toggle, search
- Upload new resource directly from the browser
- A command's JavaScript library opens in Monaco from the Command Editor (**View script** / **Edit script**)

### 📊 XML and Compare
- Views of the editor drawer: the XML of your changes opens on the location you're on, one location per tab, in Monaco (read-only; **Import this XML** hands it to the import dialog)
- **Copy** and **Download** use Power Platform ToolBox's clipboard and Save dialog (the browser's outside it) and say whether the XML was copied, where it was saved, or why not
- **Format** button
- **Compare with published**: Monaco `DiffEditor`, side by side or unified, with an empty state when nothing has changed
- History's **View diff** shows what that one change did
- CBS-specific completions: `$LocLabels:`, `$webresource:`, `Command=`, `ModernImage=`

### 🔄 Publish Pipeline
- Read → merge → write: reads the entity's existing unmanaged ribbon layer (CustomActions, commands, rules, labels) and merges your changes into it, so customizations made elsewhere (e.g. with Ribbon Workbench) are kept
- Pre-publish validation — blocking errors stop the import; warnings are logged. It includes the schema rules the import enforces (empty rules, one-branch OrRules, function names, required values, numbers)
- Microsoft's ribbon schema check (RibbonCore / RibbonTypes / RibbonWSS 9.0.0.2090) in the publish dialog — warnings only, never blocks: Dataverse accepts ribbon XML the 2017 schema doesn't describe
- Solution ZIP packaging with `behavior=2` (shell-only) root component — does **not** pull in all entity subcomponents
- Import → publish → re-import → publish, so Unified Interface picks up the change
- Waits and retries while the environment is busy with another import, publish or ribbon-metadata job
- Post-publish verification — reads the published layer back and checks every element this publish changed has the imported content
- Other entities' drafts in the same solution can be published from the same dialog (#115): each is loaded afresh with its draft on top and published after the open entity, one import each, with the same check and verification; a draft that can't be published this way (its ribbon changed on the server since, it also changes the application ribbon, or it has a change that can't be published yet) stays, and the dialog says why
- The package carries the solution's description and its publisher's description, e-mail, website, addresses and option-value prefix as they are, so an import never clears them; if they can't be read, nothing is imported
- Labels are written in the organization's base language, read before every publish; if it can't be read, the publish stops. The system Default solution isn't offered as a target
- `Mscrm.OpenRecordItem` override support — emitted as a system-command override when the user defines a JS action on it

### 🧩 Solution provenance
- Which managed solution adds a control, read from the managed ribbon layers (`ribbondiffs`) in one query (falls back to the namespace heuristic when unavailable)
- Notice in the properties pane for managed-solution buttons. Dataverse layers ribbon customizations per entity, not per button, so there's no per-button layer list

### ⌨️ Keyboard Shortcuts + Command Palette
- `Ctrl+K` — Command Palette: search buttons, commands, rules and entities, and run actions. Arrow keys and Enter; `/` for actions only, `@` for entities only. Choosing a button selects it on the canvas; only actions that can run now are listed
- `Ctrl+Z/Y`, `Ctrl+Shift+Z` — Undo / Redo (80-entry stack)
- `Ctrl+D` — Duplicate selected button
- `Ctrl+S` — Open Bulk Publish
- Shortcuts work with Caps Lock on and on non-Latin layouts; AltGr letters (e.g. Polish `ś`) are typed, never taken as shortcuts
- `Delete/Backspace` — Delete button (with OOB confirm)
- `F2` — Inline rename tab / group
- Arrow keys — navigate buttons on canvas
- Pane resize handles — Tab to one, then the arrow keys resize the pane (Shift for bigger steps)

### 💾 Persistence
- Unpublished changes are saved as a draft in `localStorage` after every change, per org,
  solution and entity: everything the publish needs (canvas, commands, rules, labels,
  un-hides, customised / uncustomised commands and rules). Only what differs from the loaded ribbon
  is stored, compressed: a few KB per entity
- When the entity loads again, a dialog offers to **Restore** the draft on top of the ribbon
  as loaded (one undo step) or **Discard** it. Drafts older than 30 days are discarded
- The publish dialog lists the other entities with a draft in the solution: tick them to
  publish them too (#115)
- Switching entity or solution with unpublished changes asks first: **Keep as draft**,
  **Discard** or **Cancel**. When the browser storage is full, a banner says so and
  **Keep as draft** is disabled, so the changes are never dropped silently
- Pane widths, collapsed state, view mode all persisted

---

## ✏️ What this tool changes

Command Bar Studio only reads from Dataverse until you use one of the operations below. Every
write shows the **target environment** first: the connection's name and type (Production
highlighted) are always in the top bar and next to every button that writes, and the publish
dialog names the environment, solution and entities. On a **Production** connection you type the
entity's logical name (or `application ribbon`) before **Publish** is enabled; the other
operations add or change a single web resource and don't ask for it. Writes run as the connected user, or the
user PPTB is impersonating, and only go to the connection the tool was on when the operation
started (if the tool's connection changes in Power Platform ToolBox, the operation stops).

| Operation | When | What it does in Dataverse |
|---|---|---|
| **Publish** | **Publish n changes** in the top bar, or Ctrl+S | Builds a solution package for the selected unmanaged solution with the entity's **complete** ribbon customization (what is in the solution's layer, plus your changes) and imports it **twice** (`ImportSolutionAsync` with `OverwriteUnmanagedCustomizations`, following the system job it starts; **Cancel** stops waiting and asks Dataverse to cancel it, and **View import log** shows a failed import's log), then publishes the entity (`PublishXml`) and reads the layer back to verify it. It first publishes the entity (`PublishXml`), so ribbon changes imported elsewhere but not yet published become part of the layer it reads, instead of being replaced; the publish at the end would publish them anyway. Just before each import it reads the layer again: if it changed since it was read (published from another session or tool), nothing is imported. The same for the application ribbon, when the solution contains the Application Ribbons component. After an application-ribbon publish it also reads the application ribbon Unified Interface draws from, and says which of your commands and rules Dataverse hasn't added to it yet: it adds new buttons on publish but their commands later (in a live check, 20 to 40 minutes), and a button without its command isn't shown (#306). Other entities' drafts you tick in the dialog are published the same way, one after another, after the open entity (#115). **Also publish all customizations** adds `PublishAllXmlAsync`, which publishes everything unpublished in the environment (anyone's), so it asks for its own confirmation. The **Publish comment** is written to the Console log. |
| **Upload a web resource** | Web resource browser → **Upload**; icon picker → **Upload SVG** | Creates a web resource named `<prefix>_/<folder>/<file name>` and adds it to the selected unmanaged solution (`AddSolutionComponent`). If one with that name exists you choose **Replace** (its content changes everywhere it is used), **Keep existing** or **Cancel**; a managed one can only be kept. It is published (`PublishXml`), so a replaced file is live at once. |
| **Pick a Fluent icon** | Icon picker → Fluent icons | Creates the SVG web resource `<prefix>_/icons/cbs/<icon>.svg` (an existing one is reused, never overwritten), adds it to the solution and publishes it (`PublishXml`). |
| **Pick an existing web resource as an icon** | Icon picker → Web resource | Adds the web resource to the selected unmanaged solution (`AddSolutionComponent`). |
| **Save a script** | Command editor → JavaScript action → **Save Web Resource** | Updates the content of the script you opened, adds it to the solution and publishes it (`PublishXml`), so users get the new version at once. The button shows the environment it saves to. |

Nothing else writes to Dataverse:
- **Unsaved changes** are kept as a draft in the browser storage of Power Platform ToolBox on your machine (`localStorage`), per environment, solution and entity. A note of the last publish is kept for the session (`sessionStorage`).
- **Export** writes a RibbonDiffXml file where you choose; **Import RibbonDiffXml** only changes the workspace until you publish.
- **Import RibbonDiffXml** (XML → Import XML…): paste the XML on the left; **Preview** lists each change (Add / Update / Hide) and every problem on the right. Click a problem with a line to go to it. **Import n changes** is one change, which Undo takes back.

## 🖼️ Interface Overview

```
┌─────────────────────────────────────────────────────────────────┐
│ TopBar: Environment │ Solution │ Entity │ Search (Ctrl+K)       │
│   Undo/Redo │ XML ▾ │ Open in D365 │ View ▾ │ Help │ Publish n  │
│   (tools move into a ⋯ menu when the window is narrow)          │
├─────────────────────────────────────────────────────────────────┤
│ Messages that need action (one at a time, + n more)             │
├──────────────────┬──────────────────────────────┬───────────────┤
│ Left Pane        │ Ribbon Canvas                │ Properties    │
│ [Structure|      │ Location: Home/Sub/Form/App  │ • Identity    │
│  Solution]       │ View: Group cards / Classic /│ • Command     │
│                  │   Modern / List              │               │
│ • Structure:     │ How users see it (preview)   │ • Rules       │
│                  │ Groups + Buttons (DnD)       │               │
│   tab › group ›  │                              │ • Scaling     │
│   control tree   │                              │ • Advanced    │
│ • Solution: one  │                              │               │
│   tree: Buttons, │                              │               │
│   Commands,      │                              │               │
│   Rules, Templ.  │                              │               │
├──────────────────┴──────────────────────────────┴───────────────┤
│ Bottom Panel: Commands │ Display Rules │ Enable Rules │ History  │
│              │ Console (runtime + publish log)                  │
└─────────────────────────────────────────────────────────────────┘
```

The **Structure** tree is where you choose the location's tab, group or button, and each node's
menu (right-click, Shift+F10 or the Menu key) has its actions: a tab's Rename…, Tab display
rules…, Add group…, Move up / down and Delete tab…, and the same group and button menus as the
canvas.

Below 1200 px wide, the left pane becomes a rail with a Structure and a Solution button, each opening it as a drawer on that tab, and
Properties opens as a drawer when you select something, so the canvas keeps the width.

---

## 🚀 Getting Started

Command Bar Studio runs **inside [Power Platform ToolBox](https://www.powerplatformtoolbox.com/)**. It requires the PPTB host to be available — authentication and Dataverse connectivity are provided by the host.

1. Install Power Platform ToolBox **1.2.8 or later**
2. Connect to a Dataverse environment
3. Open Command Bar Studio from the tool list
4. Pick an unmanaged solution from the TopBar
5. Pick an entity from the TopBar (only the solution's entities are listed)
6. Edit ribbon buttons visually; click **Publish** when done

Icons you pick or upload, and scripts you save, are created as web resources and
added to the selected solution. A Fluent icon is uploaded as an SVG web resource named
`<prefix>_/icons/cbs/<icon>.svg` (`<icon>.filled.svg` for the filled variant).

If you turn on Dataverse impersonation for the tool in PPTB (1.2.7 and later), web resources,
the solution import and the publish run as the impersonated user.

---

## 🛠️ Development

### Setup

```bash
git clone https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio.git
cd pptb-mxrm-commandbar-studio
npm install
```

### Common scripts

```bash
# Vite dev server (standalone — no PPTB host; ribbon APIs not available)
npm run dev

# TypeScript-only check (fast)
npm run typecheck

# Production build
npm run build

# Preview the production build locally
npm run preview

# Run tests
npm test

# Lint (zero warnings allowed)
npm run lint

# Check / apply Prettier formatting (CI fails when format:check does)
npm run format:check
npm run format

# Validate the PPTB tool manifest
npm run validate
```

The one-off Prettier pass (#118) is listed in `.git-blame-ignore-revs`, which GitHub's blame view skips. To skip it in local `git blame` too, run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once.

### Standalone vs PPTB-embedded

CBS runs in two modes:

- **Standalone** (`npm run dev`) — opens in a regular browser tab. Useful for UI
  iteration. All Dataverse calls fail because `window.dataverseAPI` is absent.
- **Dev harness** (`npm run dev:harness`) — the real UI in a browser tab against a
  live Dataverse org, via a stubbed PPTB host and an Azure CLI–authenticated dev-server
  proxy. See [CONTRIBUTING.md](CONTRIBUTING.md#running-against-a-live-org-dev-harness).
- **Embedded in PPTB** — loads inside the PPTB iframe. The host injects
  `window.dataverseAPI` (typed) and `window.toolboxAPI`. All publish, load, and
  web-resource operations work against the active connection.

---

## 📦 Tech Stack

| Technology | Version | Purpose |
|---|---|---|
| **React** | 18.3 | UI framework |
| **TypeScript** | 5.8 | Strict mode, discriminated unions throughout |
| **Vite** | 7 | Build tooling + HMR |
| **Fluent UI v9** | 9.62 | Microsoft design system (Drawer, Dialog, DataGrid, Combobox…) |
| **Monaco Editor** | 0.57 | XML / JS / diff editing across XmlDrawer, DiffViewer, Command Editor |
| **@dnd-kit** | 6.3 | Drag-to-reorder for tabs, ribbon buttons (DragOverlay ghost + DroppableSlot indicators), and rule steps |
| **@fluentui-contrib/react-data-grid-react-window** | 1.4 | Virtualized entity list + web resource browser |
| **Zustand** | 5 | Global state (ribbons, selection, UI, session) |
| **fflate** | 0.8 | ZIP compression for solution package + ribbon XML decompression |
| **@pptb/types** | 1.2.8 | Power Platform ToolBox host API types (`window.dataverseAPI`, `window.toolboxAPI`) |
| **Vitest** | 5 | Test runner (`npm test`) |

---

## 📁 Project Layout

```
src/
  components/
    shell/               — TopBar, TablePicker, ShellMessages, Layout (resizable panes;
                           rail + drawers below 1200 px)
    left-pane/           — LeftPane (Structure | Solution): StructurePane (tab › group ›
                           control tree), SolutionElementsPane (your solution's elements)
    ribbon-canvas/       — RibbonCanvas, CanvasHeader, UsersBar ("How users see it"),
                           GroupCards, RibbonListView, ClassicRibbon, ModernCommandBar
    properties-pane/     — PropertiesPane (header + collapsible sections) and its sections
    bottom-panel/        — BottomPanel (Commands / Rules / History / Console tabs),
                           ElementGrids (the virtualized Commands and Rules grids)
    panels/              — EditorDrawer (command, rule, script, tab display rule, XML,
                           compare and translations views): CommandEditor, RuleEditor,
                           TabDisplayRules, XmlView, CompareView, TranslationsView;
                           WebResourceBrowser
    modals/              — BulkPublish, IconPicker, NewButton/Group/Tab, RenameGroup,
                           ChangeGroupTemplate, HideOobWarning, ImportXml, ConfirmDialog
    command-palette/     — CommandPalette (Ctrl+K)
    shared/              — MonacoEditor, FluentIcon, CrmParameterEditor,
                           RuleStepEditor, RuleStepPicker, ResizableHandle,
                           ButtonContextMenu (the one button menu, #182)
  services/
    xmlGenerator.ts      — RibbonDiffXml generator (all 30 rule kinds)
    xmlParser.ts         — Merged ribbon XML parser (all 30 rule kinds)
    xmlValidator.ts      — Pre-import validation with user-friendly messages
    ribbonXsdCheck.ts    — Microsoft's ribbon schema check (xmllint WebAssembly; warnings only)
    publishPlan.ts       — What a publish changes per location (and what it can't)
    ribbonDiffMerge.ts   — Merges your changes into the existing unmanaged layer
    dataverse/
      ribbonService.ts         — RetrieveEntityRibbon / RetrieveApplicationRibbon
      publishService.ts        — Layer merge, solution ZIP packaging, import, publish and verification
      ribbonProvenanceService.ts — managed-solution provenance from the managed ribbondiffs
      webResourceService.ts    — loadWebResources / loadWebResourceByName / loadWebResourceContent
  store/
    ribbonStore.ts       — Ribbon state, 80-entry undo/redo, mutationsSincePublish
    selectionStore.ts    — Selected location / tab / group / button
    uiStore.ts           — Modal open states, pane widths, view mode (persisted)
    sessionStore.ts      — Solutions, entities, connection, publisher prefix
    runtimeLogStore.ts   — Console tab entries
  utils/
    ruleEngine.ts        — summarizeRule(): a rule in plain English, for all 30 kinds
    monacoSetup.ts       — Monaco (XML and JavaScript only), loaded with the first editor
    idGenerator.ts       — Publisher-prefixed unique ribbon IDs
    webResourceBrowserCallback.ts — Module-level callback registry for WRB selection
    ribbonProvenance.ts  — applyProvenanceToRibbons + heuristicOrigin
    monacoCompletions.ts — $LocLabels: / $webresource: / Command= completions
  types/
    ribbon.ts            — Full domain model: RibbonButton, RuleStep (30 kinds), …
  __tests__/             — Vitest tests (`npm test`)
  __fixtures__/          — ribbon/account-full.xml, all-rule-kinds.xml, ribbondiff/…
```

---

## 🤝 Contributing

Contributions are welcome! Please use [Conventional Commits](https://www.conventionalcommits.org/)
style messages (`feat:`, `fix:`, `chore:` …).

1. Fork the repository
2. Create a feature branch: `git checkout -b feat/my-feature`
3. Commit: `git commit -m 'feat(canvas): add drag overlay'`
4. Push: `git push origin feat/my-feature`
5. Open a Pull Request → `dev`

**Branch model:**
- `dev` — working branch; all PRs target this
- `main` — protected; only release-tagged merges

---

## 📋 Roadmap

What's planned is on the [milestones](https://github.com/mohsinonxrm/pptb-mxrm-commandbar-studio/milestones). Longer-term ideas:

- [x] ~~ClassicRibbon drag migration to `@dnd-kit` with `DragOverlay` ghost~~ ✅ shipped in 0.5.0
- [ ] `QueueUpdateRibbonClientMetadata` for targeted ribbon-only publish (vs. broad `publishCustomizations`)
- [ ] Modern commands with JavaScript actions (v1.1.0, in progress: #207–#211 done; Power Fx stays out of scope)
- [ ] Import error line highlighting in Monaco
- [ ] Accessibility audit — verify full WCAG 2.1 AA compliance against spec §28
- [ ] ClassicRibbon button drag: migrate from `useDraggable` to `useSortable` for live in-place reordering animation

---

## 📄 License

Licensed under the [GNU Affero General Public License v3.0 (AGPL-3.0-only)](LICENSE). See `LICENSE` for details.

---

## 🙏 Acknowledgments

- **[Scott Durrow](https://www.develop1.net/)** — creator of [Ribbon Workbench](https://www.develop1.net/public/rwb/ribbonworkbench.aspx),
  the original community tool for Dataverse ribbon customization and the direct
  inspiration for Command Bar Studio. CBS exists to carry that work forward inside
  the Power Platform ToolBox ecosystem.
- **[Power Platform ToolBox](https://github.com/PowerPlatformToolBox/desktop-app)** — host platform providing authenticated Dataverse access
- **[Fluent UI](https://react.fluentui.dev/)** — Microsoft design system
- **[Monaco Editor](https://microsoft.github.io/monaco-editor/)** — VS Code editor component

---

Built with ❤️ for the Power Platform community
