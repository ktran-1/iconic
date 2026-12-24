import { WorkspaceLeaf } from 'obsidian';
import IconicPlugin, { FileItem } from 'src/IconicPlugin.js';
import IconManager from 'src/managers/IconManager.js';
import IconPicker from 'src/dialogs/IconPicker.js';

/**
 * View type registered by tgrosinger/recent-files-obsidian.
 */
const RECENT_FILES_VIEW_TYPE = 'recent-files';

/**
 * Handles icons in the "Recent Files" pane from the community plugin
 * tgrosinger/recent-files-obsidian. Not an officially supported integration —
 * this manager reverse-engineers that plugin's DOM structure, so it may break
 * on updates to either plugin.
 */
export default class RecentFilesIconManager extends IconManager {
	/**
	 * Tracks every Recent Files pane currently open, in case there's more than one.
	 */
	private readonly containerEls = new Set<HTMLElement>();

	constructor(plugin: IconicPlugin) {
		super(plugin);
		this.plugin.registerEvent(this.app.workspace.on('layout-change', () => {
			this.app.workspace.iterateAllLeaves(leaf => this.manageLeaf(leaf));
		}));
		this.app.workspace.iterateAllLeaves(leaf => this.manageLeaf(leaf));
	}

	/**
	 * Start managing the given leaf if it's a Recent Files pane.
	 */
	private manageLeaf(leaf: WorkspaceLeaf): void {
		if (leaf.getViewState().type !== RECENT_FILES_VIEW_TYPE) return;

		const containerEl = leaf.view.containerEl.find(':scope > .view-content');
		if (!containerEl || this.containerEls.has(containerEl)) return;

		this.containerEls.add(containerEl);

		// The Recent Files view replaces its entire child tree on every redraw
		// (active file changes, file open/close, list edits), so watch for any
		// childList mutation rather than trying to track individual items.
		this.setMutationsObserver(containerEl, {
			subtree: true,
			childList: true,
		}, mutations => {
			for (const mutation of mutations) {
				for (const addedNode of mutation.addedNodes) {
					if (addedNode.instanceOf(HTMLElement)) {
						this.refreshIcons();
						return;
					}
				}
			}
		});

		this.refreshIcons();
	}

	/**
	 * @override
	 * Refresh icons in all tracked Recent Files panes.
	 */
	refreshIcons(unloading?: boolean): void {
		for (const containerEl of this.containerEls) {
			// Drop any pane that's since been closed/detached
			if (!activeDocument.contains(containerEl)) {
				this.stopMutationObserver(containerEl);
				this.containerEls.delete(containerEl);
				continue;
			}
			const itemEls = containerEl.findAll(':scope .recent-files-file');
			this.refreshItemIcons(itemEls, unloading);
		}
	}

	/**
	 * Refresh icons for a set of Recent Files item elements.
	 */
	private refreshItemIcons(itemEls: HTMLElement[], unloading?: boolean): void {
		for (const itemEl of itemEls) {
			// recent-files-obsidian doesn't expose a data-path attribute, but it
			// does set the vault path as this item's tooltip via setTooltip(),
			// which Obsidian implements as an aria-label attribute.
			const fileId = itemEl.getAttribute('aria-label');
			if (!fileId) continue;

			const selfEl = itemEl.find(':scope > .tree-item-self');
			if (!selfEl) continue;

			const file: FileItem = this.plugin.getFileItem(fileId, unloading);
			const rule = this.plugin.ruleManager?.checkRuling('file', fileId, unloading) ?? file;

			itemEl.addClass('iconic-item');

			// Ensure icon element exists and sits before the filename
			let iconEl = selfEl.find(':scope > .tree-item-icon') ?? selfEl.createDiv({ cls: 'tree-item-icon' });
			const innerEl = selfEl.find(':scope > .tree-item-inner');
			if (innerEl && iconEl !== innerEl.previousElementSibling) {
				innerEl.insertAdjacentElement('beforebegin', iconEl);
			}

			if (this.plugin.isSettingEnabled('clickableIcons')) {
				this.refreshIcon(rule, iconEl, event => {
					IconPicker.openSingle(this.plugin, file, (newIcon, newColor) => {
						this.plugin.saveFileIcon(file, newIcon, newColor);
						this.plugin.refreshManagers('file', 'folder');
					});
					event.stopPropagation();
				});
			} else {
				this.refreshIcon(rule, iconEl);
			}
		}
	}

	/**
	 * @override
	 * Strip icons back out on unload/disable.
	 */
	unload(): void {
		this.refreshIcons(true);
	}
}
