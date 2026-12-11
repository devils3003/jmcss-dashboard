import React, { useEffect, useState, useMemo } from 'react';
import { supabase } from '../supabaseClient';

export default function McKinneyVentoInvoiceGenerator() {
    const [loading, setLoading] = useState(true);
    const [locking, setLocking] = useState(false);
    const [stipends, setStipends] = useState([]);
    const [staffMap, setStaffMap] = useState({});
    const [mvStudentMap, setMvStudentMap] = useState({});
    const [schoolMap, setSchoolMap] = useState({});
    const [stipendLinksMap, setStipendLinksMap] = useState({});

    // Invoice Controls
    const [selectedMonth, setSelectedMonth] = useState(() => {
        const now = new Date();
        const yyyy = now.getFullYear();
        const mm = String(now.getMonth() + 1).padStart(2, '0');
        return `${yyyy}-${mm}`;
    });
    const [useCustomRange, setUseCustomRange] = useState(false);
    const [customStart, setCustomStart] = useState('');
    const [customEnd, setCustomEnd] = useState('');
    const [billingStatusFilter, setBillingStatusFilter] = useState('unbilled'); // 'unbilled' | 'invoiced' | 'all'
    const [billingRate, setBillingRate] = useState(10.0);
    const [invoiceNumber, setInvoiceNumber] = useState('');
    const [invoiceNotes, setInvoiceNotes] = useState(
        'McKinney-Vento Out-of-Zone Student Transportation Stipend Reimbursement'
    );

    useEffect(() => {
        fetchInvoiceData();
    }, []);

    // Auto-generate a clean invoice number whenever the selected period changes
    useEffect(() => {
        if (!useCustomRange && selectedMonth) {
            setInvoiceNumber(`MV-${selectedMonth.replace('-', '')}`);
        } else if (useCustomRange && customStart) {
            setInvoiceNumber(`MV-${customStart.replaceAll('-', '')}`);
        }
    }, [selectedMonth, useCustomRange, customStart]);

    async function fetchInvoiceData() {
        setLoading(true);
        try {
            const [typeRes, staffRes, mvRes, schoolRes, linkRes] = await Promise.all([
                supabase.from('stipend_types').select('id, name'),
                supabase.from('staff').select('*'),
                supabase.from('mckinney_vento_students').select('*'),
                supabase.from('school_info').select('id, school_name, school_number'),
                supabase.from('employee_stipend_students').select('stipend_id, mv_student_id'),
            ]);

            // Find McKinney-Vento stipend_type_id (ID 3 or name match)
            let mvTypeIds = [3];
            if (typeRes.data) {
                const matched = typeRes.data
                    .filter((t) => t.name && t.name.toLowerCase().includes('mckinney'))
                    .map((t) => t.id);
                if (matched.length > 0) mvTypeIds = matched;
            }

            const stipendRes = await supabase
                .from('employee_stipends')
                .select('*')
                .in('stipend_type_id', mvTypeIds)
                .order('effective_date', { ascending: true })
                .order('id', { ascending: true });

            if (staffRes.data) {
                const map = {};
                staffRes.data.forEach((emp) => {
                    map[String(emp['Staff ID'])] = emp;
                });
                setStaffMap(map);
            }

            if (mvRes.data) {
                const map = {};
                mvRes.data.forEach((st) => {
                    map[String(st.id)] = st;
                });
                setMvStudentMap(map);
            }

            if (schoolRes.data) {
                const map = {};
                schoolRes.data.forEach((sch) => {
                    map[String(sch.id)] = sch;
                });
                setSchoolMap(map);
            }

            if (linkRes.data) {
                const map = {};
                linkRes.data.forEach((row) => {
                    const key = String(row.stipend_id);
                    if (!map[key]) map[key] = [];
                    map[key].push(row.mv_student_id);
                });
                setStipendLinksMap(map);
            }

            if (stipendRes.data) {
                setStipends(stipendRes.data);
            }
        } catch (err) {
            console.error('Error loading McKinney-Vento invoice data:', err);
        } finally {
            setLoading(false);
        }
    }

    // Filter stipends for selected month/range AND billing lock status
    const filteredEntries = useMemo(() => {
        return stipends.filter((item) => {
            const d = item.effective_date ? String(item.effective_date).trim() : '';
            if (!d) return false;

            if (useCustomRange) {
                if (customStart && d < customStart) return false;
                if (customEnd && d > customEnd) return false;
            } else if (selectedMonth && !d.startsWith(selectedMonth)) {
                return false;
            }

            const isInvoiced = Boolean(item.invoiced);
            if (billingStatusFilter === 'unbilled' && isInvoiced) return false;
            if (billingStatusFilter === 'invoiced' && !isInvoiced) return false;

            return true;
        });
    }, [stipends, selectedMonth, useCustomRange, customStart, customEnd, billingStatusFilter]);

    // IDs of currently visible unbilled entries eligible for locking
    const unbilledIds = useMemo(
        () => filteredEntries.filter((item) => !item.invoiced).map((item) => item.id),
        [filteredEntries]
    );

    // Enrich each stipend row with resolved driver, student names, and school names
    const invoiceLines = useMemo(() => {
        const rate = parseFloat(billingRate) || 0;
        return filteredEntries.map((item) => {
            const emp = staffMap[String(item.staff_id)];
            const driverName = emp
                ? `${emp['First Name'] || ''} ${emp['Last Name'] || ''}`.trim()
                : `Driver #${item.staff_id}`;

            const linkedStudentIds = stipendLinksMap[String(item.id)] || [];
            const studentDetails = linkedStudentIds.map((sid) => {
                const st = mvStudentMap[String(sid)];
                const sch = st ? schoolMap[String(st.school_id)] : null;
                return {
                    id: sid,
                    name: st ? st.student_name : 'Unknown Student',
                    schoolName: sch ? sch.school_name : 'Unassigned School',
                };
            });

            const uniqueSchools = [...new Set(studentDetails.map((s) => s.schoolName))];
            const qty = parseInt(item.quantity, 10) || 1;

            return {
                id: item.id,
                date: item.effective_date,
                driverName,
                staffId: item.staff_id,
                students: studentDetails,
                schoolsLabel: uniqueSchools.length > 0 ? uniqueSchools.join(', ') : '-',
                quantity: qty,
                rate,
                lineTotal: qty * rate,
                invoiced: Boolean(item.invoiced),
                invoiceNumber: item.invoice_number || '',
            };
        });
    }, [filteredEntries, staffMap, stipendLinksMap, mvStudentMap, schoolMap, billingRate]);

    // Totals & Student/School Rollup Summary
    const totalStipendCount = useMemo(
        () => invoiceLines.reduce((sum, line) => sum + line.quantity, 0),
        [invoiceLines]
    );

    const totalInvoiceAmount = useMemo(
        () => invoiceLines.reduce((sum, line) => sum + line.lineTotal, 0),
        [invoiceLines]
    );

    const studentRollup = useMemo(() => {
        const summary = {};
        invoiceLines.forEach((line) => {
            line.students.forEach((st) => {
                if (!summary[st.id]) {
                    summary[st.id] = {
                        name: st.name,
                        school: st.schoolName,
                        runCount: 0,
                    };
                }
                summary[st.id].runCount += line.quantity;
            });
        });
        return Object.values(summary).sort((a, b) => a.name.localeCompare(b.name));
    }, [invoiceLines]);

    const formatPeriodDisplay = () => {
        if (useCustomRange) {
            if (customStart && customEnd) return `${customStart} through ${customEnd}`;
            if (customStart) return `From ${customStart}`;
            if (customEnd) return `Through ${customEnd}`;
            return 'All Dates';
        }
        if (!selectedMonth) return 'All Dates';
        const [yr, mo] = selectedMonth.split('-').map(Number);
        const dateObj = new Date(yr, mo - 1, 1);
        return dateObj.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    };

    async function handleLockBatch() {
        if (unbilledIds.length === 0) return;

        const unbilledTotal = invoiceLines
            .filter((l) => !l.invoiced)
            .reduce((sum, l) => sum + l.lineTotal, 0);

        const confirmed = window.confirm(
            `Lock ${unbilledIds.length} stipend record(s) ($${unbilledTotal.toFixed(
                2
            )}) under Invoice #${invoiceNumber || 'MV-001'}?\n\nOnce locked, these entries will be protected from accidental edits and removed from the unbilled queue.`
        );
        if (!confirmed) return;

        setLocking(true);
        try {
            const { error } = await supabase
                .from('employee_stipends')
                .update({
                    invoiced: true,
                    invoiced_at: new Date().toISOString(),
                    invoice_number: invoiceNumber.trim() || null,
                })
                .in('id', unbilledIds);

            if (error) throw error;
            await fetchInvoiceData();
        } catch (err) {
            console.error('Error locking invoiced stipends:', err);
            alert('Failed to lock batch: ' + (err.message || 'Unknown error'));
        } finally {
            setLocking(false);
        }
    }

    const todayFormatted = new Date().toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
    });

    if (loading) {
        return (
            <div className="py-12 text-center text-slate-400 text-sm">
                Loading McKinney-Vento billing records...
            </div>
        );
    }

    return (
        <div className="text-slate-100 print:bg-white print:text-black">
            <style>{`
        @media print {
          @page {
            size: letter portrait;
            margin: 0.4in;
          }
          html, body {
            background: #ffffff !important;
            background-color: #ffffff !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          body * {
            visibility: hidden !important;
          }
          .mv-invoice-sheet,
          .mv-invoice-sheet * {
            visibility: visible !important;
          }
          .mv-invoice-sheet {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            max-width: 100% !important;
            background: #ffffff !important;
            background-color: #ffffff !important;
            color: #000000 !important;
            border: none !important;
            border-radius: 0 !important;
            box-shadow: none !important;
            padding: 0 !important;
            margin: 0 !important;
          }
          .mv-invoice-sheet * {
            color: #000000 !important;
            border-color: #cbd5e1 !important;
          }
          .mv-invoice-sheet .print-header-bg {
            background-color: #f1f5f9 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .mv-invoice-sheet table {
            width: 100% !important;
            border-collapse: collapse !important;
          }
          .mv-invoice-sheet tr {
            break-inside: avoid;
          }
        }
      `}</style>

            {/* Top Control Bar (Hidden when printing) */}
            <div className="no-print bg-slate-900 border border-slate-800 rounded-xl p-5 mb-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
                    <div>
                        <div className="flex items-center gap-2.5">
                            <h2 className="text-lg font-bold text-white">
                                McKinney-Vento Transportation Invoice Generator
                            </h2>
                            {billingStatusFilter === 'invoiced' && (
                                <span className="px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-amber-500/20 text-amber-300 border border-amber-500/40">
                                    Viewing Locked History
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-slate-400">
                            Generates Federal Programs reimbursement invoice billed by stipend count ($
                            {Number(billingRate).toFixed(2)}/stipend).
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
                        <button
                            type="button"
                            onClick={handleLockBatch}
                            disabled={unbilledIds.length === 0 || locking}
                            className="px-4 py-2 bg-amber-600 hover:bg-amber-500 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                            title={
                                unbilledIds.length === 0
                                    ? 'No unbilled records in current view to lock'
                                    : `Lock ${unbilledIds.length} unbilled record(s) as invoiced`
                            }
                        >
                            {locking
                                ? 'Locking...'
                                : `Mark Batch Invoiced & Lock (${unbilledIds.length})`}
                        </button>

                        <button
                            type="button"
                            onClick={() => window.print()}
                            disabled={invoiceLines.length === 0}
                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 text-white text-xs font-bold rounded-lg transition-colors cursor-pointer"
                        >
                            Print / Save Invoice PDF
                        </button>
                    </div>
                </div>

                <div className="flex flex-wrap items-end gap-4">
                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Billing Status
                        </label>
                        <select
                            value={billingStatusFilter}
                            onChange={(e) => setBillingStatusFilter(e.target.value)}
                            className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        >
                            <option value="unbilled">Unbilled Only (Default)</option>
                            <option value="invoiced">Already Invoiced (Locked)</option>
                            <option value="all">All Records</option>
                        </select>
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Date Mode
                        </label>
                        <select
                            value={useCustomRange ? 'custom' : 'month'}
                            onChange={(e) => setUseCustomRange(e.target.value === 'custom')}
                            className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        >
                            <option value="month">Billing Month</option>
                            <option value="custom">Custom Date Range</option>
                        </select>
                    </div>

                    {!useCustomRange ? (
                        <div>
                            <label className="block text-xs font-semibold text-slate-300 mb-1">
                                Billing Month
                            </label>
                            <input
                                type="month"
                                value={selectedMonth}
                                onChange={(e) => setSelectedMonth(e.target.value)}
                                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                            />
                        </div>
                    ) : (
                        <>
                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-1">
                                    Start Date
                                </label>
                                <input
                                    type="date"
                                    value={customStart}
                                    onChange={(e) => setCustomStart(e.target.value)}
                                    className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-semibold text-slate-300 mb-1">
                                    End Date
                                </label>
                                <input
                                    type="date"
                                    value={customEnd}
                                    onChange={(e) => setCustomEnd(e.target.value)}
                                    className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                                />
                            </div>
                        </>
                    )}

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Invoice #
                        </label>
                        <input
                            type="text"
                            value={invoiceNumber}
                            onChange={(e) => setInvoiceNumber(e.target.value)}
                            className="w-36 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        />
                    </div>

                    <div>
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Rate / Stipend ($)
                        </label>
                        <input
                            type="number"
                            step="0.01"
                            value={billingRate}
                            onChange={(e) => setBillingRate(e.target.value)}
                            className="w-28 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        />
                    </div>

                    <div className="flex-1 min-w-56">
                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                            Invoice Memo / Description
                        </label>
                        <input
                            type="text"
                            value={invoiceNotes}
                            onChange={(e) => setInvoiceNotes(e.target.value)}
                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                        />
                    </div>
                </div>
            </div>

            {/* Printable White Invoice Sheet */}
            <div className="mv-invoice-sheet bg-white text-slate-900 rounded-xl shadow-xl p-8 max-w-4xl mx-auto border border-slate-200">
                {/* Header */}
                <div className="flex items-start justify-between gap-4 border-b-2 border-slate-800 pb-5 mb-6">
                    <div className="flex items-center gap-4">
                        <img
                            src="/jmcsslogo.png"
                            alt="JMCSS Logo"
                            className="h-16 w-auto object-contain"
                        />
                        <div>
                            <h1 className="text-xl font-extrabold tracking-tight text-slate-900 uppercase">
                                Jackson-Madison County School System
                            </h1>
                            <p className="text-sm font-semibold text-slate-700">
                                Transportation Department
                            </p>
                            <p className="text-xs text-slate-500">
                                310 North Parkway • Jackson, TN 38305
                            </p>
                        </div>
                    </div>

                    <div className="text-right shrink-0 whitespace-nowrap">
                        <span className="print-header-bg inline-block px-3 py-1 bg-slate-900 text-white print:bg-slate-100 print:text-slate-900 print:border print:border-slate-400 text-xs font-bold uppercase tracking-wider rounded mb-2">
                            Departmental Invoice
                        </span>
                        <p className="text-xs text-slate-600">
                            <span className="font-bold text-slate-900">Invoice #:</span>{' '}
                            {invoiceNumber || 'MV-001'}
                        </p>
                        <p className="text-xs text-slate-600">
                            <span className="font-bold text-slate-900">Invoice Date:</span>{' '}
                            {todayFormatted}
                        </p>
                        <p className="text-xs text-slate-600">
                            <span className="font-bold text-slate-900">Service Period:</span>{' '}
                            {formatPeriodDisplay()}
                        </p>
                    </div>
                </div>

                {/* Bill To / Remit Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-6">
                    <div className="print-header-bg bg-slate-50 border border-slate-200 rounded-lg p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                            Bill To
                        </p>
                        <p className="text-sm font-bold text-slate-900">Yvette Nesbit</p>
                        <p className="text-xs font-semibold text-slate-700">
                            Central Office — Federal Programs
                        </p>
                        <p className="text-xs text-slate-600">
                            Jackson-Madison County School System
                        </p>
                    </div>

                    <div className="print-header-bg bg-slate-50 border border-slate-200 rounded-lg p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                            Billing Summary
                        </p>
                        <p className="text-xs text-slate-700 mb-1">{invoiceNotes}</p>
                        <div className="flex justify-between text-xs pt-1 border-t border-slate-200">
                            <span className="font-semibold text-slate-700">
                                Total McKinney-Vento Stipends:
                            </span>
                            <span className="font-bold text-slate-900">{totalStipendCount}</span>
                        </div>
                        <div className="flex justify-between text-xs mt-0.5">
                            <span className="font-semibold text-slate-700">
                                Reimbursement Rate per Stipend:
                            </span>
                            <span className="font-bold text-slate-900">
                                ${Number(billingRate).toFixed(2)}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Itemized Stipend Log Table */}
                {invoiceLines.length === 0 ? (
                    <div className="py-10 text-center border border-dashed border-slate-300 rounded-lg text-sm text-slate-500">
                        {billingStatusFilter === 'unbilled'
                            ? `No unbilled McKinney-Vento stipends found for ${formatPeriodDisplay()}.`
                            : `No McKinney-Vento stipends logged for ${formatPeriodDisplay()}.`}
                    </div>
                ) : (
                    <>
                        <table className="w-full text-left text-xs border-collapse mb-6">
                            <thead>
                                <tr className="print-header-bg bg-slate-100 border-y-2 border-slate-800 text-slate-800 uppercase text-[11px]">
                                    <th className="py-2 px-2.5">Date</th>
                                    <th className="py-2 px-2.5">Student(s)</th>
                                    <th className="py-2 px-2.5">School(s)</th>
                                    <th className="py-2 px-2.5">Driver</th>
                                    <th className="py-2 px-2.5 text-center">Stipends</th>
                                    <th className="py-2 px-2.5 text-right">Rate</th>
                                    <th className="py-2 px-2.5 text-right">Amount</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                                {invoiceLines.map((line) => (
                                    <tr key={line.id}>
                                        <td className="py-2 px-2.5 whitespace-nowrap font-medium text-slate-800">
                                            {line.date}
                                        </td>
                                        <td className="py-2 px-2.5 text-slate-900 font-semibold">
                                            {line.students.length > 0 ? (
                                                line.students.map((s) => s.name).join('; ')
                                            ) : (
                                                <span className="text-slate-400 italic">
                                                    No student linked
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-2 px-2.5 text-slate-700">
                                            {line.schoolsLabel}
                                        </td>
                                        <td className="py-2 px-2.5 text-slate-800">
                                            {line.driverName}
                                        </td>
                                        <td className="py-2 px-2.5 text-center font-semibold text-slate-900">
                                            {line.quantity}
                                        </td>
                                        <td className="py-2 px-2.5 text-right text-slate-700">
                                            ${line.rate.toFixed(2)}
                                        </td>
                                        <td className="py-2 px-2.5 text-right font-bold text-slate-900">
                                            ${line.lineTotal.toFixed(2)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="print-header-bg bg-slate-100 border-t-2 border-slate-800 font-bold text-slate-900">
                                    <td colSpan="4" className="py-2.5 px-2.5 text-right uppercase text-xs">
                                        Total Due — Federal Programs:
                                    </td>
                                    <td className="py-2.5 px-2.5 text-center text-xs">
                                        {totalStipendCount}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right text-xs">
                                        ${Number(billingRate).toFixed(2)}
                                    </td>
                                    <td className="py-2.5 px-2.5 text-right text-sm">
                                        ${totalInvoiceAmount.toFixed(2)}
                                    </td>
                                </tr>
                            </tfoot>
                        </table>

                        {/* Student Breakdown Summary Box */}
                        {studentRollup.length > 0 && (
                            <div className="mb-8">
                                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
                                    Student Ridership Summary ({studentRollup.length}{' '}
                                    {studentRollup.length === 1 ? 'Student' : 'Students'})
                                </h3>
                                <table className="w-full text-left text-xs border border-slate-200">
                                    <thead>
                                        <tr className="print-header-bg bg-slate-50 border-b border-slate-200 text-slate-700">
                                            <th className="py-1.5 px-2.5">Student Name</th>
                                            <th className="py-1.5 px-2.5">Assigned School</th>
                                            <th className="py-1.5 px-2.5 text-center">
                                                Stipend Runs Participated
                                            </th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-200">
                                        {studentRollup.map((st, idx) => (
                                            <tr key={idx}>
                                                <td className="py-1.5 px-2.5 font-medium text-slate-900">
                                                    {st.name}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-slate-700">
                                                    {st.school}
                                                </td>
                                                <td className="py-1.5 px-2.5 text-center font-semibold text-slate-800">
                                                    {st.runCount}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </>
                )}

                {/* Signature / Approval Footer */}
                <div className="grid grid-cols-2 gap-8 pt-6 border-t border-slate-300 text-xs text-slate-600">
                    <div>
                        <div className="border-b border-slate-400 h-6 mb-1"></div>
                        <p>Transportation Department Authorization / Date</p>
                    </div>
                    <div>
                        <div className="border-b border-slate-400 h-6 mb-1"></div>
                        <p>Federal Programs Approval (Yvette Nesbit) / Date</p>
                    </div>
                </div>
            </div>
        </div>
    );
}