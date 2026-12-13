import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { CipherMode } from '../lib/crypto';

interface CipherPasswordFieldsProps {
  password: string;
  onPasswordChange: (val: string) => void;
  cipherMode?: CipherMode;
  onCipherModeChange?: (mode: CipherMode) => void;
  passwordLabel?: string;
  passwordPlaceholder?: string;
  showCipherToggle?: boolean;
}

export function CipherPasswordFields({
  password,
  onPasswordChange,
  cipherMode = 'aes-gcm',
  onCipherModeChange,
  passwordLabel = 'Password Kunci',
  passwordPlaceholder = 'Ketik password (minimal 4 huruf/angka)',
  showCipherToggle = true,
}: CipherPasswordFieldsProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="space-y-4">
      {showCipherToggle && onCipherModeChange && (
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1.5">
            Cara Penguncian Segel
          </label>
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => onCipherModeChange('aes-gcm')}
              className={`min-h-11 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                cipherMode === 'aes-gcm'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              AES-256-GCM (Standar)
            </button>
            <button
              type="button"
              onClick={() => onCipherModeChange('xor-sha256')}
              className={`min-h-11 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                cipherMode === 'xor-sha256'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              XOR-SHA256 + MAC
            </button>
          </div>
        </div>
      )}

      <div>
        <label className="block text-xs font-medium text-slate-700 mb-1.5">
          {passwordLabel}
        </label>
        <div className="relative">
          <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type={visible ? 'text' : 'password'}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            placeholder={passwordPlaceholder}
            autoComplete="off"
            className="w-full min-h-11 pl-9 pr-12 py-2.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Sembunyikan kunci' : 'Tampilkan kunci'}
            className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-slate-500 hover:text-slate-700 cursor-pointer"
          >
            {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}
