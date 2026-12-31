// ========================================
// TIER ENFORCEMENT UTILITIES
// ========================================
// Helper functions untuk validasi aturan Free tier
// Dibaca oleh frontend & bisa dipakai di RPC backend

import { MONTH_NAMES } from '../constants/lists';

/**
 * Hitung total input entries user (hanya yang amount > 0)
 * @param {Array<Array<Object>>} monthlyIncomes - 12 bulan x entries
 * @returns {number} Total entries dengan amount > 0
 */
export const countTotalInputs = (monthlyIncomes) => {
  if (!monthlyIncomes || !Array.isArray(monthlyIncomes)) return 0;
  
  let count = 0;
  for (const monthEntries of monthlyIncomes) {
    if (Array.isArray(monthEntries)) {
      for (const entry of monthEntries) {
        if (entry && typeof entry.amount === 'number' && entry.amount > 0) {
          count++;
        }
      }
    }
  }
  return count;
};

/**
 * Hitung unique RS (hospitals) yang dipakai user
 * Normalisasi: lower + trim + collapse spasi
 * @param {Array<Array<Object>>} monthlyIncomes
 * @returns {Set<string>} Set nama RS unik (normalized)
 */
export const getUniqueHospitals = (monthlyIncomes) => {
  const hospitals = new Set();
  if (!monthlyIncomes || !Array.isArray(monthlyIncomes)) return hospitals;
  
  for (const monthEntries of monthlyIncomes) {
    if (Array.isArray(monthEntries)) {
      for (const entry of monthEntries) {
        if (entry && entry.hospital && typeof entry.hospital === 'string') {
          const normalized = entry.hospital
            .toLowerCase()
            .trim()
            .replace(/\s+/g, ' ');
          if (normalized) hospitals.add(normalized);
        }
      }
    }
  }
  return hospitals;
};

/**
 * Cek apakah user Free tier bisa menambah input baru
 * @param {Array<Array<Object>>} monthlyIncomes - Current monthly incomes
 * @param {Object} newEntry - Entry yang akan ditambah { hospital, source, amount }
 * @param {string} tier - User tier: 'free' | 'starter' | 'pro'
 * @returns {Object} { allowed: boolean, reason: string, currentCount: number, maxCount: number }
 */
export const canAddFreeTierInput = (monthlyIncomes, newEntry = {}, tier = 'free') => {
  // Hanya enforce untuk Free tier
  if (tier !== 'free') {
    return {
      allowed: true,
      reason: '',
      currentCount: 0,
      maxCount: Infinity,
      hospitalsUsed: []
    };
  }
  
  const currentInputs = countTotalInputs(monthlyIncomes);
  const currentHospitals = getUniqueHospitals(monthlyIncomes);
  
  const MAX_INPUTS = 3;
  const MAX_HOSPITALS = 2;
  
  // Cek limit total input
  if (currentInputs >= MAX_INPUTS) {
    return {
      allowed: false,
      reason: `Free tier: Maksimal ${MAX_INPUTS} input penghasilan total. Anda sudah mencapai batas (${currentInputs}/${MAX_INPUTS}).`,
      currentCount: currentInputs,
      maxCount: MAX_INPUTS,
      type: 'input_limit'
    };
  }
  
  // Cek limit RS jika entry baru punya hospital
  if (newEntry.hospital) {
    const normalizedNew = newEntry.hospital
      .toLowerCase()
      .trim()
      .replace(/\s+/g, ' ');
    
    const isNewHospital = normalizedNew && !currentHospitals.has(normalizedNew);
    const hospitalCount = currentHospitals.size;
    
    if (isNewHospital && hospitalCount >= MAX_HOSPITALS) {
      return {
        allowed: false,
        reason: `Free tier: Maksimal ${MAX_HOSPITALS} pilihan RS. Anda sudah menggunakan ${hospitalCount} RS.`,
        currentCount: hospitalCount,
        maxCount: MAX_HOSPITALS,
        type: 'hospital_limit',
        hospitalsUsed: Array.from(currentHospitals)
      };
    }
  }
  
  return {
    allowed: true,
    reason: '',
    currentCount: currentInputs,
    maxCount: MAX_INPUTS,
    hospitalsUsed: Array.from(currentHospitals)
  };
};

/**
 * Get tier display label untuk badge
 * @param {string} effectiveTier - 'free' | 'starter' | 'pro'
 * @param {boolean} isGrandfathered
 * @returns {Object} { label, color, description }
 */
export const getTierBadgeInfo = (effectiveTier, isGrandfathered = false) => {
  switch (effectiveTier) {
    case 'pro':
      return {
        label: isGrandfathered ? 'PRO (Grandfathered)' : 'PRO',
        color: 'bg-purple-100 text-purple-800 border-purple-200',
        iconColor: 'text-purple-600',
        description: isGrandfathered ? 'Akses permanen (Grandfathered)' : '12 Bulan - Full Access + PDF + Konsultasi'
      };
    case 'starter':
      return {
        label: 'STARTER',
        color: 'bg-amber-100 text-amber-800 border-amber-200',
        iconColor: 'text-amber-600',
        description: '6 Bulan - Unlimited Input & Semua RS'
      };
    case 'free':
    default:
      return {
        label: 'FREE',
        color: 'bg-gray-100 text-gray-700 border-gray-200',
        iconColor: 'text-gray-500',
        description: 'Maks 3 Input & 2 RS'
      };
  }
};

/**
 * Format tier info untuk display di UI
 * @param {Object} entitlement - Result dari get_my_entitlement RPC
 * @returns {Object} Formatted tier info
 */
export const formatTierInfo = (entitlement) => {
  if (!entitlement) {
    const badge = getTierBadgeInfo('free');
    return {
      ...badge,
      effectiveTier: 'free',
      planTier: 'free',
      status: 'cancelled',
      expiresAt: null,
      isGrandfathered: false,
      statusText: ''
    };
  }
  
  const { effective_tier, is_grandfathered, plan_tier, status, expires_at } = entitlement;
  
  const badge = getTierBadgeInfo(effective_tier, is_grandfathered);
  
  let statusText = '';
  if (effective_tier !== 'free' && expires_at) {
    const expDate = new Date(expires_at);
    const now = new Date();
    const diffDays = Math.ceil((expDate - now) / (1000 * 60 * 60 * 24));
    if (diffDays > 0) {
      statusText = `${diffDays} hari lagi`;
    } else {
      statusText = 'Kadaluarsa';
    }
  }
  
  return {
    ...badge,
    effectiveTier: effective_tier,
    planTier: plan_tier,
    status,
    expiresAt: expires_at,
    isGrandfathered: is_grandfathered,
    statusText
  };
};
