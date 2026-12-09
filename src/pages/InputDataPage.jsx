import React, { useState, useEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useOutletContext, useNavigate, useSearchParams } from 'react-router-dom';
import IncomeEditor from '../components/IncomeEditor';
import Toast from '../components/Toast';
import { validateIncomesComplete } from '../utils/validation';
import { HOSPITAL_LIST, MONTH_NAMES, YEAR_NAMES, SPECIALTY_LIST } from '../constants/lists';
import { parseAmount } from '../utils/formatters';
import { canAddFreeTierInput, countTotalInputs, getUniqueHospitals } from '../utils/tierEnforcement';

// using shared lists from constants

export default function InputDataPage() {
    const { monthlyIncomes, setMonthlyIncomes, handleSaveCalculation, selectedYear, setSelectedYear, allYearsData, entitlement } = useOutletContext();
    const effectiveTier = entitlement?.effective_tier || 'free';
    const [searchParams] = useSearchParams();
    const [currentMonth, setCurrentMonth] = useState(new Date().getMonth());
    // Initialize currentYear from selectedYear in context, fallback to current year
    const [currentYear, setCurrentYear] = useState(() => {
        if (selectedYear) {
            const yearIndex = YEAR_NAMES.findIndex(y => y === selectedYear);
            if (yearIndex !== -1) return yearIndex;
        }
        const currentYearStr = new Date().getFullYear().toString();
        return YEAR_NAMES.findIndex(y => y === currentYearStr);
    });
    const navigate = useNavigate();
    const [showToast, setShowToast] = useState(false);
    const [showError, setShowError] = useState(false);
    const [errorMessage, setErrorMessage] = useState('');
    const [errorIndexes, setErrorIndexes] = useState([]);
    const isInternalYearChange = useRef(false);
    const prevSelectedYear = useRef(selectedYear);

    // Update selectedYear when currentYear changes in InputDataPage (only if changed internally)
    useEffect(() => {
        if (isInternalYearChange.current) {
            const yearStr = YEAR_NAMES[currentYear];
            if (yearStr && yearStr !== selectedYear) {
                setSelectedYear(yearStr);
            }
            isInternalYearChange.current = false;
        }
    }, [currentYear, selectedYear, setSelectedYear]);

    // Sync currentYear with selectedYear when it changes externally (e.g., from Dashboard)
    // Also sync on initial mount to ensure data is loaded correctly
    useEffect(() => {
        const yearIndex = YEAR_NAMES.findIndex(y => y === selectedYear);
        if (yearIndex !== -1 && yearIndex !== currentYear) {
            setCurrentYear(yearIndex);
        }
        prevSelectedYear.current = selectedYear;
    }, [selectedYear, currentYear]);

    useEffect(() => {
        const monthParam = searchParams.get('month');
        if (monthParam !== null) {
            const monthIndex = parseInt(monthParam, 10);
            if (monthIndex >= 0 && monthIndex < 12) {
                setCurrentMonth(monthIndex);
            }
        }
    }, [searchParams]);

    const saveMutation = useMutation({
        mutationFn: async () => {
            const targetYear = YEAR_NAMES[currentYear];
            return handleSaveCalculation(targetYear);
        },
        onSuccess: () => {
            setShowToast(true);
            const newMonthlyIncomes = JSON.parse(JSON.stringify(monthlyIncomes));
            newMonthlyIncomes[currentMonth] = [{ hospital: '', source: '', amount: 0 }];
            setMonthlyIncomes(newMonthlyIncomes);
        }
    });

    const handleIncomeChange = (incomeIndex, field, value) => {
        const newMonthlyIncomes = JSON.parse(JSON.stringify(monthlyIncomes));
        const currentIncome = newMonthlyIncomes[currentMonth][incomeIndex];
        
        // Free tier enforcement: cek limit EDIT (mengubah amount/hospital) jika sudah 3 input
        const totalInputs = countTotalInputs(monthlyIncomes);
        const isFreeTier = effectiveTier === 'free';
        if (isFreeTier && totalInputs >= 3) {
            // Jika Free tier sudah punya 3 input, BLOKIR edit (ubah amount/hospital)
            // Tapi izinkan remove (dihandle di removeIncomeField)
            const check = canAddFreeTierInput(monthlyIncomes, { hospital: value || currentIncome.hospital, source: '', amount: parseAmount(value) || currentIncome.amount }, effectiveTier);
            if (!check.allowed) {
                setErrorMessage('Edit tidak diizinkan karena limit input');
                setShowError(true);
                return; // Block the edit
            }
        }
        
        if (field === 'amount') {
            const newAmount = parseAmount(value);
            // Free tier enforcement: cek limit saat amount diisi dari 0 atau kosong ke > 0
            if (newAmount > 0 && (!currentIncome.amount || currentIncome.amount === 0)) {
                const check = canAddFreeTierInput(monthlyIncomes, { hospital: currentIncome.hospital, source: currentIncome.source, amount: newAmount }, effectiveTier);
                if (!check.allowed && check.type === 'input_limit') {
                    setErrorMessage(check.reason);
                    setShowError(true);
                    return; // Block the change
                }
            }
            currentIncome.amount = newAmount;
        } else {
            // Free tier enforcement: cek limit RS saat ganti hospital
            if (field === 'hospital' && value) {
                const check = canAddFreeTierInput(monthlyIncomes, { hospital: value, source: '', amount: 0 }, effectiveTier);
                if (!check.allowed && check.type === 'hospital_limit') {
                    setErrorMessage(check.reason);
                    setShowError(true);
                    return; // Block the change
                }
            }
            currentIncome[field] = value;
        }
        setMonthlyIncomes(newMonthlyIncomes);
        // Clear error for this specific entry if it was previously marked as error
        if (errorIndexes.includes(incomeIndex)) {
            const newErrorIndexes = errorIndexes.filter(idx => idx !== incomeIndex);
            setErrorIndexes(newErrorIndexes);
            if (newErrorIndexes.length === 0) {
                setShowError(false);
                setErrorMessage('');
            }
        }
    };

    // Free tier enforcement: cek limit sebelum tambah field
    const handleAddIncomeField = () => {
        // Cek total input di SELURUH bulan (bukan cuma bulan aktif) untuk Free tier
        const check = canAddFreeTierInput(monthlyIncomes, { hospital: '', source: '', amount: 0 }, effectiveTier);
        if (!check.allowed) {
            setErrorMessage(check.reason);
            setShowError(true);
            return;
        }
        const newMonthlyIncomes = JSON.parse(JSON.stringify(monthlyIncomes));
        newMonthlyIncomes[currentMonth].push({ hospital: '', source: '', amount: 0 });
        setMonthlyIncomes(newMonthlyIncomes);
    };

    const addIncomeField = handleAddIncomeField;

    const removeIncomeField = (incomeIndex) => {
        const newMonthlyIncomes = JSON.parse(JSON.stringify(monthlyIncomes));
        if (newMonthlyIncomes[currentMonth].length > 1) {
            newMonthlyIncomes[currentMonth].splice(incomeIndex, 1);
            setMonthlyIncomes(newMonthlyIncomes);
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saveMutation.isPending) return;

        const validation = validateIncomesComplete(monthlyIncomes[currentMonth]);
        if (!validation.isValid) {
            setErrorMessage(validation.errorMessage);
            setErrorIndexes(validation.errorIndexes);
            setShowError(true);
            return;
        }

        setErrorIndexes([]);
        await saveMutation.mutateAsync();
    };

    return (
        <>
            <Toast
                show={showToast}
                message="Data berhasil disimpan."
                type="success"
                duration={500}
                onClose={() => {
                    setShowToast(false);
                    navigate('/app/riwayat');
                }}
            />
            <Toast
                show={showError}
                message={errorMessage}
                type="error"
                duration={3000}
                onClose={() => {
                    setShowError(false);
                    setErrorMessage('');
                    setErrorIndexes([]);
                }}
            />
            <form onSubmit={handleSubmit} className="bg-white p-6 sm:p-8 rounded-2xl shadow-md max-w-2xl mx-auto" aria-busy={saveMutation.isPending}>
                <h3 className="font-bold text-xl sm:text-2xl mb-6">Input Data Pajak Bulanan</h3>
                <div className="space-y-4 w-full">
                    <div className='flex gap-2 w-full'>
                        <div className='flex flex-1 flex-col gap-1'>
                            <label className="block text-gray-700 text-sm font-bold mb-2">Bulan</label>
                            <select value={currentMonth} onChange={(e) => setCurrentMonth(parseInt(e.target.value))} className="w-full p-3 bg-gray-50 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C89F74]">
                                {MONTH_NAMES.map((name, index) => <option key={index} value={index}>{name}</option>)}
                            </select>
                        </div>
                        <div className='flex flex-1 flex-col gap-1'>
                            <label className="block text-gray-700 text-sm font-bold mb-2">Tahun</label>
                            <select
                                value={currentYear}
                                onChange={(e) => {
                                    const newYearIndex = parseInt(e.target.value);
                                    isInternalYearChange.current = true;
                                    setCurrentYear(newYearIndex);
                                    // Clear errors
                                    setErrorIndexes([]);
                                    setShowError(false);
                                    setErrorMessage('');
                                }}
                                className="w-full p-3 bg-gray-50 border rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C89F74]"
                            >
                                {YEAR_NAMES.map((name, index) => <option key={index} value={index}>{name}</option>)}
                            </select>
                            <p className="text-xs text-gray-500 mt-1">Data akan disimpan untuk tahun {YEAR_NAMES[currentYear]}</p>
                        </div>
                    </div>
                    <IncomeEditor
                        key={`${selectedYear}-${currentMonth}`}
                        incomes={monthlyIncomes[currentMonth] || [{ hospital: '', source: '', amount: 0 }]}
                        hospitalList={HOSPITAL_LIST}
                        specialtyList={SPECIALTY_LIST}
                        onChange={handleIncomeChange}
                        onAdd={addIncomeField}
                        onRemove={removeIncomeField}
                        errorIndexes={errorIndexes}
                    />
                    <button type="submit" disabled={saveMutation.isPending} aria-live="polite" className={`w-full mt-4 bg-[#C89F74] hover:bg-[#b98e65] text-white font-bold py-3 px-4 rounded-lg focus:outline-none focus:shadow-outline transition-colors duration-300 ${saveMutation.isPending ? 'opacity-75 cursor-not-allowed hover:bg-[#C89F74]' : ''}`}>
                        {saveMutation.isPending ? (
                            <span className="flex items-center justify-center gap-2">
                                <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"></path>
                                </svg>
                                Menyimpan...
                            </span>
                        ) : (
                            'Simulasikan & Simpan'
                        )}
                    </button>
                </div>
            </form>
        </>
    );
}
