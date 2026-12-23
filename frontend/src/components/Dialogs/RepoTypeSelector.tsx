import { cn } from "../../lib/cn";

type RepoTypeSelectorProps = {
  value: "Repo" | "Gist";
  disabled: boolean;
  onSwitch: () => void;
};

export function RepoTypeSelector({ value, disabled, onSwitch }: RepoTypeSelectorProps) {
  return (
    <div id="repo-type" role="group" aria-label="Type" className="mb-4 flex rounded-lg bg-zinc-950 p-1">
      {(["Repo", "Gist"] as const).map((type) => (
        <button
          id={`repo-type-${type.toLowerCase()}`}
          key={type}
          type="button"
          aria-pressed={value === type}
          disabled={disabled}
          onClick={type === value ? undefined : onSwitch}
          className={cn(
            "flex-1 rounded-md py-1.5 text-sm font-medium disabled:opacity-50",
            value === type ? "bg-zinc-700 text-white" : "text-zinc-400 hover:text-zinc-100",
          )}
        >
          {type}
        </button>
      ))}
    </div>
  );
}
