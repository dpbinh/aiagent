import { useState } from 'react';
import { Loader2, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { PermissionOption, PermissionRecord, ResolvePermissionRequest } from '@/types/workspace';

interface PermissionBannerProps {
  pendingPermissions: PermissionRecord[];
  onResolve: (request: ResolvePermissionRequest) => Promise<void> | void;
}

const FALLBACK_OPTIONS: PermissionOption[] = [
  { optionId: 'allow_once', label: 'Allow once', kind: 'allow_once' },
  { optionId: 'deny', label: 'Deny', kind: 'reject_once' },
];

function isDenyOption(option: PermissionOption): boolean {
  const kind = option.kind.toLowerCase();
  const label = option.label.toLowerCase();
  return kind.includes('reject') || kind.includes('deny') || label.includes('deny') || label.includes('reject');
}

export function PermissionBanner({ pendingPermissions, onResolve }: PermissionBannerProps) {
  const [submittingId, setSubmittingId] = useState<string | null>(null);

  if (pendingPermissions.length === 0) {
    return null;
  }

  const handleChoose = async (record: PermissionRecord, option: PermissionOption) => {
    setSubmittingId(record.requestId);
    try {
      const decision = isDenyOption(option) ? 'DENY' : 'ALLOW';
      await onResolve({
        requestId: record.requestId,
        decision,
        optionId: option.optionId,
      });
    } finally {
      setSubmittingId(null);
    }
  };

  return (
    <div
      className="border-t border-amber-500/40 bg-amber-950/35 px-4 py-3 space-y-2.5"
      role="region"
      aria-label="Permission approval required"
    >
      {pendingPermissions.map((record) => {
        const options = record.options.length > 0 ? record.options : FALLBACK_OPTIONS;
        const isSubmitting = submittingId === record.requestId;

        return (
          <div
            key={record.requestId}
            className="rounded-lg border border-amber-500/35 bg-zinc-950/80 p-3 space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-amber-200">
                      {record.title}
                    </span>
                    {record.toolName && (
                      <Badge variant="warning" className="font-mono text-[10px]">
                        {record.toolName}
                      </Badge>
                    )}
                  </div>
                  {record.description && (
                    <p className="mt-1 text-xs text-zinc-300 font-mono break-all whitespace-pre-wrap">
                      {record.description}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {options.map((option) => {
                const deny = isDenyOption(option);
                return (
                  <Button
                    key={option.optionId}
                    size="sm"
                    variant={deny ? 'destructive' : 'default'}
                    disabled={isSubmitting}
                    onClick={() => void handleChoose(record, option)}
                  >
                    {isSubmitting && <Loader2 className="h-3 w-3 animate-spin" />}
                    {option.label}
                  </Button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
