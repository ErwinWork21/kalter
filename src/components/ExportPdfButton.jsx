import React from 'react';
import { Download, Lock } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { formatCurrency } from '../utils/formatters';

export default function ExportPdfButton({ dashboardSummary, selectedYear }) {
  const { entitlement } = useAuth();
  const effectiveTier = entitlement?.effective_tier || 'free';
  const isPro = effectiveTier === 'pro' || effectiveTier === 'grandfathered';

  const handleExport = () => {
    if (!isPro || !dashboardSummary) return;

    const { dashboard, riwayat } = dashboardSummary;
    const rincian = dashboard.rincianTahunan || {};

    // Generate clean HTML document for financial report export
    const reportWindow = window.open('', '_blank');
    if (!reportWindow) {
      alert('Pop-up diblokir oleh browser. Izinkan pop-up untuk mengunduh laporan PDF.');
      return;
    }

    const htmlContent = `
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="UTF-8">
        <title>Laporan Pajak Penghasilan PPh 21 Dokter - Tahun ${selectedYear}</title>
        <style>
          body { font-family: Arial, sans-serif; color: #333; margin: 40px; line-height: 1.5; }
          h1 { font-size: 22px; color: #1f2937; margin-bottom: 5px; }
          h2 { font-size: 16px; color: #4b5563; margin-top: 0; margin-bottom: 20px; border-bottom: 2px solid #C89F74; padding-bottom: 10px; }
          .meta { margin-bottom: 25px; font-size: 14px; color: #6b7280; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 25px; font-size: 13px; }
          th, td { border: 1px solid #d1d5db; padding: 8px 12px; text-align: left; }
          th { background-color: #f3f4f6; color: #1f2937; font-weight: bold; }
          td.text-right, th.text-right { text-align: right; }
          .summary-box { background-color: #fdfbf6; border: 1px solid #C89F74; padding: 15px; border-radius: 8px; margin-top: 20px; }
          .summary-row { display: flex; justify-content: space-between; margin-bottom: 8px; font-size: 14px; }
          .summary-row.total { font-weight: bold; font-size: 16px; border-top: 1px solid #C89F74; padding-top: 8px; color: #1f2937; }
          .footer { margin-top: 40px; font-size: 11px; text-align: center; color: #9ca3af; border-top: 1px solid #e5e7eb; padding-top: 15px; }
        </style>
      </head>
      <body>
        <h1>LAPORAN PERHITUNGAN PAJAK PPh 21 DOKTER</h1>
        <h2>Tahun Pajak: ${selectedYear}</h2>
        
        <div class="meta">
          <div><strong>Tanggal Cetak:</strong> ${new Date().toLocaleDateString('id-ID', { dateStyle: 'full' })}</div>
          <div><strong>Status Akun:</strong> Tier Pro (Eksklusif)</div>
        </div>

        <h3>Rincian Penghasilan Bulanan & Pemotongan</h3>
        <table>
          <thead>
            <tr>
              <th>Bulan</th>
              <th class="text-right">Penghasilan Bruto</th>
              <th class="text-right">DPP (50%)</th>
              <th class="text-right">PPh 21 Dipotong</th>
            </tr>
          </thead>
          <tbody>
            ${riwayat.map((item, idx) => `
              <tr>
                <td>Bulan ke-${idx + 1}</td>
                <td class="text-right">${formatCurrency(item.penghasilanBruto)}</td>
                <td class="text-right">${formatCurrency(item.dpp)}</td>
                <td class="text-right">${formatCurrency(item.pph21)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <div class="summary-box">
          <h3>Ringkasan Pajak Tahunan</h3>
          <div class="summary-row">
            <span>Total Penghasilan Bruto:</span>
            <span>${formatCurrency(rincian.totalPenghasilanBruto)}</span>
          </div>
          <div class="summary-row">
            <span>Total Angsuran Pajak (Kredit Pajak):</span>
            <span>${formatCurrency(rincian.totalKreditPajak)}</span>
          </div>
          <div class="summary-row total">
            <span>Sisa Kurang / (Lebih) Bayar Pajak:</span>
            <span>${formatCurrency(rincian.sisaBayarTahunan)}</span>
          </div>
        </div>

        <div class="footer">
          Dokumen ini digenerate secara otomatis oleh Kalkulator Dokter. Sah sebagai ringkasan laporan keuangan dan pajak pribadi.
        </div>

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
      </html>
    `;

    reportWindow.document.write(htmlContent);
    reportWindow.document.close();
  };

  if (!isPro) {
    return (
      <div className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-400 rounded-lg cursor-not-allowed select-none" title="Fitur eksklusif Tier Pro">
        <Lock className="w-4 h-4" />
        <span className="text-sm font-medium">Download Data Laporan (Pro)</span>
      </div>
    );
  }

  return (
    <button
      onClick={handleExport}
      className="flex items-center gap-2 px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg shadow-sm transition-colors cursor-pointer"
      title="Download Laporan Keuangan & Pajak format Terstruktur"
    >
      <Download className="w-4 h-4" />
      <span className="text-sm font-medium">Download Data Laporan (PDF)</span>
    </button>
  );
}
