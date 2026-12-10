import type { LaunchProgram } from "../../../types/git";
import { listLaunchPrograms } from "./git-client";
import { OPEN_IN_PATH_TOKEN } from "./editors";

let cached: LaunchProgram[] | null = null;
let pending: Promise<LaunchProgram[]> | null = null;

export function peekLaunchPrograms() {
  return cached;
}

export function loadLaunchPrograms() {
  if (cached) {
    return Promise.resolve(cached);
  }
  if (!pending) {
    pending = listLaunchPrograms()
      .then((programs) => {
        cached = programs;
        return programs;
      })
      .finally(() => {
        pending = null;
      });
  }
  return pending;
}

/** Matches the Rust `program_command` / `open_app_command` helpers. */
export function programOpenCommand(path: string) {
  const trimmed = path.trim();
  const app = macAppPath(trimmed);
  if (app) {
    return `open -a ${quoteArg(app)} ${OPEN_IN_PATH_TOKEN}`;
  }
  return `${quoteArg(trimmed)} ${OPEN_IN_PATH_TOKEN}`;
}

export function commandProgram(command: string) {
  const trimmed = command.trim();
  if (!trimmed) {
    return "";
  }
  if (trimmed.startsWith('"')) {
    const end = trimmed.indexOf('"', 1);
    return end > 1 ? trimmed.slice(1, end) : "";
  }
  return trimmed.split(/\s+/u)[0] ?? "";
}

export function fileStem(path: string) {
  const app = macAppPath(path);
  const source = app || path;
  const name = source.replaceAll("\\", "/").split("/").pop() ?? source;
  const stem = name.replace(/\.app$/iu, "").replace(/\.(exe|bat|cmd|com)$/iu, "");
  return stem || name;
}

export function parentFolderName(path: string) {
  const parts = path.replaceAll("\\", "/").split("/").filter((part) => part.length > 0);
  parts.pop();
  return parts.pop() ?? "";
}

export type LaunchCommandView = {
  plain: boolean;
  name: string;
  icon: string;
};

export function describeLaunchCommand(
  command: string,
  programs: readonly LaunchProgram[],
  fetchedIcon = "",
): LaunchCommandView {
  const trimmed = command.trim();
  const exact = programs.find((program) => program.command.trim() === trimmed);
  if (exact) {
    return { plain: true, name: exact.name, icon: exact.icon || fetchedIcon };
  }
  const app = launchedApp(trimmed);
  if (app) {
    const known = programs.find((program) => pathsEqual(program.path, app));
    return { plain: true, name: known?.name || fileStem(app), icon: known?.icon || fetchedIcon };
  }
  const exe = commandProgram(trimmed);
  const plain = exe.length > 0 && trimmed === programOpenCommand(exe);
  const known = programs.find((program) => pathsEqual(program.path, exe));
  if (!plain) {
    return { plain: false, name: trimmed, icon: known?.icon || fetchedIcon };
  }
  return { plain: true, name: known?.name || fileStem(exe), icon: known?.icon || fetchedIcon };
}

export function programDialogFilters() {
  const agent = navigator.userAgent;
  if (agent.includes("Windows")) {
    return [{ name: "Programs", extensions: ["exe", "bat", "cmd"] }];
  }
  if (agent.includes("Mac OS")) {
    return [{ name: "Applications", extensions: ["app"] }];
  }
  return undefined;
}

function quoteArg(value: string) {
  if (/[ \t"]/u.test(value)) {
    return `"${value.replaceAll('"', "")}"`;
  }
  return value;
}

function macAppPath(path: string) {
  const normalized = path.replaceAll("\\", "/");
  const lower = normalized.toLowerCase();
  if (lower.endsWith(".app")) {
    return normalized;
  }
  const marker = lower.indexOf(".app/");
  if (marker >= 0) {
    return normalized.slice(0, marker + 4);
  }
  return "";
}

function launchedApp(command: string) {
  const prefix = "open -a ";
  const suffix = ` ${OPEN_IN_PATH_TOKEN}`;
  if (!command.startsWith(prefix) || !command.endsWith(suffix)) {
    return "";
  }
  let middle = command.slice(prefix.length, command.length - suffix.length).trim();
  if (middle.startsWith('"') && middle.endsWith('"')) {
    middle = middle.slice(1, -1);
  }
  return middle;
}

function pathsEqual(left: string, right: string) {
  const normalize = (value: string) => {
    const slash = value.replaceAll("\\", "/").replace(/\/+$/u, "");
    return navigator.userAgent.includes("Windows") ? slash.toLowerCase() : slash;
  };
  return normalize(left) === normalize(right);
}
