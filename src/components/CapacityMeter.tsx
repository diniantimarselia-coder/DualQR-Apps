import React from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';

interface CapacityMeterProps {
  usedBytes: number;
  maxBytes: number;
  mediaLabel?: string;
}

export function CapacityMeter({ usedBytes, maxBytes, mediaLabel = 'media' }: CapacityMeterProps) {
  const ratio = maxBytes > 0 ? usedBytes / maxBytes : 0;
  const pct = Math.min(100, ratio * 100);
  const isOverflow = maxBytes > 0 && usedBytes > maxBytes;
  const isWarning = !isOverflow && ratio > 0.8;

  const barColor = isOverflow
    ? 'bg-red-700'
    : isWarning
      ? 'bg-amber-700'
      : 'bg-emerald-500';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-600 font-medium">Ruang segel di {mediaLabel}</span>
        <span className="font-mono tabular-nums text-slate-700">
          {usedBytes.toLocaleString('id-ID')} / {maxBytes.toLocaleString('id-ID')} B
        </span>
      </div>

      <div
        className="h-2 w-full bg-slate-200 rounded-full overflow-hidden"
        role="progressbar"
        aria-label={`Ruang segel di ${mediaLabel}`}
        aria-valuemin={0}
        aria-valuemax={Math.max(1, maxBytes)}
        aria-valuenow={Math.min(usedBytes, maxBytes)}
      >
        <div
          className={`h-full transition-all duration-150 ${barColor}`}
          style={{ width: `${Math.max(usedBytes > 0 ? 2 : 0, pct)}%` }}
        />
      </div>

      <div className="flex items-center justify-between text-[11px]">
        {maxBytes === 0 ? (
          <span className="text-slate-500">Taruh {mediaLabel} dulu biar kelihatan ruangnya muat seberapa.</span>
        ) : isOverflow ? (
          <span className="text-red-700 font-medium flex items-center gap-1">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            Catatannya kepanjangan ({(ratio * 100).toFixed(1)}%) — ringkas dikit atau pakai foto lebih besar ya.
          </span>
        ) : isWarning ? (
          <span className="text-amber-700 font-medium flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Ruangnya hampir penuh nih ({(ratio * 100).toFixed(1)}%).
          </span>
        ) : (
          <span className="text-emerald-700 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Lega banget! Baru kepakai {(ratio * 100).toFixed(2)}%
          </span>
        )}
      </div>
    </div>
  );
}
