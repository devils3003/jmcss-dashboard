import React, { useEffect, useState } from 'react';
import Papa from 'papaparse';
import { supabase } from '../supabaseClient';

export default function SchoolInfoUploader({ onUploadComplete }) {
    const [existingSchools, setExistingSchools] = useState([]);
    const [parsedRows, setParsedRows] = useState([]);
    const [fileName, setFileName] = useState('');
    const [loadingSchools, setLoadingSchools] = useState(true);
    const [uploading, setUploading] = useState(false);
    const [statusMessage, setStatusMessage] = useState(null);

    useEffect(() => {
        fetchExistingSchools();
    }, []);

    async function fetchExistingSchools() {
        setLoadingSchools(true);
        const { data, error } = await supabase
            .from('school_info')
            .select('*')
            .order('school_name', { ascending: true });

        if (error) {
            console.error('Error loading school_info:', error);
        } else {
            setExistingSchools(data || []);
        }
        setLoadingSchools(false);
    }

    // Normalize HH:MM or HH:MM:SS into PostgreSQL time format (HH:MM:SS)
    const normalizeTime = (raw) => {
        if (raw === null || raw === undefined) return null;
        const str = String(raw).trim();
        if (!str) return null;
        const parts = str.split(':');
        if (parts.length === 2) {
            return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:00`;
        }
        if (parts.length === 3) {
            return `${parts[0].padStart(2, '0')}:${parts[1].padStart(2, '0')}:${parts[2].padStart(2, '0')}`;
        }
        return str;
    };

    // Clean stray "," placeholders or empty strings to null
    const cleanText = (raw, stripLoneComma = false) => {
        if (raw === null || raw === undefined) return null;
        const str = String(raw).trim();
        if (!str || str.toLowerCase() === 'nan' || str.toLowerCase() === 'null') return null;
        if (stripLoneComma && (str === ',' || str === ', ')) return null;
        return str;
    };

    // Map a CSV row (supports both raw BusPlanner headers and snake_case headers)
    const mapCsvRow = (row) => {
        const getVal = (...keys) => {
            for (const k of keys) {
                if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
                    return row[k];
                }
            }
            // Case-insensitive fallback
            const rowKeys = Object.keys(row);
            for (const target of keys) {
                const match = rowKeys.find((rk) => rk.trim().toLowerCase() === target.toLowerCase());
                if (match && row[match] !== undefined && row[match] !== null) {
                    return row[match];
                }
            }
            return null;
        };

        const schoolNumber = cleanText(getVal('school_number', 'School_number', 'School Number'));
        const schoolName = cleanText(getVal('school_name', 'School_name', 'School Name'));
        const rawPostal = cleanText(getVal('postal_code', 'Postal Code', 'Postal_Code'));
        const postalCode = rawPostal ? rawPostal.replace(/\.0$/, '') : null;

        return {
            school_number: schoolNumber,
            school_name: schoolName,
            alternate_id: cleanText(getVal('alternate_id', 'Alternate_ID', 'Alternate ID')),
            street_number: cleanText(getVal('street_number', 'Street_Number', 'Street Number')),
            street_name: cleanText(getVal('street_name', 'Street_Name', 'Street Name')),
            province: cleanText(getVal('province', 'Province')),
            postal_code: postalCode,
            am_bell_time: normalizeTime(getVal('am_bell_time', 'AM_Bell_time', 'AM Bell Time')),
            pm_dismissal_time: normalizeTime(
                getVal('pm_dismissal_time', 'PM_dismissal_time', 'PM Dismissal Time')
            ),
            admin_contact: cleanText(getVal('admin_contact', 'Admin_contact', 'Admin Contact'), true),
            phone: cleanText(getVal('phone', 'Phone')),
            book_keeper: cleanText(getVal('book_keeper', 'Book_keeper', 'Book Keeper', 'Bookkeeper')),
        };
    };

    const handleFileChange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setFileName(file.name);
        setStatusMessage(null);

        Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            complete: (results) => {
                const mapped = (results.data || [])
                    .map(mapCsvRow)
                    .filter((r) => r.school_number && r.school_name);

                if (mapped.length === 0) {
                    setStatusMessage({
                        type: 'error',
                        text: 'No valid rows found. Ensure your CSV contains school_number and school_name columns.',
                    });
                    setParsedRows([]);
                    return;
                }

                const existingMap = new Map(
                    existingSchools.map((s) => [String(s.school_number).trim(), s])
                );

                const enriched = mapped.map((row) => {
                    const match = existingMap.get(String(row.school_number).trim());
                    return {
                        ...row,
                        _action: match ? 'Update' : 'New',
                    };
                });

                setParsedRows(enriched);
            },
            error: (err) => {
                setStatusMessage({
                    type: 'error',
                    text: `CSV parse error: ${err.message}`,
                });
            },
        });
    };

    async function handleSyncToDatabase() {
        if (parsedRows.length === 0) return;
        setUploading(true);
        setStatusMessage(null);

        try {
            // Strip preview-only fields before upserting
            const payload = parsedRows.map(({ _action, ...dbFields }) => dbFields);

            const { error } = await supabase
                .from('school_info')
                .upsert(payload, { onConflict: 'school_number' });

            if (error) throw error;

            const updatedCount = parsedRows.filter((r) => r._action === 'Update').length;
            const insertedCount = parsedRows.filter((r) => r._action === 'New').length;

            setStatusMessage({
                type: 'success',
                text: `Synced ${payload.length} schools (${updatedCount} updated, ${insertedCount} added).`,
            });
            setParsedRows([]);
            setFileName('');
            await fetchExistingSchools();
            if (onUploadComplete) onUploadComplete();
        } catch (err) {
            setStatusMessage({
                type: 'error',
                text: `Supabase upsert failed: ${err.message}`,
            });
        } finally {
            setUploading(false);
        }
    }

    // Export current school_info table in exact CSV format for future edits
    const handleDownloadTemplateCsv = () => {
        const exportRows = existingSchools.map((s) => ({
            school_number: s.school_number || '',
            school_name: s.school_name || '',
            alternate_id: s.alternate_id || '',
            street_number: s.street_number || '',
            street_name: s.street_name || '',
            province: s.province || '',
            postal_code: s.postal_code || '',
            am_bell_time: s.am_bell_time || '',
            pm_dismissal_time: s.pm_dismissal_time || '',
            admin_contact: s.admin_contact || '',
            phone: s.phone || '',
            book_keeper: s.book_keeper || '',
        }));

        const csv = Papa.unparse(exportRows);
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `school_info_${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    return (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 text-slate-100">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                <div>
                    <h3 className="text-base font-bold text-white">School Info & Bell Times CSV Sync</h3>
                    <p className="text-xs text-slate-400">
                        Upload <code className="text-slate-300">school_info.csv</code> to update bell times,
                        addresses, contacts, and bookkeepers by <code className="text-slate-300">school_number</code>.
                    </p>
                </div>

                <button
                    type="button"
                    onClick={handleDownloadTemplateCsv}
                    disabled={loadingSchools || existingSchools.length === 0}
                    className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg border border-slate-700 cursor-pointer disabled:opacity-50 self-start sm:self-auto"
                >
                    Export Current CSV ({existingSchools.length})
                </button>
            </div>

            {/* File Picker */}
            <div className="flex flex-wrap items-center gap-3 mb-4">
                <label className="px-4 py-2 bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold rounded-lg cursor-pointer transition-colors">
                    Choose school_info.csv
                    <input
                        type="file"
                        accept=".csv"
                        onChange={handleFileChange}
                        className="hidden"
                    />
                </label>
                {fileName && (
                    <span className="text-xs text-slate-300 font-mono">
                        Selected: <strong className="text-white">{fileName}</strong>
                    </span>
                )}
            </div>

            {/* Status Banner */}
            {statusMessage && (
                <div
                    className={`mb-4 px-4 py-2.5 rounded-lg text-xs font-medium border ${statusMessage.type === 'success'
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                            : 'bg-red-500/15 border-red-500/40 text-red-300'
                        }`}
                >
                    {statusMessage.text}
                </div>
            )}

            {/* Staged Preview Table */}
            {parsedRows.length > 0 && (
                <div className="mb-5 bg-slate-950 border border-slate-800 rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                        <div className="text-xs text-slate-300">
                            Ready to sync <strong className="text-white">{parsedRows.length}</strong> rows:{' '}
                            <span className="text-amber-400 font-semibold">
                                {parsedRows.filter((r) => r._action === 'Update').length} updates
                            </span>
                            ,{' '}
                            <span className="text-emerald-400 font-semibold">
                                {parsedRows.filter((r) => r._action === 'New').length} new
                            </span>
                        </div>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setParsedRows([]);
                                    setFileName('');
                                }}
                                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleSyncToDatabase}
                                disabled={uploading}
                                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50"
                            >
                                {uploading ? 'Syncing...' : 'Confirm & Upsert to school_info'}
                            </button>
                        </div>
                    </div>

                    <div className="overflow-x-auto max-h-72 overflow-y-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="bg-slate-900 text-slate-400 border-b border-slate-800 sticky top-0">
                                    <th className="p-2">Action</th>
                                    <th className="p-2">School #</th>
                                    <th className="p-2">Alt ID</th>
                                    <th className="p-2">School Name</th>
                                    <th className="p-2">Address</th>
                                    <th className="p-2">AM Bell</th>
                                    <th className="p-2">PM Dismissal</th>
                                    <th className="p-2">Phone</th>
                                    <th className="p-2">Admin Contact</th>
                                    <th className="p-2">Bookkeeper</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/70">
                                {parsedRows.map((r, i) => (
                                    <tr key={i} className="hover:bg-slate-900/60">
                                        <td className="p-2">
                                            <span
                                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${r._action === 'Update'
                                                        ? 'bg-amber-500/20 text-amber-300'
                                                        : 'bg-emerald-500/20 text-emerald-300'
                                                    }`}
                                            >
                                                {r._action}
                                            </span>
                                        </td>
                                        <td className="p-2 font-mono text-slate-300">{r.school_number}</td>
                                        <td className="p-2 font-mono text-slate-400">{r.alternate_id || '-'}</td>
                                        <td className="p-2 font-medium text-white">{r.school_name}</td>
                                        <td className="p-2 text-slate-300">
                                            {[r.street_number, r.street_name, r.province, r.postal_code]
                                                .filter(Boolean)
                                                .join(' ') || '-'}
                                        </td>
                                        <td className="p-2 font-mono text-slate-300">{r.am_bell_time || '-'}</td>
                                        <td className="p-2 font-mono text-slate-300">{r.pm_dismissal_time || '-'}</td>
                                        <td className="p-2 text-slate-300">{r.phone || '-'}</td>
                                        <td className="p-2 text-slate-300">{r.admin_contact || '-'}</td>
                                        <td className="p-2 text-slate-300">{r.book_keeper || '-'}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Live Current Database Roster */}
            <div className="border-t border-slate-800 pt-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2.5">
                    Current Active School Directory ({existingSchools.length})
                </h4>
                {loadingSchools ? (
                    <p className="text-xs text-slate-500">Loading school records...</p>
                ) : (
                    <div className="overflow-x-auto max-h-80 overflow-y-auto">
                        <table className="w-full text-left text-xs border-collapse">
                            <thead>
                                <tr className="border-b border-slate-800 text-slate-400">
                                    <th className="py-2 px-2">School #</th>
                                    <th className="py-2 px-2">Alt</th>
                                    <th className="py-2 px-2">School Name</th>
                                    <th className="py-2 px-2">Address</th>
                                    <th className="py-2 px-2">AM Bell</th>
                                    <th className="py-2 px-2">PM Dismissal</th>
                                    <th className="py-2 px-2">Phone</th>
                                    <th className="py-2 px-2">Contact / Bookkeeper</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/60">
                                {existingSchools.map((s) => (
                                    <tr key={s.id} className="hover:bg-slate-800/40">
                                        <td className="py-2 px-2 font-mono text-slate-300">{s.school_number}</td>
                                        <td className="py-2 px-2 font-mono text-amber-400">{s.alternate_id || '-'}</td>
                                        <td className="py-2 px-2 font-medium text-white">{s.school_name}</td>
                                        <td className="py-2 px-2 text-slate-300">
                                            {[s.street_number, s.street_name, s.province, s.postal_code]
                                                .filter(Boolean)
                                                .join(' ') || '-'}
                                        </td>
                                        <td className="py-2 px-2 font-mono text-emerald-400">
                                            {s.am_bell_time || '-'}
                                        </td>
                                        <td className="py-2 px-2 font-mono text-sky-400">
                                            {s.pm_dismissal_time || '-'}
                                        </td>
                                        <td className="py-2 px-2 text-slate-300">{s.phone || '-'}</td>
                                        <td className="py-2 px-2 text-slate-400">
                                            {[s.admin_contact, s.book_keeper].filter(Boolean).join(' • ') || '-'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}