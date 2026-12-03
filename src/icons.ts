import * as vscode from 'vscode';

let root: vscode.Uri | undefined;

/** Called on activation so bundled logos resolve inside the installed extension. */
export function setAssetRoot(uri: vscode.Uri): void {
  root = uri;
}

/** A launcher's built-in icon: a bundled logo with theme variants, or a VS Code product icon. */
export function productIcon(icon: string): vscode.ThemeIcon | { light: vscode.Uri; dark: vscode.Uri } {
  if (icon.startsWith('logo-')) {
    if (!root) return new vscode.ThemeIcon('terminal');
    const id = icon.slice('logo-'.length);
    return {
      light: vscode.Uri.joinPath(root, 'media', 'logos', `${id}-light.svg`),
      dark: vscode.Uri.joinPath(root, 'media', 'logos', `${id}-dark.svg`),
    };
  }
  return new vscode.ThemeIcon(icon);
}
