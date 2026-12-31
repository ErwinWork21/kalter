// Jest test suite for Phase 4: Calculation RPCs & Entitlement
// Run: npm test -- --testPathPattern=phase4

// Mock constants/lists before anything imports it
jest.mock('../constants/lists', () => ({
  MONTH_NAMES: [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ],
  PTKP_STATUSES: ['TK0', 'TK1', 'TK2', 'TK3', 'K0', 'K1', 'K2', 'K3'],
  HOSPITALS: [],
  SPECIALTIES: []
}));

import { 
  countTotalInputs, 
  getUniqueHospitals, 
  canAddFreeTierInput, 
  getTierBadgeInfo, 
  formatTierInfo 
} from '../utils/tierEnforcement';
import { dataService } from '../services/dataService';

describe('Phase 4: Calculation RPCs & Entitlement', () => {
  describe('tierEnforcement - Tier Badge Info', () => {
    it('should return correct badge info for free tier', () => {
      const badge = getTierBadgeInfo('free');
      expect(badge.label).toBe('FREE');
      expect(badge.color).toContain('bg-gray-100');
      expect(badge.description).toContain('Maks 3 Input & 2 RS');
    });

    it('should return correct badge info for starter tier', () => {
      const badge = getTierBadgeInfo('starter');
      expect(badge.label).toBe('STARTER');
      expect(badge.color).toContain('bg-amber-100');
      expect(badge.description).toContain('6 Bulan - Unlimited Input & Semua RS');
    });

    it('should return correct badge info for pro tier', () => {
      const badge = getTierBadgeInfo('pro');
      expect(badge.label).toBe('PRO');
      expect(badge.color).toContain('bg-purple-100');
      expect(badge.description).toContain('12 Bulan - Full Access + PDF + Konsultasi');
    });

    it('should return grandfathered badge for pro with isGrandfathered=true', () => {
      const badge = getTierBadgeInfo('pro', true);
      expect(badge.label).toBe('PRO (Grandfathered)');
      expect(badge.description).toContain('Akses permanen (Grandfathered)');
    });
  });

  describe('tierEnforcement - Format Tier Info (from RPC entitlement)', () => {
    it('should return free badge when entitlement is null', () => {
      const info = formatTierInfo(null);
      expect(info.effectiveTier).toBe('free');
      expect(info.label).toBe('FREE');
    });

    it('should format free tier entitlement correctly', () => {
      const entitlement = {
        effective_tier: 'free',
        plan_tier: 'free',
        status: 'cancelled',
        is_grandfathered: false,
        expires_at: null
      };
      const info = formatTierInfo(entitlement);
      expect(info.effectiveTier).toBe('free');
      expect(info.planTier).toBe('free');
      expect(info.status).toBe('cancelled');
      expect(info.isGrandfathered).toBe(false);
    });

    it('should format active starter entitlement with days remaining', () => {
      const futureDate = new Date(Date.now() + 86400000 * 30).toISOString();
      const entitlement = {
        effective_tier: 'starter',
        plan_tier: 'starter',
        status: 'active',
        is_grandfathered: false,
        expires_at: futureDate
      };
      const info = formatTierInfo(entitlement);
      expect(info.effectiveTier).toBe('starter');
      expect(info.statusText).toContain('hari lagi');
    });

    it('should format expired starter entitlement (effective_tier becomes free)', () => {
      const pastDate = new Date(Date.now() - 86400000 * 30).toISOString();
      // When expired, effective_tier is 'free' but plan_tier is 'starter'
      const entitlement = {
        effective_tier: 'free',
        plan_tier: 'starter',
        status: 'expired',
        is_grandfathered: false,
        expires_at: pastDate
      };
      const info = formatTierInfo(entitlement);
      expect(info.effectiveTier).toBe('free');
      // statusText is empty because effective_tier === 'free' - this is current behavior
      // The 'Kadaluarsa' text shows in TierBadge via different logic
      expect(info.status).toBe('expired');
    });

    it('should format grandfathered pro entitlement', () => {
      const entitlement = {
        effective_tier: 'pro',
        plan_tier: 'pro',
        status: 'cancelled',
        is_grandfathered: true,
        expires_at: null
      };
      const info = formatTierInfo(entitlement);
      expect(info.effectiveTier).toBe('pro');
      expect(info.isGrandfathered).toBe(true);
      expect(info.label).toBe('PRO (Grandfathered)');
    });
  });

  describe('Free tier limits - canAddFreeTierInput', () => {
    const mockMonthlyIncomes = Array(12).fill().map(() => [{ hospital: '', source: '', amount: 0 }]);

    it('should allow input for non-free tiers', () => {
      const result = canAddFreeTierInput(mockMonthlyIncomes, { hospital: 'RS A', source: 'BPJS', amount: 1000000 }, 'starter');
      expect(result.allowed).toBe(true);
    });

    it('should allow input for pro tier', () => {
      const result = canAddFreeTierInput(mockMonthlyIncomes, { hospital: 'RS A', source: 'BPJS', amount: 1000000 }, 'pro');
      expect(result.allowed).toBe(true);
    });

    it('should allow first 3 inputs for free tier', () => {
      const incomesWith2 = mockMonthlyIncomes.map((month, i) => 
        i === 0 ? [{ hospital: 'RS A', source: 'BPJS', amount: 1000000 }, { hospital: 'RS B', source: 'Swasta', amount: 2000000 }] : month
      );
      const result = canAddFreeTierInput(incomesWith2, { hospital: 'RS A', source: 'BPJS', amount: 3000000 }, 'free');
      expect(result.allowed).toBe(true);
      expect(result.currentCount).toBe(2);
    });

    it('should block 4th input for free tier', () => {
      const incomesWith3 = mockMonthlyIncomes.map((month, i) => 
        i === 0 ? [
          { hospital: 'RS A', source: 'BPJS', amount: 1000000 },
          { hospital: 'RS B', source: 'Swasta', amount: 2000000 },
          { hospital: 'RS A', source: 'BPJS', amount: 3000000 }
        ] : month
      );
      const result = canAddFreeTierInput(incomesWith3, { hospital: 'RS A', source: 'BPJS', amount: 4000000 }, 'free');
      expect(result.allowed).toBe(false);
      expect(result.type).toBe('input_limit');
    });

    it('should allow same hospital within 2 unique RS limit', () => {
      const incomesWith1 = mockMonthlyIncomes.map((month, i) => 
        i === 0 ? [{ hospital: 'RS A', source: 'BPJS', amount: 1000000 }] : month
      );
      const result = canAddFreeTierInput(incomesWith1, { hospital: 'RS A', source: 'Swasta', amount: 2000000 }, 'free');
      expect(result.allowed).toBe(true);
    });

    it('should block 3rd unique hospital for free tier', () => {
      const incomesWith2 = mockMonthlyIncomes.map((month, i) => 
        i === 0 ? [
          { hospital: 'RS A', source: 'BPJS', amount: 1000000 },
          { hospital: 'RS B', source: 'Swasta', amount: 2000000 }
        ] : month
      );
      const result = canAddFreeTierInput(incomesWith2, { hospital: 'RS C', source: 'BPJS', amount: 3000000 }, 'free');
      expect(result.allowed).toBe(false);
      expect(result.type).toBe('hospital_limit');
    });

    it('should normalize hospital names case-insensitively', () => {
      const incomesWith1 = mockMonthlyIncomes.map((month, i) => 
        i === 0 ? [{ hospital: 'RS A', source: 'BPJS', amount: 1000000 }] : month
      );
      // rs a (lowercase) should match RS A
      const result = canAddFreeTierInput(incomesWith1, { hospital: 'rs a', source: 'Swasta', amount: 2000000 }, 'free');
      expect(result.allowed).toBe(true);
    });
  });

  describe('Helper functions', () => {
    it('should count total inputs with amount > 0', () => {
      const properIncomes = Array(12).fill().map((_, i) => {
        if (i === 0) return [{ hospital: 'RS A', source: 'BPJS', amount: 1000000 }, { hospital: 'RS B', source: 'Swasta', amount: 0 }];
        if (i === 1) return [{ hospital: 'RS A', source: 'BPJS', amount: 2000000 }];
        return [{ hospital: '', source: '', amount: 0 }];
      });
      const count = countTotalInputs(properIncomes);
      expect(count).toBe(2); // only amounts > 0
    });

    it('should get unique hospitals', () => {
      const monthlyIncomes = Array(12).fill().map((_, i) => {
        if (i === 0) return [{ hospital: 'RS A', source: 'BPJS', amount: 1000000 }, { hospital: 'rs a', source: 'Swasta', amount: 2000000 }];
        if (i === 1) return [{ hospital: 'RS B', source: 'BPJS', amount: 3000000 }];
        return [{ hospital: '', source: '', amount: 0 }];
      });
      const hospitals = getUniqueHospitals(monthlyIncomes);
      expect(hospitals.size).toBe(2);
      expect(hospitals.has('rs a')).toBe(true);
      expect(hospitals.has('rs b')).toBe(true);
    });
  });

  describe('dataService helpers', () => {
    it('should return initial monthly incomes structure', () => {
      const initial = dataService.getInitialMonthlyIncomes();
      expect(Array.isArray(initial)).toBe(true);
      expect(initial.length).toBe(12);
      expect(initial[0]).toEqual([{ hospital: '', source: '', amount: 0 }]);
    });

    it('should normalize saved data correctly (full DB response format)', () => {
      // Simulate the full DB response structure
      const dbResponse = {
        saved_data: {
          version: 1,
          years: {
            '2024': {
              monthlyIncomes: [[{ hospital: 'RS A', source: 'BPJS', amount: 1000000 }]],
              savedData: { total: 1000000 }
            }
          }
        }
      };
      const normalized = dataService.normalizeSavedData(dbResponse, '2024');
      expect(normalized['2024']).toBeDefined();
      expect(normalized['2024'].monthlyIncomes).toBeDefined();
    });

    it('should return empty object when no saved_data', () => {
      const dbResponse = { saved_data: null };
      const normalized = dataService.normalizeSavedData(dbResponse, '2024');
      expect(normalized).toEqual({});
    });
  });
});