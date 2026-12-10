import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../supabaseClient';

const MONTH_ABBR = [
    'Jan.',
    'Feb.',
    'Mar.',
    'Apr.',
    'May',
    'June',
    'July',
    'Aug.',
    'Sept.',
    'Oct.',
    'Nov.',
    'Dec.',
];

function formatInvoiceLineDate(isoDateStr) {
    if (!isoDateStr) return '';
    const [y, m, d] = isoDateStr.split('-').map(Number);
    if (!y || !m || !d) return isoDateStr;
    return `${MONTH_ABBR[m - 1] || ''} ${d}, ${y}`;
}

function formatShortSlashDate(isoDateStr) {
    if (!isoDateStr) return '';
    const [y, m, d] = isoDateStr.split('-');
    if (!y || !m || !d) return isoDateStr;
    return `${m}/${d}/${y}`;
}

function formatFirstLastDriver(driverStr) {
    if (!driverStr) return '';
    if (!driverStr.includes(',')) return driverStr.trim();
    const [last, first] = driverStr.split(',');
    return `${(first || '').trim()} ${(last || '').trim()}`.trim();
}

function formatCurrency(val) {
    const num = Number(val || 0);
    return num.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

function getRowLineTotal(row) {
    const hrs = Number(row.time_hrs || 0);
    const rate = Number(row.rate_hr || 0);
    return row.total !== null && row.total !== undefined ? Number(row.total) : hrs * rate;
}

function getMonthRange(yearMonth) {
    const [year, month] = yearMonth.split('-').map(Number);
    const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
    const lastDay = new Date(year, month, 0).getDate();
    const endDate = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const periodLabel = `${String(month).padStart(2, '0')}/01/${year} - ${String(month).padStart(2, '0')}/${String(lastDay).padStart(2, '0')}/${year}`;
    return { startDate, endDate, periodLabel };
}

function normalizeSchoolKey(val) {
    if (!val) return '';
    return String(val)
        .toLowerCase()
        .replace(/\b(es|ms|hs|as|elementary|middle|high|school|academy|center)\b/g, '')
        .replace(/[^a-z0-9]/g, '')
        .trim();
}

function findSchoolRecord(schoolInfoList, tripSchoolValue) {
    if (!tripSchoolValue || !schoolInfoList || schoolInfoList.length === 0) return null;
    const raw = String(tripSchoolValue).trim();
    const rawLower = raw.toLowerCase();

    // 1. Exact match on school_number, alternate_id, or school_name
    const exactMatch = schoolInfoList.find(
        (s) =>
            String(s.school_number || '').trim().toLowerCase() === rawLower ||
            String(s.alternate_id || '').trim().toLowerCase() === rawLower ||
            String(s.school_name || '').trim().toLowerCase() === rawLower
    );
    if (exactMatch) return exactMatch;

    // 2. Normalized fallback (handles e.g. "Andrew Jackson Elementary ES" vs "Andrew Jackson Elementary")
    const targetNorm = normalizeSchoolKey(raw);
    if (!targetNorm) return null;

    return (
        schoolInfoList.find((s) => normalizeSchoolKey(s.school_name) === targetNorm) ||
        null
    );
}

function formatSchoolAddress(schoolRecord) {
    if (!schoolRecord) return '';
    const streetLine = [schoolRecord.street_number, schoolRecord.street_name]
        .filter(Boolean)
        .join(' ')
        .trim();
    const cityStateZip = [
        schoolRecord.province ? 'Jackson,' : '',
        schoolRecord.province,
        schoolRecord.postal_code,
    ]
        .filter(Boolean)
        .join(' ')
        .trim();

    return [streetLine, cityStateZip].filter(Boolean).join(', ');
}

function buildSchoolPacket(schoolName, rows, schoolDetails = null) {
    const tripMap = new Map();
    let totalHours = 0;
    let grandTotal = 0;

    const normalizedRows = rows.map((row) => {
        const hrs = Number(row.time_hrs || 0);
        const rate = Number(row.rate_hr || 0);
        const lineTotal = getRowLineTotal(row);

        totalHours += hrs;
        grandTotal += lineTotal;

        const key = `${row.req_num}|${row.trip_date}|${row.school}`;
        if (!tripMap.has(key)) {
            tripMap.set(key, {
                key,
                school: row.school,
                trip_date: row.trip_date,
                req_num: row.req_num,
                description: row.description || '',
                from_loc: row.from_loc || '',
                to_loc: row.to_loc || '',
                items: [],
                blockTotal: 0,
            });
        }
        const block = tripMap.get(key);
        block.items.push({ ...row, lineTotal });
        block.blockTotal += lineTotal;

        return { ...row, hrs, rate, lineTotal };
    });

    return {
        school: schoolName,
        schoolDetails,
        rows: normalizedRows,
        tripBlocks: Array.from(tripMap.values()),
        totalHours,
        grandTotal,
    };
}

export default function FieldTripInvoiceGenerator() {
    const [entries, setEntries] = useState([]);
    const [schoolInfoList, setSchoolInfoList] = useState([]);
    const [loading, setLoading] = useState(true);
    const [errorMsg, setErrorMsg] = useState(null);

    const [selectedSchool, setSelectedSchool] = useState('');
    const [selectedMonth, setSelectedMonth] = useState('2026-09');
    const [bulkAllSchools, setBulkAllSchools] = useState(false);

    // Editable invoice header fields (attnContact overrides book_keeper when filled)
    const [invoiceNumber, setInvoiceNumber] = useState('');
    const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
    const [attnContact, setAttnContact] = useState('');
    const [customerId, setCustomerId] = useState('');
    const [includeBackupPage, setIncludeBackupPage] = useState(true);

    useEffect(() => {
        let active = true;
        async function loadData() {
            setLoading(true);
            setErrorMsg(null);

            const [entriesRes, schoolsRes] = await Promise.all([
                supabase
                    .from('field_trip_entries')
                    .select('*')
                    .order('trip_date', { ascending: true })
                    .order('req_num', { ascending: true }),
                supabase
                    .from('school_info')
                    .select('*')
                    .order('school_name', { ascending: true }),
            ]);

            if (!active) return;

            if (entriesRes.error) {
                setErrorMsg(entriesRes.error.message);
            } else {
                const rows = entriesRes.data || [];
                setEntries(rows);
                const firstSchool =
                    rows.find((r) => r.school && getRowLineTotal(r) > 0)?.school ||
                    rows.find((r) => r.school)?.school ||
                    '';
                setSelectedSchool((prev) => prev || firstSchool);
            }

            if (!schoolsRes.error && schoolsRes.data) {
                setSchoolInfoList(schoolsRes.data);
            }

            setLoading(false);
        }
        loadData();
        return () => {
            active = false;
        };
    }, []);

    const schools = useMemo(() => {
        const set = new Set(entries.map((r) => r.school).filter(Boolean));
        return Array.from(set).sort((a, b) => a.localeCompare(b));
    }, [entries]);

    const availableMonths = useMemo(() => {
        const set = new Set(
            entries
                .map((r) => (r.trip_date ? r.trip_date.slice(0, 7) : null))
                .filter(Boolean)
        );
        set.add('2026-09');
        return Array.from(set).sort().reverse();
    }, [entries]);

    const { startDate, endDate, periodLabel } = useMemo(
        () => getMonthRange(selectedMonth || '2026-09'),
        [selectedMonth]
    );

    // Exclude $0 entries from invoicing while keeping records intact in Supabase
    const monthRows = useMemo(() => {
        if (!selectedMonth) return [];
        return entries.filter(
            (r) =>
                r.trip_date &&
                r.trip_date >= startDate &&
                r.trip_date <= endDate &&
                getRowLineTotal(r) > 0
        );
    }, [entries, selectedMonth, startDate, endDate]);

    const packetsToRender = useMemo(() => {
        if (bulkAllSchools) {
            const bySchool = new Map();
            monthRows.forEach((row) => {
                if (!row.school) return;
                if (!bySchool.has(row.school)) {
                    bySchool.set(row.school, []);
                }
                bySchool.get(row.school).push(row);
            });
            return Array.from(bySchool.entries())
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([schoolName, rows]) =>
                    buildSchoolPacket(
                        schoolName,
                        rows,
                        findSchoolRecord(schoolInfoList, schoolName)
                    )
                )
                .filter((pkt) => pkt.rows.length > 0);
        }

        if (!selectedSchool) return [];
        const singleSchoolRows = monthRows.filter((r) => r.school === selectedSchool);
        if (singleSchoolRows.length === 0) return [];
        return [
            buildSchoolPacket(
                selectedSchool,
                singleSchoolRows,
                findSchoolRecord(schoolInfoList, selectedSchool)
            ),
        ];
    }, [bulkAllSchools, monthRows, selectedSchool, schoolInfoList]);

    const summaryStats = useMemo(() => {
        let lineCount = 0;
        let tripCount = 0;
        let totalAmount = 0;
        packetsToRender.forEach((pkt) => {
            lineCount += pkt.rows.length;
            tripCount += pkt.tripBlocks.length;
            totalAmount += pkt.grandTotal;
        });
        return { lineCount, tripCount, totalAmount };
    }, [packetsToRender]);

    const triggerPrint = () => {
        setTimeout(() => {
            window.print();
        }, 50);
    };

    const handlePrintCurrent = () => {
        triggerPrint();
    };

    const handleBulkPrintAllSchools = () => {
        setBulkAllSchools(true);
        triggerPrint();
    };

    const handleExportCsv = () => {
        const exportRows = packetsToRender.flatMap((pkt) =>
            pkt.rows.map((r) => ({
                ...r,
                _schoolDetails: pkt.schoolDetails,
            }))
        );
        if (!exportRows.length) return;
        const headers = [
            'invoice_number',
            'invoice_date',
            'school',
            'school_address',
            'school_phone',
            'book_keeper',
            'trip_date',
            'req_num',
            'description',
            'from_loc',
            'to_loc',
            'veh_num',
            'driver',
            'veh_type',
            'time_hrs',
            'rate_hr',
            'total',
        ];
        const escapeCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const lines = [
            headers.join(','),
            ...exportRows.map((r) =>
                [
                    invoiceNumber,
                    invoiceDate,
                    r._schoolDetails?.school_name || r.school,
                    formatSchoolAddress(r._schoolDetails),
                    r._schoolDetails?.phone || '',
                    attnContact || r._schoolDetails?.book_keeper || '',
                    r.trip_date,
                    r.req_num,
                    r.description,
                    r.from_loc,
                    r.to_loc,
                    r.veh_num,
                    r.driver,
                    r.veh_type,
                    r.time_hrs,
                    r.rate_hr,
                    r.total,
                ]
                    .map(escapeCsv)
                    .join(',')
            ),
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        const scopeSlug = bulkAllSchools
            ? 'all_schools'
            : selectedSchool.replace(/[^a-z0-9]+/gi, '_').toLowerCase();
        link.href = url;
        link.download = `invoice_${scopeSlug}_${selectedMonth}.csv`;
        link.click();
        URL.revokeObjectURL(url);
    };

    return (
        <div className="space-y-6 print:space-y-0">
            <style>{`
        @media print {
          html, body {
            background: #ffffff !important;
            color: #000000 !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          body * {
            visibility: hidden;
          }
          #field-trip-invoice-print-root,
          #field-trip-invoice-print-root * {
            visibility: visible;
          }
          #field-trip-invoice-print-root {
            position: absolute;
            left: 0;
            top: 0;
            width: 100% !important;
            max-width: 100% !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
            box-shadow: none !important;
            background: #ffffff !important;
            color: #000000 !important;
          }
          .no-print {
            display: none !important;
          }
          .invoice-page-break {
            page-break-before: always !important;
            break-before: page !important;
            border-top: none !important;
          }
          @page {
            size: letter portrait;
            margin: 0.4in;
          }
        }
      `}</style>

            {/* Controls Bar (hidden when printing) */}
            <div className="no-print rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-lg font-semibold">Monthly School Field Trip Invoice</h2>
                        <p className="text-sm text-slate-400">
                            {bulkAllSchools
                                ? `Bulk mode active: generating billable invoices for all schools in ${selectedMonth} ($0 entries excluded).`
                                : 'Select a school and billing month to generate the 2-page printable invoice and trip backup ($0 entries excluded).'}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setBulkAllSchools((prev) => !prev)}
                            className={`rounded-lg border px-3.5 py-2 text-sm font-medium transition ${bulkAllSchools
                                    ? 'border-amber-500 bg-amber-600/20 text-amber-200 hover:bg-amber-600/30'
                                    : 'border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700'
                                }`}
                        >
                            {bulkAllSchools ? 'Single School View' : 'All Schools View'}
                        </button>
                        <button
                            type="button"
                            onClick={handleExportCsv}
                            disabled={!summaryStats.lineCount}
                            className="rounded-lg border border-slate-600 bg-slate-800 px-3.5 py-2 text-sm font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-40"
                        >
                            Export CSV
                        </button>
                        <button
                            type="button"
                            onClick={handleBulkPrintAllSchools}
                            disabled={!monthRows.length}
                            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                        >
                            Bulk Print All Schools
                        </button>
                        <button
                            type="button"
                            onClick={handlePrintCurrent}
                            disabled={!summaryStats.lineCount}
                            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-40"
                        >
                            Print / Save PDF
                        </button>
                    </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
                    <div className="lg:col-span-2">
                        <label className="block text-xs font-medium text-slate-300 mb-1">School</label>
                        <select
                            value={selectedSchool}
                            disabled={bulkAllSchools}
                            onChange={(e) => setSelectedSchool(e.target.value)}
                            className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white disabled:opacity-50"
                        >
                            {schools.map((s) => (
                                <option key={s} value={s}>
                                    {s}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">Billing Month</label>
                        <select
                            value={selectedMonth}
                            onChange={(e) => setSelectedMonth(e.target.value)}
                            className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                        >
                            {availableMonths.map((m) => (
                                <option key={m} value={m}>
                                    {m}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">Invoice #</label>
                        <input
                            type="text"
                            value={invoiceNumber}
                            onChange={(e) => setInvoiceNumber(e.target.value)}
                            placeholder="e.g. 906"
                            className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">Invoice Date</label>
                        <input
                            type="date"
                            value={invoiceDate}
                            onChange={(e) => setInvoiceDate(e.target.value)}
                            className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                            ATTN / Bookkeeper Override
                        </label>
                        <input
                            type="text"
                            value={attnContact}
                            onChange={(e) => setAttnContact(e.target.value)}
                            placeholder="Auto from school_info"
                            className="w-full rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm text-white"
                        />
                    </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-1 text-xs text-slate-400">
                    <div className="flex items-center gap-4">
                        <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={includeBackupPage}
                                onChange={(e) => setIncludeBackupPage(e.target.checked)}
                                className="rounded border-slate-600 bg-slate-800"
                            />
                            Include Page 2 Detailed Trip Backup
                        </label>
                        <span>
                            Customer ID:{' '}
                            <input
                                type="text"
                                value={customerId}
                                onChange={(e) => setCustomerId(e.target.value)}
                                placeholder="Optional"
                                className="ml-1 w-28 rounded border border-slate-700 bg-slate-800 px-2 py-0.5 text-xs text-white"
                            />
                        </span>
                    </div>
                    <div>
                        {loading
                            ? 'Loading trips...'
                            : `${packetsToRender.length} school packet(s) • ${summaryStats.lineCount} billable line item(s) across ${summaryStats.tripCount} trip(s) • Total: $${formatCurrency(summaryStats.totalAmount)}`}
                    </div>
                </div>

                {errorMsg && (
                    <div className="rounded-lg border border-red-700 bg-red-950/60 p-3 text-sm text-red-200">
                        Error loading entries: {errorMsg}
                    </div>
                )}
            </div>

            {/* Printable Document (1 or more school packets) */}
            <div
                id="field-trip-invoice-print-root"
                className="mx-auto max-w-4xl bg-white text-black shadow-md border border-slate-300"
            >
                {packetsToRender.length === 0 ? (
                    <div className="p-8 text-center text-sm text-slate-500">
                        No billable field trip entries (&gt;$0.00) found for{' '}
                        {bulkAllSchools ? 'any school' : selectedSchool || 'this school'} in{' '}
                        {selectedMonth}.
                    </div>
                ) : (
                    packetsToRender.map((pkt, pktIdx) => {
                        const info = pkt.schoolDetails;
                        const displaySchoolName = info?.school_name || pkt.school;
                        const formattedAddress = formatSchoolAddress(info);
                        const phone = info?.phone || '';
                        const effectiveAttn = attnContact.trim() || info?.book_keeper || '';

                        return (
                            <div
                                key={pkt.school}
                                className={
                                    pktIdx > 0 ? 'invoice-page-break border-t-4 border-slate-400' : ''
                                }
                            >
                                {/* PAGE 1: INVOICE COVER SHEET */}
                                <section className="p-6 print:p-2">
                                    <div className="flex items-start justify-between gap-6 border-b-2 border-slate-800 pb-4">
                                        <div className="flex items-start gap-4">
                                            <img
                                                src="/jmcsslogo.png"
                                                alt="Jackson-Madison County Schools Logo"
                                                className="h-16 w-16 object-contain shrink-0"
                                            />
                                            <div className="text-xs leading-snug">
                                                <div className="text-base font-bold text-slate-900">
                                                    Jackson-Madison County Schools
                                                </div>
                                                <div className="font-semibold text-slate-800">
                                                    Transportation Department
                                                </div>
                                                <div>59 Harts Bridge Road West</div>
                                                <div>Jackson, TN 38301</div>
                                                <div>Phone: (731) 988-3890</div>
                                            </div>
                                        </div>

                                        <div className="w-56 shrink-0">
                                            <div className="text-right text-2xl font-extrabold tracking-wide text-slate-900 mb-2">
                                                INVOICE
                                            </div>
                                            <table className="w-full border-collapse border border-slate-400 text-xs">
                                                <thead>
                                                    <tr className="bg-slate-100">
                                                        <th className="border border-slate-400 px-2 py-1 text-left font-semibold">
                                                            INVOICE #
                                                        </th>
                                                        <th className="border border-slate-400 px-2 py-1 text-left font-semibold">
                                                            DATE
                                                        </th>
                                                    </tr>
                                                </thead>
                                                <tbody>
                                                    <tr>
                                                        <td className="border border-slate-400 px-2 py-1.5 font-medium">
                                                            {invoiceNumber || '—'}
                                                        </td>
                                                        <td className="border border-slate-400 px-2 py-1.5">
                                                            {formatShortSlashDate(invoiceDate)}
                                                        </td>
                                                    </tr>
                                                    <tr className="bg-slate-100">
                                                        <th className="border border-slate-400 px-2 py-1 text-left font-semibold">
                                                            CUSTOMER ID
                                                        </th>
                                                        <th className="border border-slate-400 px-2 py-1 text-left font-semibold">
                                                            TERMS
                                                        </th>
                                                    </tr>
                                                    <tr>
                                                        <td className="border border-slate-400 px-2 py-1.5">
                                                            {customerId || info?.school_number || '—'}
                                                        </td>
                                                        <td className="border border-slate-400 px-2 py-1.5">Net 30</td>
                                                    </tr>
                                                </tbody>
                                            </table>
                                        </div>
                                    </div>

                                    {/* BILL TO Block (Populated from school_info) */}
                                    <div className="mt-4 mb-5 text-xs leading-relaxed">
                                        <div className="font-bold uppercase tracking-wider text-slate-600 mb-1">
                                            BILL TO
                                        </div>
                                        <div className="text-sm font-bold uppercase text-slate-900">
                                            {displaySchoolName}
                                        </div>
                                        {formattedAddress && (
                                            <div className="uppercase text-slate-800">{formattedAddress}</div>
                                        )}
                                        {phone && (
                                            <div className="text-slate-800">Phone: {phone}</div>
                                        )}
                                        {effectiveAttn && (
                                            <div className="uppercase text-slate-800">
                                                ATTN: {effectiveAttn}
                                            </div>
                                        )}
                                        <div className="text-slate-600 mt-1">
                                            Billing Period: {periodLabel}
                                        </div>
                                    </div>

                                    {/* Main Line-Item Summary Table */}
                                    <table className="w-full border-collapse border border-slate-400 text-xs">
                                        <thead>
                                            <tr className="bg-slate-200 text-slate-900">
                                                <th className="border border-slate-400 px-3 py-2 text-left font-bold">
                                                    DESCRIPTION
                                                </th>
                                                <th className="border border-slate-400 px-3 py-2 text-right font-bold w-20">
                                                    HOURS
                                                </th>
                                                <th className="border border-slate-400 px-3 py-2 text-right font-bold w-24">
                                                    RATE
                                                </th>
                                                <th className="border border-slate-400 px-3 py-2 text-right font-bold w-28">
                                                    AMOUNT
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {pkt.rows.map((row) => {
                                                const driverFirstLast = formatFirstLastDriver(row.driver);
                                                const descText = `${formatInvoiceLineDate(row.trip_date)} - Trip #${row.req_num} - ${driverFirstLast}, bus ${row.veh_num}`;

                                                return (
                                                    <tr
                                                        key={
                                                            row.id ||
                                                            `${row.req_num}-${row.veh_num}-${row.driver}`
                                                        }
                                                    >
                                                        <td className="border border-slate-400 px-3 py-1.5">
                                                            {descText}
                                                        </td>
                                                        <td className="border border-slate-400 px-3 py-1.5 text-right tabular-nums">
                                                            {row.hrs}
                                                        </td>
                                                        <td className="border border-slate-400 px-3 py-1.5 text-right tabular-nums">
                                                            {formatCurrency(row.rate)}
                                                        </td>
                                                        <td className="border border-slate-400 px-3 py-1.5 text-right tabular-nums">
                                                            {formatCurrency(row.lineTotal)}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>

                                    {/* Footer Note + Subtotal / Total Block */}
                                    <div className="mt-5 flex items-start justify-between gap-6 text-xs">
                                        <div className="w-[62%] space-y-2.5">
                                            <div className="italic font-medium text-slate-800">
                                                Thank you for your business!
                                            </div>
                                            <div className="border-t border-slate-300 pt-2 leading-snug text-slate-800">
                                                <div className="font-semibold">Please send payment:</div>
                                                <div>
                                                    Jackson - Madison Co. Board of Education: Attn: Kelli Pierce, 310
                                                    North Parkway Jackson, Tn. 38305
                                                </div>
                                            </div>
                                        </div>

                                        <table className="w-[34%] border-collapse border border-slate-400 text-xs">
                                            <tbody>
                                                <tr>
                                                    <td className="border border-slate-400 px-3 py-1.5 font-bold bg-slate-100">
                                                        SUBTOTAL
                                                    </td>
                                                    <td className="border border-slate-400 px-3 py-1.5 text-right font-semibold tabular-nums">
                                                        {formatCurrency(pkt.grandTotal)}
                                                    </td>
                                                </tr>
                                                <tr>
                                                    <td className="border border-slate-400 px-3 py-2 font-extrabold bg-slate-200 text-sm">
                                                        TOTAL
                                                    </td>
                                                    <td className="border border-slate-400 px-3 py-2 text-right font-extrabold tabular-nums text-sm">
                                                        ${formatCurrency(pkt.grandTotal)}
                                                    </td>
                                                </tr>
                                            </tbody>
                                        </table>
                                    </div>
                                </section>

                                {/* PAGE 2: DETAILED FIELD TRIP BACKUP */}
                                {includeBackupPage && (
                                    <section className="invoice-page-break border-t-2 border-dashed border-slate-400 p-6 print:p-2">
                                        <div className="flex items-center justify-between border-b border-slate-400 pb-3 mb-4">
                                            <div className="flex items-center gap-3">
                                                <img
                                                    src="/jmcsslogo.png"
                                                    alt="JMCSS Logo"
                                                    className="h-10 w-10 object-contain shrink-0"
                                                />
                                                <div>
                                                    <h3 className="text-sm font-bold text-slate-900">
                                                        Detailed Field Trip Backup — {displaySchoolName}
                                                    </h3>
                                                    <div className="text-xs text-slate-600">
                                                        Invoice Period: {periodLabel}
                                                        {invoiceNumber ? ` • Invoice #${invoiceNumber}` : ''}
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="text-xs font-semibold text-slate-700">
                                                Total Hours: {pkt.totalHours.toFixed(2)} hrs
                                            </div>
                                        </div>

                                        <div className="space-y-4">
                                            {pkt.tripBlocks.map((block) => (
                                                <div
                                                    key={block.key}
                                                    className="rounded border border-slate-300 p-3 text-xs space-y-2 break-inside-avoid"
                                                >
                                                    <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-slate-900">
                                                        <span>
                                                            Trip Date: {formatShortSlashDate(block.trip_date)}{' '}
                                                            &nbsp;|&nbsp; Req. #: {block.req_num}
                                                        </span>
                                                        <span>Trip Total: ${formatCurrency(block.blockTotal)}</span>
                                                    </div>

                                                    {block.description && (
                                                        <div className="text-slate-800">
                                                            <span className="font-semibold">Trip Description:</span>{' '}
                                                            {block.description}
                                                        </div>
                                                    )}

                                                    {(block.from_loc || block.to_loc) && (
                                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700">
                                                            <div>
                                                                <span className="font-semibold">From:</span>{' '}
                                                                {block.from_loc || '—'}
                                                            </div>
                                                            <div>
                                                                <span className="font-semibold">To:</span>{' '}
                                                                {block.to_loc || '—'}
                                                            </div>
                                                        </div>
                                                    )}

                                                    <table className="w-full border-collapse border border-slate-300 mt-1">
                                                        <thead>
                                                            <tr className="bg-slate-100 text-slate-800">
                                                                <th className="border border-slate-300 px-2 py-1 text-left">
                                                                    Veh. #
                                                                </th>
                                                                <th className="border border-slate-300 px-2 py-1 text-left">
                                                                    Driver
                                                                </th>
                                                                <th className="border border-slate-300 px-2 py-1 text-left">
                                                                    Veh. Type
                                                                </th>
                                                                <th className="border border-slate-300 px-2 py-1 text-right">
                                                                    Time
                                                                </th>
                                                                <th className="border border-slate-300 px-2 py-1 text-right">
                                                                    Rate/Hr
                                                                </th>
                                                                <th className="border border-slate-300 px-2 py-1 text-right">
                                                                    Total
                                                                </th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {block.items.map((item, idx) => (
                                                                <tr key={item.id || idx}>
                                                                    <td className="border border-slate-300 px-2 py-1">
                                                                        {item.veh_num}
                                                                    </td>
                                                                    <td className="border border-slate-300 px-2 py-1">
                                                                        {item.driver}
                                                                    </td>
                                                                    <td className="border border-slate-300 px-2 py-1">
                                                                        {item.veh_type || 'Bus'}
                                                                    </td>
                                                                    <td className="border border-slate-300 px-2 py-1 text-right tabular-nums">
                                                                        {Number(item.time_hrs || 0).toFixed(2)}
                                                                    </td>
                                                                    <td className="border border-slate-300 px-2 py-1 text-right tabular-nums">
                                                                        ${formatCurrency(item.rate_hr)}
                                                                    </td>
                                                                    <td className="border border-slate-300 px-2 py-1 text-right tabular-nums">
                                                                        ${formatCurrency(item.lineTotal)}
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            ))}
                                        </div>

                                        <div className="mt-5 flex justify-end border-t border-slate-400 pt-3 text-sm font-bold text-slate-900">
                                            Grand Total: ${formatCurrency(pkt.grandTotal)}
                                        </div>
                                    </section>
                                )}
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}