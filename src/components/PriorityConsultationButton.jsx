import React from 'react';
import { MessageSquare, Lock } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

export default function PriorityConsultationButton() {
  const { entitlement } = useAuth();
  const effectiveTier = entitlement?.effective_tier || 'free';
  const isPro = effectiveTier === 'pro' || effectiveTier === 'grandfathered';

  const handleClick = (e) => {
    if (!isPro) {
      e.preventDefault();
      return;
    }
  };

  if (!isPro) {
    return (
      <div className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-400 rounded-lg cursor-not-allowed select-none" title="Fitur eksklusif Tier Pro">
        <Lock className="w-4 h-4" />
        <span className="text-sm font-medium">Konsultasi Prioritas (Pro)</span>
      </div>
    );
  }

  return (
    <a
      href="#"
      onClick={handleClick}
      className="flex items-center gap-2 px-4 py-2 bg-[#C89F74] hover:bg-[#b58e65] text-white rounded-lg shadow-sm transition-colors cursor-pointer"
      title="Hubungi Ahli Pajak via Layanan Konsultasi Prioritas"
    >
      <MessageSquare className="w-4 h-4" />
      <span className="text-sm font-medium">Konsultasi Prioritas</span>
    </a>
  );
}
