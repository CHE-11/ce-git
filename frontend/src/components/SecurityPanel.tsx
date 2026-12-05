import { Check, Copy, Eye, X } from "lucide-react";
import { useState } from "react";
import { securityScriptText } from "../lib/git-client";
import { messageOf } from "../lib/tree";
import { Button } from "./Button";
import { Dialog } from "./Dialogs/Dialog";
import { SECURITY_GROUPS, SECURITY_SCRIPTS, type SecurityScript } from "../lib/security-scripts";

type SecurityPanelProps = {
  repoPath: string | null;
  ready: boolean;
  onClose: () => void;
  onRunScript: (path: string, scriptId: string) => void;
  onError: (message: string) => void;
};

export function SecurityPanel({ repoPath, ready, onClose, onRunScript, onError }: SecurityPanelProps) {
  const disabled = repoPath === null || !ready;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [view, setView] = useState<{ id: string; label: string; text: string } | null>(null);
  const copyScript = (scriptId: string) => {
    void securityScriptText(scriptId)
      .then((command) => navigator.clipboard.writeText(command))
      .then(() => {
        setCopiedId(scriptId);
        window.setTimeout(() => {
          setCopiedId((current) => (current === scriptId ? null : current));
        }, 1500);
      })
      .catch((caught: unknown) => onError(messageOf(caught)));
  };
  const viewScript = (script: SecurityScript) => {
    void securityScriptText(script.id)
      .then((text) => setView({ id: script.id, label: script.label, text }))
      .catch((caught: unknown) => onError(messageOf(caught)));
  };

  return (
    <aside id="security-panel" className="flex h-full min-h-0 w-72 shrink-0 flex-col border-l border-zinc-800 bg-zinc-950">
      <header id="security-panel-header" className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2">
        <h2 id="security-panel-title" className="text-sm font-semibold text-zinc-100">
          Security
        </h2>
        <Button
          id="security-panel-close"
          variant="ghost"
          size="sm"
          className="size-7 px-0"
          aria-label="Back to the repository"
          title="Back to the repository"
          onClick={onClose}
        >
          <X id="security-panel-close-icon" className="size-3.5" />
        </Button>
      </header>
      <p id="security-panel-repo" className="truncate border-b border-zinc-800 px-3 py-2 text-xs text-zinc-500" title={repoPath ?? undefined}>
        {repoPath ?? "No repository selected"}
      </p>
      <div id="security-panel-actions" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 py-3">
        {SECURITY_GROUPS.map((group) => (
          <section id={`security-group-${group.toLowerCase()}`} key={group} className="flex flex-col gap-1">
            <h3 id={`security-group-${group.toLowerCase()}-label`} className="px-1 text-[10px] font-semibold tracking-wide text-zinc-500 uppercase">
              {group}
            </h3>
            {SECURITY_SCRIPTS.filter((script) => script.group === group).map((script) => (
              <div id={`security-script-row-${script.id}`} key={script.id} className="flex items-center gap-0.5">
                <Button
                  id={`security-script-${script.id}`}
                  variant="ghost"
                  size="sm"
                  className="h-auto min-w-0 flex-1 justify-start px-2 py-1.5 text-left whitespace-normal"
                  disabled={disabled}
                  title={!repoPath ? "Select a repository first" : !ready ? "Opening the terminal" : `Run ${script.label} in this repository`}
                  onClick={() => {
                    if (repoPath) {
                      onRunScript(repoPath, script.id);
                    }
                  }}
                >
                  <span id={`security-script-${script.id}-label`}>{script.label}</span>
                </Button>
                <Button
                  id={`security-script-${script.id}-view`}
                  variant="ghost"
                  size="sm"
                  className="size-7 shrink-0 px-0"
                  aria-label={`View ${script.label}`}
                  title={`View ${script.label}`}
                  onClick={() => viewScript(script)}
                >
                  <Eye id={`security-script-${script.id}-view-icon`} className="size-3.5" />
                </Button>
                <Button
                  id={`security-script-${script.id}-copy`}
                  variant="ghost"
                  size="sm"
                  className="size-7 shrink-0 px-0"
                  aria-label={copiedId === script.id ? `Copied ${script.label}` : `Copy ${script.label}`}
                  title={copiedId === script.id ? "Copied" : `Copy ${script.label}`}
                  onClick={() => copyScript(script.id)}
                >
                  {copiedId === script.id ? (
                    <Check id={`security-script-${script.id}-copy-icon`} className="size-3.5 text-emerald-300" />
                  ) : (
                    <Copy id={`security-script-${script.id}-copy-icon`} className="size-3.5" />
                  )}
                </Button>
              </div>
            ))}
          </section>
        ))}
      </div>
      <Dialog
        id="security-script-dialog"
        title={view?.label ?? "Script"}
        open={view !== null}
        onClose={() => setView(null)}
        panelClassName="max-w-3xl"
        headerActions={
          <Button id="security-script-dialog-close" variant="ghost" size="sm" className="size-7 px-0" aria-label="Close script" title="Close" onClick={() => setView(null)}>
            <X id="security-script-dialog-close-icon" className="size-3.5" />
          </Button>
        }
      >
        <pre id="security-script-dialog-text" className="font-mono text-xs leading-5 whitespace-pre text-zinc-200">
          {view?.text}
        </pre>
      </Dialog>
    </aside>
  );
}
