import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type {
  CreateTaskRequest,
  RepositoryDto,
  TaskDto,
  TaskPriority,
  UpdateTaskRequest,
} from '@/types/workspace';

interface CreateEditTaskDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task?: TaskDto | null;
  repositories: RepositoryDto[];
  defaultRepositoryId?: string | null;
  isSubmitting?: boolean;
  onCreate: (payload: CreateTaskRequest) => Promise<void> | void;
  onUpdate: (taskId: string, payload: UpdateTaskRequest) => Promise<void> | void;
}

export function CreateEditTaskDialog({
  open,
  onOpenChange,
  task,
  repositories,
  defaultRepositoryId,
  isSubmitting = false,
  onCreate,
  onUpdate,
}: CreateEditTaskDialogProps) {
  const isEditing = Boolean(task);
  const [title, setTitle] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [status, setStatus] = React.useState<'BACKLOG' | 'TODO'>('TODO');
  const [priority, setPriority] = React.useState<TaskPriority>('MEDIUM');
  const [labelsInput, setLabelsInput] = React.useState('');
  const [repositoryId, setRepositoryId] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    if (task) {
      setTitle(task.title);
      setDescription(task.description ?? '');
      setPriority(task.priority);
      setLabelsInput(task.labels.join(', '));
      setRepositoryId(task.repositoryId ?? '');
    } else {
      setTitle('');
      setDescription('');
      setStatus('TODO');
      setPriority('MEDIUM');
      setLabelsInput('');
      setRepositoryId(defaultRepositoryId ?? repositories[0]?.id ?? '');
    }
    setError(null);
  }, [open, task, defaultRepositoryId, repositories]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Task title is required.');
      return;
    }

    const labels = labelsInput
      .split(',')
      .map((l) => l.trim())
      .filter(Boolean);

    setError(null);
    try {
      if (task) {
        await onUpdate(task.id, {
          title: trimmedTitle,
          description: description.trim() || undefined,
          priority,
          labels,
          repositoryId: repositoryId || null,
        });
      } else {
        await onCreate({
          title: trimmedTitle,
          description: description.trim() || undefined,
          status,
          priority,
          labels,
          repositoryId: repositoryId || null,
        });
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save task.');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onClose={() => onOpenChange(false)} className="max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {isEditing ? `Edit ${task?.taskKey}` : 'Create New Task'}
          </DialogTitle>
          <DialogDescription>
            {isEditing
              ? 'Update task requirements, priority, labels, or target repository.'
              : 'Define the task requirements. Moving it to In Progress will launch an isolated coding agent session.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="task-title" className="text-xs font-medium text-zinc-300">
              Title <span className="text-red-400">*</span>
            </label>
            <Input
              id="task-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Implement OAuth2 token refresh middleware"
              autoFocus
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="task-description"
              className="text-xs font-medium text-zinc-300"
            >
              Description / Agent Prompt
            </label>
            <Textarea
              id="task-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Provide acceptance criteria, file hints, and test expectations for the coding agent..."
              rows={4}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!isEditing && (
              <div className="space-y-1.5">
                <label
                  htmlFor="task-status"
                  className="text-xs font-medium text-zinc-300"
                >
                  Initial Column
                </label>
                <Select
                  id="task-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'BACKLOG' | 'TODO')}
                >
                  <option value="TODO">Todo</option>
                  <option value="BACKLOG">Backlog</option>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="task-priority"
                className="text-xs font-medium text-zinc-300"
              >
                Priority
              </label>
              <Select
                id="task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="task-repo"
                className="text-xs font-medium text-zinc-300"
              >
                Repository
              </label>
              <Select
                id="task-repo"
                value={repositoryId}
                onChange={(e) => setRepositoryId(e.target.value)}
              >
                <option value="">Default workspace repository</option>
                {repositories.map((repo) => (
                  <option key={repo.id} value={repo.id}>
                    {repo.name} ({repo.defaultBranch})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="task-labels" className="text-xs font-medium text-zinc-300">
              Labels (comma-separated)
            </label>
            <Input
              id="task-labels"
              value={labelsInput}
              onChange={(e) => setLabelsInput(e.target.value)}
              placeholder="backend, auth, bugfix"
            />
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
              {isSubmitting
                ? 'Saving…'
                : isEditing
                  ? 'Save Changes'
                  : 'Create Task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
