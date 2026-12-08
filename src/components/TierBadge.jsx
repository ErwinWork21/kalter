import React from 'react';
import { Crown, Gem, User, Sparkles, Zap, Lock } from 'lucide-react';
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

  const accentIcons = {
    pro: Sparkles,
    starter: Zap,
    free: Lock
  };

  const Icon = icons[tierInfo.effectiveTier] || User;
  const AccentIcon = accentIcons[tierInfo.effectiveTier] || Lock;

  // Enhanced color configs per tier
  const tierStyles = {
    pro: {
      bg: 'bg-gradient-to-r from-purple-600 via-purple-700 to-indigo-800',
      border: 'border-purple-400/30',
      text: 'text-white',
      iconBg: 'bg-white/20',
      glow: 'shadow-lg shadow-purple-500/25',
      ring: 'ring-1 ring-purple-400/20',
      accentColor: 'text-purple-300',
      pulseColor: 'bg-purple-500'
    },
    starter: {
      bg: 'bg-gradient-to-r from-amber-500 via-amber-600 to-orange-600',
      border: 'border-amber-400/30',
      text: 'text-white',
      iconBg: 'bg-white/20',
      glow: 'shadow-lg shadow-amber-500/25',
      ring: 'ring-1 ring-amber-400/20',
      accentColor: 'text-amber-300',
      pulseColor: 'bg-amber-500'
    },
    free: {
      bg: 'bg-gradient-to-r from-gray-500 via-gray-600 to-gray-700',
      border: 'border-gray-400/30',
      text: 'text-white',
      iconBg: 'bg-white/15',
      glow: 'shadow-lg shadow-gray-500/20',
      ring: 'ring-1 ring-gray-400/20',
      accentColor: 'text-gray-300',
      pulseColor: 'bg-gray-500'
    }
  };

  const style = tierStyles[tierInfo.effectiveTier] || tierStyles.free;
  const isPro = tierInfo.effectiveTier === 'pro';
  const isStarter = tierInfo.effectiveTier === 'starter';

  return (
    <div className="flex items-center gap-2">
      {/* Main badge with gradient */}
      <div 
        className={`
          relative flex items-center gap-2 px-4 py-2 rounded-full border
          ${style.bg} ${style.border} ${style.text} ${style.glow} ${style.ring}
          font-semibold text-xs tracking-wide
          transition-all duration-300 hover:scale-[1.02]
        `}
      >
        {/* Subtle animated shine overlay for pro/starter */}
        {(isPro || isStarter) && (
          <div className="absolute inset-0 rounded-full overflow-hidden opacity-20">
            <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-r from-transparent via-white/30 to-transparent animate-shine" />
          </div>
        )}

        {/* Tier icon with background */}
        <div className={`relative flex items-center justify-center w-7 h-7 rounded-full ${style.iconBg} shrink-0`}>
          <Icon className="w-4 h-4 relative z-10" />
          {/* Crown gets sparkle, Gem gets zap, Free gets lock */}
          {(isPro || isStarter) && (
            <AccentIcon className={`absolute -top-0.5 -right-0.5 w-3.5 h-3.5 ${style.accentColor} animate-ping`} />
          )}
        </div>

        {/* Tier label */}
        <span className="relative z-10 whitespace-nowrap">{tierInfo.label}</span>

        {/* Pro gets a subtle pulsing dot */}
        {isPro && (
          <span className={`relative z-10 w-1.5 h-1.5 rounded-full ${style.pulseColor} animate-pulse`} />
        )}
      </div>

      {/* Status text (days remaining) */}
      {tierInfo.statusText && (
        <div className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/80 border border-gray-200 text-xs text-gray-600 font-medium backdrop-blur-sm shadow-sm">
          <span className="w-2 h-2 rounded-full animate-pulse" style={{ backgroundColor: isPro ? '#a855f7' : '#f59e0b' }} />
          {tierInfo.statusText}
        </div>
      )}

      {/* Tooltip-style upgrade hint for free tier */}
      {tierInfo.effectiveTier === 'free' && (
        <div className="hidden sm:block fixed bottom-full right-0 mb-2 px-3 py-2 bg-gray-900 text-white text-xs rounded-lg shadow-lg opacity-0 pointer-events-none transition-opacity duration-200 group-hover:opacity-100 whitespace-nowrap z-50">
          Klik "Langganan" di sidebar untuk upgrade
        </div>
      )}
    </div>
  );
}