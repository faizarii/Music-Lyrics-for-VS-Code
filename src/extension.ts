import * as vscode from 'vscode';
import { LYRICS_VIEW_ID, LyricsViewProvider } from './webview/lyricsViewProvider';

export function activate(context: vscode.ExtensionContext): void {
  const provider = new LyricsViewProvider();

  context.subscriptions.push(
    provider,
    vscode.window.registerWebviewViewProvider(LYRICS_VIEW_ID, provider, {
      webviewOptions: {
        retainContextWhenHidden: true
      }
    }),
    vscode.commands.registerCommand('vscodeLyrics.refresh', async () => {
      await provider.refresh(true);
    }),
    vscode.commands.registerCommand('vscodeLyrics.configureCiderToken', async () => {
      const current = vscode.workspace
        .getConfiguration('vscodeLyrics')
        .get<string>('ciderToken', '');

      const token = await vscode.window.showInputBox({
        title: 'Cider API Token',
        prompt:
          'Paste your Cider token from Cider → Settings → Connectivity → Manage External Application Access (leave empty if tokens are not required).',
        value: current,
        password: true,
        ignoreFocusOut: true
      });

      if (token === undefined) {
        return;
      }

      await vscode.workspace
        .getConfiguration('vscodeLyrics')
        .update('ciderToken', token.trim(), vscode.ConfigurationTarget.Global);

      await provider.refresh(true);
    }),
    vscode.commands.registerCommand('vscodeLyrics.openSettings', async () => {
      await vscode.commands.executeCommand('workbench.action.openSettings', '@ext:faizarii.vscode-lyrics');
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration('vscodeLyrics')) {
        provider.onConfigChanged();
      }
    })
  );
}

export function deactivate(): void {
  // Handled via context.subscriptions disposal
}
