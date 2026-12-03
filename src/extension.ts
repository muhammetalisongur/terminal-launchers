import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext) {
  for (const [id, name] of [['claude', 'Claude'], ['codex', 'Codex'], ['terminal', 'Terminal']]) {
    context.subscriptions.push(vscode.commands.registerCommand('terminalLaunchers.' + id, () => {
      if (!vscode.workspace.isTrusted) return;
      const uri = vscode.window.activeTextEditor?.document.uri;
      const folder = (uri && vscode.workspace.getWorkspaceFolder(uri)) || vscode.workspace.workspaceFolders?.[0];
      const terminal = vscode.window.createTerminal({
        name, cwd: folder?.uri, location: { viewColumn: vscode.ViewColumn.Beside }
      });
      terminal.show();
      if (id !== 'terminal') terminal.sendText(id);
    }));
  }
}
