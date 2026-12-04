'use strict';

const { Menu, MenuItem, clipboard } = require('electron');

/**
 * Build a professional, dynamic context menu based on click parameters.
 * @param {Object} params - The params object from web-contents context-menu event
 * @param {Electron.WebContents} webContents - The webContents that triggered the event
 * @returns {Electron.Menu}
 */
function buildContextMenu(params, webContents) {
  const template = [];

  // 1. LINK OPTIONS
  if (params.linkURL) {
    template.push({
      label: 'Open Link in New Tab',
      click: () => webContents.send('tab:new', params.linkURL)
    });
    template.push({
      label: 'Copy Link Address',
      click: () => clipboard.writeText(params.linkURL)
    });
    template.push({ type: 'separator' });
  }

  // 2. IMAGE OPTIONS
  if (params.hasImageContents || params.srcURL) {
    template.push({
      label: 'Save Image As...',
      click: () => webContents.downloadURL(params.srcURL)
    });
    template.push({
      label: 'Copy Image URL',
      click: () => clipboard.writeText(params.srcURL)
    });
    template.push({ type: 'separator' });
  }

  // 3. EDITABLE / SELECTION OPTIONS
  if (params.isEditable) {
    template.push({ role: 'undo' });
    template.push({ role: 'redo' });
    template.push({ type: 'separator' });
    template.push({ role: 'cut' });
    template.push({ role: 'copy' });
    template.push({ role: 'paste' });
    template.push({ role: 'selectAll' });
    template.push({ type: 'separator' });
  } else if (params.selectionText) {
    template.push({ role: 'copy' });
    template.push({ type: 'separator' });
  }

  // 4. NAVIGATION & GENERAL
  template.push({
    label: 'Reload',
    accelerator: 'CmdOrCtrl+R',
    click: () => webContents.reload()
  });

  template.push({ type: 'separator' });

  template.push({
    label: 'Inspect Element',
    click: () => webContents.inspectElement(params.x, params.y)
  });

  return Menu.buildFromTemplate(template);
}

module.exports = { buildContextMenu };
