/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { ArrowRight, CheckCircle2, Menu, QrCode, ShieldCheck } from 'lucide-react';
import { DualQrModule } from './components/DualQrModule';

type ActiveSection = 'encode' | 'decode';

function HomeLanding({ onOpenTool }: { onOpenTool: (tab: ActiveSection) => void }) {
  return (
    <div className="space-y-12 sm:space-y-16">
      <section className="grid grid-cols-1 lg:grid-cols-12 items-center gap-8 lg:gap-14 py-5 sm:py-10 lg:py-14">
        <div className="lg:col-span-7">
          <p className="inline-flex items-center gap-2 text-sm font-semibold text-blue-700">
            <span className="w-2 h-2 rounded-full bg-[#F2D22E]" />
            Alat cek QRIS dari FTII UHAMKA
          </p>
          <h1 className="mt-4 max-w-3xl text-[36px] sm:text-5xl lg:text-[56px] leading-[1.08] font-bold tracking-tight text-navy">
            Scan dulu. Bayar dengan lebih tenang.
          </h1>
          <p className="mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-slate-600">
            Pastikan QRIS dan nama penerimanya cocok sebelum bayar. Nggak perlu daftar, gambarnya diproses langsung di perangkat kamu.
          </p>
          <div className="mt-7 flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={() => onOpenTool('decode')}
              className="min-h-12 px-5 py-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold transition-colors inline-flex items-center justify-center gap-2"
            >
              Mulai cek QRIS
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onOpenTool('encode')}
              className="min-h-12 px-5 py-3 rounded-lg bg-white border border-blue-700 text-blue-700 hover:bg-blue-50 font-semibold transition-colors"
            >
              Buat segel untuk toko
            </button>
          </div>
          <p className="mt-4 text-sm text-slate-500">
            Tanpa akun · Foto QR tetap di perangkatmu
          </p>
        </div>

        <div className="lg:col-span-5">
          <div className="rounded-2xl border-2 border-blue-700 bg-white p-5 sm:p-6">
            <div className="flex items-center gap-4 pb-5 border-b border-slate-200">
              <div className="w-14 h-14 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <QrCode className="w-7 h-7" aria-hidden="true" />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Sebelum transaksi
                </p>
                <h2 className="mt-1 text-lg font-bold text-navy">Cek QRIS dalam 3 langkah</h2>
              </div>
            </div>
            <ol className="pt-2">
              <li className="flex items-start gap-3 py-3 border-b border-slate-100">
                <span className="w-7 h-7 rounded-full bg-[#F2D22E] text-navy text-sm font-bold flex items-center justify-center shrink-0">1</span>
                <div>
                  <p className="font-semibold text-navy">Scan atau pilih gambar QRIS</p>
                  <p className="mt-0.5 text-sm text-slate-600">Pakai kamera atau unggah gambar yang kamu punya.</p>
                </div>
              </li>
              <li className="flex items-start gap-3 py-3 border-b border-slate-100">
                <span className="w-7 h-7 rounded-full bg-[#F2D22E] text-navy text-sm font-bold flex items-center justify-center shrink-0">2</span>
                <div>
                  <p className="font-semibold text-navy">Cocokkan nama penerima</p>
                  <p className="mt-0.5 text-sm text-slate-600">Isi nama toko agar bisa dibandingkan dengan QRIS.</p>
                </div>
              </li>
              <li className="flex items-start gap-3 py-3">
                <span className="w-7 h-7 rounded-full bg-[#4DB36A] text-white text-sm font-bold flex items-center justify-center shrink-0">3</span>
                <div>
                  <p className="font-semibold text-navy">Lihat hasil sebelum bayar</p>
                  <p className="mt-0.5 text-sm text-slate-600">Ikuti hasil cek, terutama kalau nama penerima berbeda.</p>
                </div>
              </li>
            </ol>
            <div className="mt-3 flex items-center gap-2 rounded-lg bg-[#EEF7F0] px-3 py-2.5 text-sm text-[#1E6B3A]">
              <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Hasil cek tampil jelas dengan ikon dan keterangan.</span>
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-slate-200 pt-7 sm:pt-8">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-10">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 mt-0.5 text-emerald-700 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-semibold text-navy">Buat pembeli</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Periksa format QRIS, segel, dan nama penerima sebelum melanjutkan pembayaran.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 mt-0.5 text-blue-700 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="font-semibold text-navy">Buat pemilik toko</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Pasang segel pada QRIS tokomu supaya pembeli bisa memeriksa keasliannya.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function TeamPage() {
  return (
    <section className="w-full bg-[#EEF7F0]">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 lg:px-12 py-14 sm:py-20 lg:py-24">
        <div className="max-w-3xl">
          <p className="text-sm sm:text-base font-semibold text-emerald-800">
            TIM PENGEMBANG · FTII UHAMKA
          </p>
          <h1 className="mt-3 text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-[1.08] text-navy">
            Orang-orang di balik DualQR.
          </h1>
          <p className="mt-4 text-base sm:text-lg leading-relaxed text-slate-600">
            Kenalan dengan tim yang merancang dan mengembangkan DualQR.
          </p>
        </div>
        <div className="mt-9 sm:mt-12 grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
          <article className="min-h-52 sm:min-h-60 flex flex-col sm:flex-row items-center sm:items-center gap-5 sm:gap-7 p-6 sm:p-8 bg-white border border-[#DCEBDD] rounded-2xl">
            <img
              src="/assets/team/wildan.jpg"
              alt="Wildan"
              className="w-28 h-28 sm:w-36 sm:h-36 rounded-full object-cover border border-slate-200 shrink-0"
            />
            <div className="text-center sm:text-left">
              <p className="text-sm font-semibold text-blue-700">FRONT END</p>
              <h2 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-navy">Wildan</h2>
              <p className="mt-2 text-base text-slate-600">Front End Developer</p>
            </div>
          </article>
          <article className="min-h-52 sm:min-h-60 flex flex-col sm:flex-row items-center sm:items-center gap-5 sm:gap-7 p-6 sm:p-8 bg-white border border-[#DCEBDD] rounded-2xl">
            <img
              src="/assets/team/dinianti.jpeg"
              alt="Dinianti"
              className="w-28 h-28 sm:w-36 sm:h-36 rounded-full object-cover border border-slate-200 shrink-0"
              style={{ objectPosition: 'center 20%' }}
            />
            <div className="text-center sm:text-left">
              <p className="text-sm font-semibold text-blue-700">TECH LEAD</p>
              <h2 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-navy">Dinianti</h2>
              <p className="mt-2 text-base text-slate-600">Tech Lead</p>
            </div>
          </article>
        </div>
      </div>
    </section>
  );
}

export default function App() {
  const [section, setSection] = useState<ActiveSection>('encode');
  const [demoTrigger, setDemoTrigger] = useState(0);
  const [showWorkspace, setShowWorkspace] = useState(false);
  const [showTeam, setShowTeam] = useState(false);

  const handleOpenTool = (tab: ActiveSection) => {
    setSection(tab);
    setShowWorkspace(true);
    setShowTeam(false);
  };

  const handleQuickDemo = () => {
    setSection('encode');
    setShowWorkspace(true);
    setShowTeam(false);
    setDemoTrigger((n) => n + 1);
  };

  const navigation = (
    <>
      <button
        type="button"
        onClick={() => {
          setShowWorkspace(false);
          setShowTeam(false);
        }}
        className={`min-h-11 px-2 text-sm font-semibold transition-colors border-b-[3px] ${
          !showWorkspace && !showTeam
            ? 'text-blue-700 border-[#F2D22E]'
            : 'text-slate-600 border-transparent hover:text-slate-900'
        }`}
      >
        Beranda
      </button>
      <button
        type="button"
        onClick={() => handleOpenTool('decode')}
        className={`min-h-11 px-2 text-sm font-semibold transition-colors border-b-[3px] ${
          showWorkspace && section === 'decode'
            ? 'text-blue-700 border-[#F2D22E]'
            : 'text-slate-600 border-transparent hover:text-slate-900'
        }`}
      >
        Cek QRIS
      </button>
      <button
        type="button"
        onClick={() => handleOpenTool('encode')}
        className={`min-h-11 px-2 text-sm font-semibold transition-colors border-b-[3px] ${
          showWorkspace && section === 'encode'
            ? 'text-blue-700 border-[#F2D22E]'
            : 'text-slate-600 border-transparent hover:text-slate-900'
        }`}
      >
        Buat Segel
      </button>
      <button
        type="button"
        onClick={() => {
          setShowWorkspace(false);
          setShowTeam(true);
        }}
        className={`min-h-11 px-2 text-sm font-semibold transition-colors border-b-[3px] ${
          showTeam
            ? 'text-blue-700 border-[#F2D22E]'
            : 'text-slate-600 border-transparent hover:text-slate-900'
        }`}
      >
        Tim
      </button>
      <button
        type="button"
        onClick={handleQuickDemo}
        className="min-h-11 px-2 text-sm font-medium text-slate-600 hover:text-blue-700 transition-colors"
      >
        Mulai Ulang
      </button>
    </>
  );

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-7xl min-h-[76px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              setShowWorkspace(false);
              setShowTeam(false);
            }}
            aria-label="DualQR, halaman utama"
            className="flex items-center gap-3 text-left shrink-0"
          >
            <img
              src="/assets/logo-uhamka.png"
              alt="Logo FTII UHAMKA"
              className="w-11 h-11 object-contain"
            />
            <span className="leading-tight">
              <span className="block text-lg font-bold tracking-tight text-navy">
                DualQR
              </span>
              <span className="block text-[11px] font-medium text-slate-500">
                by FTII UHAMKA
              </span>
            </span>
          </button>

          <nav className="hidden md:flex items-center gap-5" aria-label="Navigasi Utama">
            {navigation}
          </nav>

          <details className="relative md:hidden">
            <summary
              aria-label="Buka menu"
              className="list-none w-11 h-11 flex items-center justify-center rounded-lg border border-slate-200 text-navy cursor-pointer [&::-webkit-details-marker]:hidden"
            >
              <Menu className="w-5 h-5" aria-hidden="true" />
            </summary>
            <nav
              aria-label="Navigasi Utama"
              className="absolute right-0 top-[calc(100%+10px)] w-[min(18rem,calc(100vw-2rem))] p-3 bg-white border border-slate-200 rounded-xl shadow-sm flex flex-col items-stretch"
            >
              {navigation}
            </nav>
          </details>
        </div>
      </header>

      {showTeam ? (
        <main className="flex-1 w-full flex items-center">
          <TeamPage />
        </main>
      ) : (
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-9">
          {showWorkspace ? (
            <DualQrModule
              activeTab={section}
              onTabChange={(tab) => setSection(tab)}
              demoTrigger={demoTrigger}
            />
          ) : (
            <HomeLanding onOpenTool={handleOpenTool} />
          )}
        </main>
      )}

      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 text-center sm:text-left">
          <span className="font-medium text-slate-700">DualQR · Cek Keaslian QRIS · FTII UHAMKA</span>
          <span>Semua diproses langsung di perangkat kamu, jadi gambarnya nggak dikirim ke mana-mana.</span>
        </div>
      </footer>
    </div>
  );
}
