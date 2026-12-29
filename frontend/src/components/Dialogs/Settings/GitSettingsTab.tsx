import { useEffect, useMemo, useRef, useState } from "react";
import type { GithubMethod } from "../../../../../types/git";
import {
  checkGithubAuth,
  deleteGithubToken,
  githubTokenSaved,
  openGithubUrl,
  openInTerminal,
  saveGithubToken,
  setGithubMethod,
} from "../../../lib/git-client";
import { messageOf } from "../../../lib/tree";
import { Button } from "../../Button";

const LINE_ENDINGS: { id: string; label: string }[] = [
  { id: "", label: "Keep Git's current default" },
  { id: "true", label: "Windows checkout (CRLF), commit as LF" },
  { id: "input", label: "Commit as LF, leave checkout unchanged" },
  { id: "false", label: "Leave line endings unchanged" },
];

const fieldClass =
  "w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-sky-500 disabled:opacity-50";

type GitSettingsTabProps = {
  gitAvailable: boolean;
  busy: boolean;
  method: GithubMethod;
  onMethodChange: (method: GithubMethod) => void;
  onAuthBusy: (busy: boolean) => void;
  name: string;
  email: string;
  defaultBranch: string;
  autocrlf: string;
  error: string | null;
  onNameChange: (name: string) => void;
  onEmailChange: (email: string) => void;
  onDefaultBranchChange: (branch: string) => void;
  onAutocrlfChange: (autocrlf: string) => void;
  onSubmit: () => void;
};

export function GitSettingsTab({
  gitAvailable,
  busy,
  method,
  onMethodChange,
  onAuthBusy,
  name,
  email,
  defaultBranch,
  autocrlf,
  error,
  onNameChange,
  onEmailChange,
  onDefaultBranchChange,
  onAutocrlfChange,
  onSubmit,
}: GitSettingsTabProps) {
  const lineEndings = useMemo(() => {
    if (autocrlf && !LINE_ENDINGS.some((item) => item.id === autocrlf)) {
      return [...LINE_ENDINGS, { id: autocrlf, label: autocrlf }];
    }
    return LINE_ENDINGS;
  }, [autocrlf]);

  return (
    <>
      {!gitAvailable ? (
        <p id="settings-panel-git" role="tabpanel" aria-labelledby="settings-tab-git" className="mt-4 text-sm text-amber-200">
          Install Git and make sure git is on your PATH, then restart ce-git.
        </p>
      ) : (
        <form
          id="settings-panel-git"
          role="tabpanel"
          aria-labelledby="settings-tab-git"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <GithubSignIn method={method} onMethodChange={onMethodChange} busy={busy} onAuthBusy={onAuthBusy} />

          <section id="git-commits-section" className="mt-5">
            <h3 id="git-commits-heading" className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              Commits
            </h3>
            <label id="git-name-label" htmlFor="git-name-input" className="mt-3 mb-1 block text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              Name
            </label>
            <input
              id="git-name-input"
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              autoComplete="off"
              disabled={busy}
              placeholder="Your name"
              className={fieldClass}
            />
            <label id="git-email-label" htmlFor="git-email-input" className="mt-3 mb-1 block text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              Email
            </label>
            <input
              id="git-email-input"
              value={email}
              onChange={(event) => onEmailChange(event.target.value)}
              autoComplete="off"
              disabled={busy}
              placeholder="you@example.com"
              className={fieldClass}
            />
            <p id="git-identity-hint" className="mt-1 text-xs text-zinc-500">
              Stored in your global Git config. A repository can keep its own user.name and user.email.
            </p>
          </section>

          <section id="git-defaults-section" className="mt-5">
            <h3 id="git-defaults-heading" className="text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              Defaults
            </h3>
            <label id="git-branch-label" htmlFor="git-branch-input" className="mt-3 mb-1 block text-xs font-semibold tracking-wide text-zinc-500 uppercase">
              Default branch
            </label>
            <input
              id="git-branch-input"
              value={defaultBranch}
              onChange={(event) => onDefaultBranchChange(event.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              placeholder="main"
              className={fieldClass}
            />
            <p id="git-branch-hint" className="mt-1 text-xs text-zinc-500">
              Used when Git creates a repository. Leave this blank to keep Git's default. Pull still follows each
              repository's own default branch.
            </p>
            <label
              id="git-line-ending-label"
              htmlFor="git-line-ending-select"
              className="mt-3 mb-1 block text-xs font-semibold tracking-wide text-zinc-500 uppercase"
            >
              Line endings
            </label>
            <select
              id="git-line-ending-select"
              value={autocrlf}
              onChange={(event) => onAutocrlfChange(event.target.value)}
              disabled={busy}
              className={fieldClass}
            >
              {lineEndings.map((item) => (
                <option id={`git-line-ending-${item.id || "default"}`} key={item.id || "default"} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <p id="git-line-ending-hint" className="mt-1 text-xs text-zinc-500">
              Stored in your global Git config as core.autocrlf.
            </p>
          </section>
        </form>
      )}
      {error ? (
        <p id="git-settings-error" className="mt-3 text-sm text-red-400" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

function GithubSignIn({
  method,
  onMethodChange,
  busy,
  onAuthBusy,
}: Pick<GitSettingsTabProps, "method" | "onMethodChange" | "busy" | "onAuthBusy">) {
  const [token, setToken] = useState("");
  const [saved, setSaved] = useState<boolean | null>(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");
  const [pending, setPending] = useState("");
  const working = useRef(false);

  useEffect(() => {
    if (method !== "token") return;
    let current = true;
    setSaved(null);
    void githubTokenSaved().then(
      (exists) => { if (current) setSaved(exists); },
      (error) => { if (current) setProblem(messageOf(error)); },
    );
    return () => { current = false; };
  }, [method]);

  const run = async (label: string, work: () => Promise<string>) => {
    if (busy || working.current) return;
    working.current = true;
    onAuthBusy(true);
    setPending(label);
    setProblem("");
    setNotice("");
    try {
      setNotice(await work());
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setPending("");
      onAuthBusy(false);
      working.current = false;
    }
  };

  const choose = (next: GithubMethod) => {
    if (next === method) return;
    setToken("");
    void run("Switching…", async () => {
      await setGithubMethod(next);
      onMethodChange(next);
      return "";
    });
  };

  const save = () => {
    if (!token.trim()) return;
    void run("Checking token…", async () => {
      const value = token.trim();
      setToken("");
      const login = await saveGithubToken(value);
      setSaved(true);
      return `Token saved for ${login}.`;
    });
  };

  const check = () => void run("Checking GitHub…", async () => {
    const login = await checkGithubAuth();
    return `Connected to GitHub as ${login}.`;
  });

  return (
    <fieldset id="git-account-section" className="mt-4" disabled={busy}>
      <legend id="git-account-heading" className="text-xs font-semibold tracking-wide text-zinc-400 uppercase">
        GitHub authentication
      </legend>
      <p id="git-auth-scope" className="mt-1 text-xs leading-5 text-zinc-400">
        Changes apply immediately on this device to GitHub features and HTTPS remotes. SSH keeps using your keys.
      </p>
      <div id="git-auth-method" className="mt-3 flex flex-wrap gap-2">
        {(["cli", "token"] as const).map((option) => (
          <label
            key={option}
            className={`flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm ${method === option
              ? "border-sky-500 bg-sky-950 text-sky-100"
              : "border-zinc-700 bg-zinc-950 text-zinc-300"}`}
          >
            <input
              id={`git-auth-${option}`}
              type="radio"
              name="github-auth"
              value={option}
              checked={method === option}
              onChange={() => choose(option)}
              className="accent-sky-500"
            />
            {option === "cli" ? "GitHub CLI" : "Fine-grained personal access token"}
          </label>
        ))}
      </div>
      {method === "cli" ? (
        <>
          <p id="git-cli-hint" className="mt-3 text-sm leading-5 text-zinc-300">
            Use your active github.com account from GitHub CLI. Only credentials in the OS credential store are accepted.
            After signing in, check the connection here.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button id="git-cli-login" variant="primary" onClick={() => void run("Opening terminal…", async () => {
              await openInTerminal(".", "gh auth login");
              return "Finish gh auth login for GitHub.com in the terminal.";
            })}>
              Sign in with GitHub CLI
            </Button>
            <Button id="git-cli-check" onClick={check}>Check connection</Button>
          </div>
        </>
      ) : (
        <>
          <div className="mt-3 mb-1 flex items-center justify-between gap-2 text-sm">
            <label htmlFor="git-token" className="text-zinc-300">
              {saved ? "Replacement token" : "Personal access token"}
            </label>
            <Button id="git-token-create" variant="link" onClick={() => void run("Opening GitHub…", async () => {
              await openGithubUrl("https://github.com/settings/personal-access-tokens/new");
              return "";
            })}>
              Create token on GitHub
            </Button>
          </div>
          <input
            id="git-token"
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            value={token}
            onChange={(event) => setToken(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                save();
              }
            }}
            aria-describedby="git-token-hint"
            placeholder={saved ? "Token saved on this device" : "github_pat_…"}
            className={fieldClass}
          />
          <p id="git-token-hint" className="mt-1 text-xs leading-5 text-zinc-400">
            Stored in your OS credential manager. Grant Contents read access to pull and write access to push.
            Switching methods keeps the saved token.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button id="git-token-save" variant="primary" onClick={save} disabled={!token.trim() || saved === null}>
              {saved ? "Verify and replace" : "Verify and save"}
            </Button>
            {saved && (
              <>
                <Button id="git-token-check" onClick={check} disabled={!!token}>Check connection</Button>
                <Button id="git-token-remove" variant="ghost" onClick={() => void run("Removing token…", async () => {
                  await deleteGithubToken();
                  setToken("");
                  setSaved(false);
                  return "Token removed from this device.";
                })}>
                  Remove token
                </Button>
              </>
            )}
          </div>
        </>
      )}
      {problem && <p id="git-auth-error" role="alert" className="mt-2 text-sm text-red-400">{problem}</p>}
      {(pending || notice) && <p id="git-auth-status" role="status" className="mt-2 text-sm text-zinc-300">{pending || notice}</p>}
    </fieldset>
  );
}
