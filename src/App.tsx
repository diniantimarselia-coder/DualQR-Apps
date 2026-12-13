/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { DualQrModule } from './components/DualQrModule';

type ActiveSection = 'encode' | 'decode';

export default function App() {
  const [section, setSection] = useState<ActiveSection>('encode');
  const [demoTrigger, setDemoTrigger] = useState(0);

  const handleQuickDemo = () => {
    setSection('encode');
    setDemoTrigger((n) => n + 1);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="h-16 bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1200px] h-full mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          {/* Zone 1: Iconic DualQR Brand Mark */}
          <button
            type="button"
            onClick={() => setSection('encode')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <span className="w-8 h-8 rounded-lg bg-blue-700 group-hover:bg-blue-800 transition-colors text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4.5 h-4.5" />
            </span>
            <span className="text-lg font-extrabold tracking-tight text-slate-900">
              Dual<span className="text-blue-700">QR</span>
            </span>
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="flex items-center gap-6 text-sm font-medium" aria-label="Navigasi Utama">
            <button
              type="button"
              onClick={() => setSection('encode')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                section === 'encode'
                  ? 'text-blue-700 border-blue-700 font-semibold'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              Buat DualQR
            </button>
            <button
              type="button"
              onClick={() => setSection('decode')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                section === 'decode'
                  ? 'text-blue-700 border-blue-700 font-semibold'
                  : 'text-slate-600 border-transparent hover:text-slate-900'
              }`}
            >
              Cek QR
            </button>
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="hidden sm:flex items-center shrink-0">
            <button
              type="button"
              onClick={handleQuickDemo}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Mulai Ulang
            </button>
          </div>
        </div>
      </header>

      {/* Focused Main Workspace */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <DualQrModule
          activeTab={section}
          onTabChange={(tab) => setSection(tab)}
          demoTrigger={demoTrigger}
        />
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span className="font-medium text-slate-700">DualQR · Cek Keaslian QRIS</span>
          <span>Semua diproses langsung di perangkat kamu, jadi gambarnya nggak dikirim ke mana-mana.</span>
        </div>
      </footer>
    </div>
  );
}
