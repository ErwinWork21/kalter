import React from 'react';
import { Download, Lock } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

export default function ExportPdfButton() {
  const { entitlement } = useAuth();
  const effectiveTier = entitlement?.effective_tier || 'free';
  const isPro = effectiveTier === 'pro' || effectiveTier === 'grandfathered';

  const handleExport = () => {
    if (!isPro) return;
    window.print();
  };

  if (!isPro) {
    return (
      <div className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-400 rounded-lg cursor-not-allowed select-none" title="Fitur eksklusif Tier Pro">
        <Lock className="w-4 h-4" />
        <span className="text-sm font-medium">Download PDF Laporan (Pro)</span>
      </div>
    );
  }

  return (
    <button
      onClick={handleExport}
      className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg shadow-sm transition-colors cursor-pointer"
      title="Cetak atau Simpan sebagai PDF Laporan Pajak Tahunan"
    >
      <Download className="w-4 h-4" />
      <span className="text-sm font-medium">Download / Cetak PDF Laporan</span>
    </button>
  );
}
