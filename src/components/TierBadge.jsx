import React from 'react';
import { Crown, Gem, User } from 'lucide-react';
import { formatTierInfo } from '../utils/tierEnforcement';

/**
 * Tier Badge Component - Menampilkan status tier user di header kanan atas
 * @param {Object} entitlement - Result dari get_my_entitlement RPC
 */
export default function TierBadge({ entitlement }) {
  const tierInfo = formatTierInfo(entitlement);
  
  const icons = {
    pro: Crown,
    starter: Gem,
    free: User
  };
  
  const Icon = icons[tierInfo.effectiveTier] || User;
  
  return (
    <div className="flex items-center gap-2">
      <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${tierInfo.color} text-xs font-semibold`}>
        <Icon className={`w-3.5 h-3.5 ${tierInfo.iconColor}`} />
        <span>{tierInfo.label}</span>
      </div>
      {tierInfo.statusText && (
        <span className="text-xs text-gray-500 hidden sm:inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-gray-400" />
          {tierInfo.statusText}
        </span>
      )}
    </div>
  );
}