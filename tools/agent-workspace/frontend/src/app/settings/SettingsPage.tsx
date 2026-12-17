import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Bot,
  FolderGit2,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  useCreateRepositoryMutation,
  useDeleteRepositoryMutation,
  useRepositoriesQuery,
  useSettingsQuery,
  useUpdateRepositoryMutation,
  useUpdateSettingsMutation,
} from '@/features/tasks/useBoardStore';
import type {
  CreateRepositoryRequest,
  RepositoryDto,
} from '@/types/workspace';

interface RepoDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  repository: RepositoryDto | null;
  isSubmitting: boolean;
  onSave: (payload: CreateRepositoryRequest, id?: string) => Promise<void>;
}

function RepositoryDialog({
  open,
  onOpenChange,
  repository,
  isSubmitting,
  onSave,
}: RepoDialogProps) {
  const [name, setName] = React.useState('');
  const [localPath, setLocalPath] = React.useState('');
  const [cloneUrl, setCloneUrl] = React.useState('');
  const [defaultBranch, setDefaultBranch] = React.useState('main');
  const [credentialRef, setCredentialRef] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    if (repository) {
      setName(repository.name);
      setLocalPath(repository.localPath ?? '');
      setCloneUrl(repository.cloneUrl ?? '');
      setDefaultBranch(repository.defaultBranch);
      setCredentialRef(repository.credentialRef ?? '');
    } else {
      setName('');
      setLocalPath('');
      setCloneUrl('');
      setDefaultBranch('main');
      setCredentialRef('');
    }
    setError(null);
  }, [open, repository]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Repository name is required.');
      return;
    }
    if (!defaultBranch.trim()) {
      setError('Default branch is required.');
      return;
    }
    if (!localPath.trim() && !cloneUrl.trim()) {
      setError('Provide either a local path or a clone URL.');
      return;
    }
    setError(null);
    try {
      await onSave(
        {
          name: name.trim(),
          localPath: localPath.trim() || undefined,
          cloneUrl: cloneUrl.trim() || undefined,
          defaultBranch: defaultBranch.trim(),
          credentialRef: credentialRef.trim() || undefined,
        },
        repository?.id
      );
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save repository.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onClose={() => onOpenChange(false)}>
        <DialogHeader>
          <DialogTitle>
            {repository ? `Edit ${repository.name}` : 'Add Repository'}
          </DialogTitle>
          <DialogDescription>
            Configure a Git repository for isolated agent worktrees.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="space-y-1.5">
            <label htmlFor="repo-name" className="text-xs font-medium text-zinc-300">
              Repository Name <span className="text-red-400">*</span>
            </label>
            <Input
              id="repo-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. agent-workspace"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="repo-local-path" className="text-xs font-medium text-zinc-300">
              Local Path (inside /workspaces or host)
            </label>
            <Input
              id="repo-local-path"
              value={localPath}
              onChange={(e) => setLocalPath(e.target.value)}
              placeholder="/workspaces/repos/my-service"
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="repo-clone-url" className="text-xs font-medium text-zinc-300">
              Clone URL
            </label>
            <Input
              id="repo-clone-url"
              value={cloneUrl}
              onChange={(e) => setCloneUrl(e.target.value)}
              placeholder="https://github.com/org/repo.git"
              className="font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="repo-branch" className="text-xs font-medium text-zinc-300">
                Default Branch <span className="text-red-400">*</span>
              </label>
              <Input
                id="repo-branch"
                value={defaultBranch}
                onChange={(e) => setDefaultBranch(e.target.value)}
                placeholder="main"
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="repo-cred" className="text-xs font-medium text-zinc-300">
                Credential Ref (optional)
              </label>
              <Input
                id="repo-cred"
                value={credentialRef}
                onChange={(e) => setCredentialRef(e.target.value)}
                placeholder="github-pat-ref"
                className="font-mono text-xs"
              />
            </div>
          </div>

          {error && (
            <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </p>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : repository ? 'Save Changes' : 'Add Repository'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function SettingsPage() {
  const [activeTab, setActiveTab] = React.useState('repositories');

  const repositoriesQuery = useRepositoriesQuery();
  const settingsQuery = useSettingsQuery();

  const createRepoMutation = useCreateRepositoryMutation();
  const updateRepoMutation = useUpdateRepositoryMutation();
  const deleteRepoMutation = useDeleteRepositoryMutation();
  const updateSettingsMutation = useUpdateSettingsMutation();

  const [repoDialogOpen, setRepoDialogOpen] = React.useState(false);
  const [editingRepo, setEditingRepo] = React.useState<RepositoryDto | null>(null);

  // Runtime Settings Form State
  const [defaultRepositoryId, setDefaultRepositoryId] = React.useState('');
  const [defaultProvider, setDefaultProvider] = React.useState('ANTIGRAVITY');
  const [cliExecutable, setCliExecutable] = React.useState('agy');
  const [cliArgsText, setCliArgsText] = React.useState('acp --stdio');
  const [workspaceRoot, setWorkspaceRoot] = React.useState('/workspaces');
  const [maxConcurrentSessions, setMaxConcurrentSessions] = React.useState(3);
  const [autoStartOnInProgress, setAutoStartOnInProgress] = React.useState(false);

  // Write-only Secrets state
  const [newSecretKey, setNewSecretKey] = React.useState('');
  const [newSecretValue, setNewSecretValue] = React.useState('');
  const [pendingSecretUpdates, setPendingSecretUpdates] = React.useState<
    Record<string, string>
  >({});
  const [pendingSecretRemovals, setPendingSecretRemovals] = React.useState<string[]>([]);

  React.useEffect(() => {
    const s = settingsQuery.data;
    if (!s) return;
    setDefaultRepositoryId(s.defaultRepositoryId ?? '');
    setDefaultProvider(s.defaultProvider || 'ANTIGRAVITY');
    setCliExecutable(s.cliExecutable || 'agy');
    setCliArgsText((s.cliArgs ?? []).join(' '));
    setWorkspaceRoot(s.workspaceRoot || '/workspaces');
    setMaxConcurrentSessions(s.maxConcurrentSessions || 3);
    setAutoStartOnInProgress(Boolean(s.autoStartOnInProgress));
  }, [settingsQuery.data]);

  const repositories = repositoriesQuery.data ?? [];
  const storedSecretNames = settingsQuery.data?.secretEnvNames ?? [];

  const visibleSecretNames = React.useMemo(() => {
    const set = new Set(storedSecretNames);
    for (const removed of pendingSecretRemovals) {
      set.delete(removed);
    }
    for (const added of Object.keys(pendingSecretUpdates)) {
      set.add(added);
    }
    return Array.from(set).sort();
  }, [storedSecretNames, pendingSecretRemovals, pendingSecretUpdates]);

  const handleStageSecret = () => {
    const key = newSecretKey.trim().toUpperCase();
    const val = newSecretValue;
    if (!key || !val) {
      toast.error('Provide both an environment variable name and a secret value.');
      return;
    }
    setPendingSecretUpdates((prev) => ({ ...prev, [key]: val }));
    setPendingSecretRemovals((prev) => prev.filter((k) => k !== key));
    setNewSecretKey('');
    setNewSecretValue('');
  };

  const handleRemoveSecret = (key: string) => {
    setPendingSecretUpdates((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    if (storedSecretNames.includes(key)) {
      setPendingSecretRemovals((prev) =>
        prev.includes(key) ? prev : [...prev, key]
      );
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const cliArgs = cliArgsText
      .split(/\s+/)
      .map((arg) => arg.trim())
      .filter(Boolean);

    try {
      await updateSettingsMutation.mutateAsync({
        defaultRepositoryId: defaultRepositoryId || null,
        defaultProvider: defaultProvider.trim(),
        cliExecutable: cliExecutable.trim(),
        cliArgs,
        workspaceRoot: workspaceRoot.trim(),
        maxConcurrentSessions: Number(maxConcurrentSessions),
        autoStartOnInProgress,
        secretEnvValues:
          Object.keys(pendingSecretUpdates).length > 0
            ? pendingSecretUpdates
            : undefined,
        removeSecretEnvNames:
          pendingSecretRemovals.length > 0 ? pendingSecretRemovals : undefined,
      });
      setPendingSecretUpdates({});
      setPendingSecretRemovals([]);
      toast.success('Workspace settings saved.');
    } catch (err) {
      toast.error('Failed to save settings', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-950/95 px-6 py-3.5">
        <div className="flex items-center gap-3">
          <Link to="/">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back to Board
            </Button>
          </Link>
          <div className="h-5 w-px bg-zinc-800" />
          <div>
            <h1 className="text-sm font-semibold text-zinc-100">
              Workspace Settings
            </h1>
            <p className="text-[11px] text-zinc-400">
              Repositories, Agent Runtime &amp; Write-Only Secrets
            </p>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-6">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList>
            <TabsTrigger value="repositories">
              <span className="inline-flex items-center gap-1.5">
                <FolderGit2 className="h-3.5 w-3.5" />
                Repositories ({repositories.length})
              </span>
            </TabsTrigger>
            <TabsTrigger value="runtime">
              <span className="inline-flex items-center gap-1.5">
                <Bot className="h-3.5 w-3.5" />
                Agent &amp; Runtime
              </span>
            </TabsTrigger>
          </TabsList>

          {/* Section 1: Repositories */}
          <TabsContent value="repositories">
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-5">
              <div className="mb-4 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-100">
                    Configured Repositories
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Each agent session runs in an isolated Git worktree branched from the repository&apos;s default branch.
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    setEditingRepo(null);
                    setRepoDialogOpen(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Repository
                </Button>
              </div>

              {repositoriesQuery.isLoading ? (
                <div className="flex items-center gap-2 py-8 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading repositories…
                </div>
              ) : repositories.length === 0 ? (
                <div className="rounded-lg border border-dashed border-zinc-800 py-10 text-center text-xs text-zinc-500">
                  No repositories configured yet. Add a repository to start launching isolated agent worktrees.
                </div>
              ) : (
                <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-zinc-950/60">
                  {repositories.map((repo) => (
                    <div
                      key={repo.id}
                      className="flex items-center justify-between gap-4 p-3.5"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-medium text-zinc-100">
                            {repo.name}
                          </span>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {repo.defaultBranch}
                          </Badge>
                          {settingsQuery.data?.defaultRepositoryId === repo.id && (
                            <Badge variant="default" className="text-[10px]">
                              Default
                            </Badge>
                          )}
                        </div>
                        <p className="truncate font-mono text-xs text-zinc-400">
                          {repo.localPath || repo.cloneUrl}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${repo.name}`}
                          onClick={() => {
                            setEditingRepo(repo);
                            setRepoDialogOpen(true);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${repo.name}`}
                          onClick={async () => {
                            try {
                              await deleteRepoMutation.mutateAsync(repo.id);
                              toast.success(`Deleted repository ${repo.name}`);
                            } catch (err) {
                              toast.error('Failed to delete repository', {
                                description:
                                  err instanceof Error ? err.message : 'Unknown error',
                              });
                            }
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-400" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </TabsContent>

          {/* Section 2: Agent & Workspace Runtime */}
          <TabsContent value="runtime">
            <form
              onSubmit={handleSaveSettings}
              className="space-y-6 rounded-xl border border-zinc-800 bg-zinc-900/50 p-5"
            >
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Agent &amp; Workspace Runtime
                </h2>
                <p className="text-xs text-zinc-400">
                  Default coding agent provider, CLI invocation arguments, and worktree concurrency limits.
                </p>
              </div>

              {settingsQuery.isLoading ? (
                <div className="flex items-center gap-2 py-6 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading settings…
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="default-provider"
                        className="text-xs font-medium text-zinc-300"
                      >
                        Default Agent Provider
                      </label>
                      <Select
                        id="default-provider"
                        value={defaultProvider}
                        onChange={(e) => setDefaultProvider(e.target.value)}
                      >
                        <option value="ANTIGRAVITY">Antigravity (ACP)</option>
                        <option value="MOCK">Mock Agent (Dev / CI)</option>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="default-repo"
                        className="text-xs font-medium text-zinc-300"
                      >
                        Default Repository
                      </label>
                      <Select
                        id="default-repo"
                        value={defaultRepositoryId}
                        onChange={(e) => setDefaultRepositoryId(e.target.value)}
                      >
                        <option value="">None</option>
                        {repositories.map((repo) => (
                          <option key={repo.id} value={repo.id}>
                            {repo.name}
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="cli-executable"
                        className="text-xs font-medium text-zinc-300"
                      >
                        CLI Executable
                      </label>
                      <Input
                        id="cli-executable"
                        value={cliExecutable}
                        onChange={(e) => setCliExecutable(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="cli-args"
                        className="text-xs font-medium text-zinc-300"
                      >
                        CLI Arguments
                      </label>
                      <Input
                        id="cli-args"
                        value={cliArgsText}
                        onChange={(e) => setCliArgsText(e.target.value)}
                        placeholder="acp --stdio"
                        className="font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="workspace-root"
                        className="text-xs font-medium text-zinc-300"
                      >
                        Workspace Root Directory
                      </label>
                      <Input
                        id="workspace-root"
                        value={workspaceRoot}
                        onChange={(e) => setWorkspaceRoot(e.target.value)}
                        className="font-mono text-xs"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="max-sessions"
                        className="text-xs font-medium text-zinc-300"
                      >
                        Max Concurrent Sessions (1–20)
                      </label>
                      <Input
                        id="max-sessions"
                        type="number"
                        min={1}
                        max={20}
                        value={maxConcurrentSessions}
                        onChange={(e) =>
                          setMaxConcurrentSessions(Number(e.target.value))
                        }
                      />
                    </div>
                  </div>

                  {/* Auto-start toggle */}
                  <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950/60 px-4 py-3">
                    <div>
                      <p className="text-xs font-medium text-zinc-200">
                        Auto-start session when moved to In Progress
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        When disabled, dragging a task to In Progress asks for confirmation before creating a worktree.
                      </p>
                    </div>
                    <input
                      id="auto-start-toggle"
                      type="checkbox"
                      checked={autoStartOnInProgress}
                      onChange={(e) => setAutoStartOnInProgress(e.target.checked)}
                      className="h-4 w-4 accent-indigo-500 cursor-pointer"
                    />
                  </div>

                  {/* Write-Only Secrets */}
                  <div className="space-y-3 border-t border-zinc-800 pt-5">
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-amber-400" />
                      <div>
                        <h3 className="text-xs font-semibold text-zinc-100">
                          Environment Variables &amp; Secrets (Write-Only)
                        </h3>
                        <p className="text-[11px] text-zinc-400">
                          Secret values are encrypted/stored on the server and never returned to the browser.
                        </p>
                      </div>
                    </div>

                    {visibleSecretNames.length > 0 && (
                      <div className="divide-y divide-zinc-800/80 rounded-lg border border-zinc-800 bg-zinc-950/60">
                        {visibleSecretNames.map((key) => {
                          const isPendingUpdate = key in pendingSecretUpdates;
                          return (
                            <div
                              key={key}
                              className="flex items-center justify-between px-3.5 py-2"
                            >
                              <div className="flex items-center gap-2.5">
                                <span className="font-mono text-xs text-zinc-200">
                                  {key}
                                </span>
                                <span className="font-mono text-xs text-zinc-500">
                                  ••••••••
                                </span>
                                {isPendingUpdate && (
                                  <Badge variant="warning" className="text-[10px]">
                                    Pending Save
                                  </Badge>
                                )}
                              </div>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleRemoveSecret(key)}
                                aria-label={`Remove secret ${key}`}
                              >
                                <Trash2 className="h-3.5 w-3.5 text-red-400" />
                              </Button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input
                        aria-label="Secret key name"
                        value={newSecretKey}
                        onChange={(e) => setNewSecretKey(e.target.value)}
                        placeholder="ENV_VAR_NAME"
                        className="font-mono text-xs sm:w-56"
                      />
                      <Input
                        aria-label="Secret value"
                        type="password"
                        autoComplete="new-password"
                        value={newSecretValue}
                        onChange={(e) => setNewSecretValue(e.target.value)}
                        placeholder="•••••• (write-only value)"
                        className="font-mono text-xs flex-1"
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleStageSecret}
                        className="h-9 shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Stage Secret
                      </Button>
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-zinc-800 pt-4">
                    <Button
                      type="submit"
                      disabled={updateSettingsMutation.isPending}
                    >
                      <Save className="h-3.5 w-3.5" />
                      {updateSettingsMutation.isPending
                        ? 'Saving…'
                        : 'Save Settings'}
                    </Button>
                  </div>
                </>
              )}
            </form>
          </TabsContent>
        </Tabs>
      </main>

      <RepositoryDialog
        open={repoDialogOpen}
        onOpenChange={setRepoDialogOpen}
        repository={editingRepo}
        isSubmitting={
          createRepoMutation.isPending || updateRepoMutation.isPending
        }
        onSave={async (payload, id) => {
          if (id) {
            await updateRepoMutation.mutateAsync({ id, payload });
            toast.success(`Updated repository ${payload.name}`);
          } else {
            await createRepoMutation.mutateAsync(payload);
            toast.success(`Added repository ${payload.name}`);
          }
        }}
      />
    </div>
  );
}
