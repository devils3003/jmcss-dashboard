import React, { useState } from 'react';
import Papa from 'papaparse';
import { supabase } from '../supabaseClient';

function normalizeTripDate(raw) {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

    const match = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (match) {
        const month = match[1].padStart(2, '0');
        const day = match[2].padStart(2, '0');
        let year = match[3];
        if (year.length === 2) {
            year = Number(year) >= 70 ? `19${year}` : `20${year}`;
        }
        return `${year}-${month}-${day}`;
    }
    return null;
}

function parseMoneyOrFloat(val) {
    if (val === null || val === undefined || val === '') return 0;
    const cleaned = String(val).replace(/[$,]/g, '').trim();
    const num = parseFloat(cleaned);
    return Number.isNaN(num) ? 0 : Math.round(num * 100) / 100;
}

function buildCompositeKey(row) {
    return `${row.req_num}|${row.veh_num}|${(row.driver || '').trim().toLowerCase()}|${row.trip_date}`;
}

export default function FieldTripUploader({ onUploadComplete }) {
    const [fileName, setFileName] = useState('');
    const [parsedRows, setParsedRows] = useState([]);
    const [newRows, setNewRows] = useState([]);
    const [duplicateCount, setDuplicateCount] = useState(0);
    const [unmatchedDrivers, setUnmatchedDrivers] = useState([]);
    const [parseErrors, setParseErrors] = useState([]);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [statusMessage, setStatusMessage] = useState(null);

    const DRIVER_ALIASES = {
        'winstanley, bill': 'winstanley, william',
    }
    const handleFileSelect = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        setFileName(file.name);
        setParsedRows([]);
        setNewRows([]);
        setDuplicateCount(0);
        setUnmatchedDrivers([]);
        setParseErrors([]);
        setStatusMessage(null);
        setIsAnalyzing(true);

        Papa.parse(file, {
            header: true,
            skipEmptyLines: true,
            complete: async (results) => {
                try {
                    const { data: staffData, error: staffError } = await supabase
                        .from('staff')
                        .select('"Staff ID", "First Name", "Last Name"');

                    if (staffError) throw staffError;

                    const staffMap = new Map();
                    (staffData || []).forEach((s) => {
                        const first = (s['First Name'] || '').trim().toLowerCase();
                        const last = (s['Last Name'] || '').trim().toLowerCase();
                        if (last && first) {
                            staffMap.set(`${last}, ${first}`, s['Staff ID']);
                        }
                    });

                    const errors = [];
                    const validRows = [];
                    const unmatchedSet = new Set();

                    results.data.forEach((rawRow, idx) => {
                        const lineNum = idx + 2;
                        const reqNum = String(rawRow.req_num || '').trim();
                        const school = String(rawRow.school || '').trim();
                        const tripDate = normalizeTripDate(rawRow.trip_date);
                        const vehNum = String(rawRow.veh_num || '').trim();
                        const driver = String(rawRow.driver || '').trim();

                        if (!reqNum || !school || !tripDate || !vehNum) {
                            errors.push(`Row ${lineNum}: Missing req_num, school, valid trip_date, or veh_num.`);
                            return;
                        }

                        let staffId = null;
                        if (driver && driver.includes(',')) {
                            const [lastPart, firstPart] = driver.split(',');
                            const rawKey = `${lastPart.trim().toLowerCase()}, ${firstPart.trim().toLowerCase()}`;
                            const lookupKey = DRIVER_ALIASES[rawKey] || rawKey;
                            if (staffMap.has(lookupKey)) {
                                staffId = staffMap.get(lookupKey);
                            } else {
                                unmatchedSet.add(driver);
                            }
                        } else if (driver) {
                            unmatchedSet.add(driver);
                        }

                        const timeHrs = parseMoneyOrFloat(rawRow.time_hrs);
                        const rateHr = parseMoneyOrFloat(rawRow.rate_hr);
                        const baseRate = parseMoneyOrFloat(rawRow.base_rate);
                        const rawTotal = parseMoneyOrFloat(rawRow.total);
                        const total = rawTotal > 0 ? rawTotal : Math.round((timeHrs * rateHr + baseRate) * 100) / 100;

                        validRows.push({
                            req_num: reqNum,
                            school,
                            trip_date: tripDate,
                            trip_day_of_week: String(rawRow.trip_day_of_week || '').trim() || null,
                            description: String(rawRow.description || '').trim() || null,
                            from_location: String(rawRow.from_location || '').trim() || null,
                            to_location: String(rawRow.to_location || '').trim() || null,
                            veh_num: vehNum,
                            driver: driver || null,
                            veh_type: String(rawRow.veh_type || '').trim() || null,
                            time_hrs: timeHrs,
                            rate_hr: rateHr,
                            base_rate: baseRate,
                            total,
                            invoice_status: String(rawRow.invoice_status || 'Unbilled').trim() || 'Unbilled',
                            staff_id: staffId,
                        });
                    });

                    const uniqueReqNums = [...new Set(validRows.map((r) => r.req_num))];
                    const existingKeys = new Set();

                    for (let i = 0; i < uniqueReqNums.length; i += 200) {
                        const batchReqs = uniqueReqNums.slice(i, i + 200);
                        const { data: existingData, error: existingErr } = await supabase
                            .from('field_trip_entries')
                            .select('req_num, veh_num, driver, trip_date')
                            .in('req_num', batchReqs);

                        if (existingErr) throw existingErr;

                        (existingData || []).forEach((er) => {
                            existingKeys.add(buildCompositeKey(er));
                        });
                    }

                    const seenInFile = new Set();
                    const freshRows = [];
                    let dupes = 0;

                    validRows.forEach((row) => {
                        const key = buildCompositeKey(row);
                        if (existingKeys.has(key) || seenInFile.has(key)) {
                            dupes += 1;
                        } else {
                            seenInFile.add(key);
                            freshRows.push(row);
                        }
                    });

                    setParsedRows(validRows);
                    setNewRows(freshRows);
                    setDuplicateCount(dupes);
                    setUnmatchedDrivers([...unmatchedSet].sort());
                    setParseErrors(errors);
                } catch (err) {
                    setStatusMessage({
                        type: 'error',
                        text: `Error analyzing CSV: ${err.message}`,
                    });
                } finally {
                    setIsAnalyzing(false);
                }
            },
            error: (err) => {
                setIsAnalyzing(false);
                setStatusMessage({
                    type: 'error',
                    text: `CSV parse error: ${err.message}`,
                });
            },
        });
    };

    const handleUpload = async () => {
        if (newRows.length === 0) return;
        setIsUploading(true);
        setStatusMessage(null);

        try {
            const BATCH_SIZE = 250;
            for (let i = 0; i < newRows.length; i += BATCH_SIZE) {
                const chunk = newRows.slice(i, i + BATCH_SIZE);
                const { error } = await supabase.from('field_trip_entries').insert(chunk);
                if (error) throw error;
            }

            setStatusMessage({
                type: 'success',
                text: `Imported ${newRows.length} new field trip line items (${duplicateCount} duplicates skipped).`,
            });
            setNewRows([]);
            if (typeof onUploadComplete === 'function') {
                onUploadComplete();
            }
        } catch (err) {
            setStatusMessage({
                type: 'error',
                text: `Upload failed: ${err.message}`,
            });
        } finally {
            setIsUploading(false);
        }
    };

    const newTotalAmount = newRows.reduce((sum, r) => sum + r.total, 0);
    const newTotalHours = newRows.reduce((sum, r) => sum + r.time_hrs, 0);

    return (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 text-slate-100 shadow-lg">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
                <div>
                    <h2 className="text-lg font-semibold text-white">Upload Field Trip CSV</h2>
                    <p className="text-sm text-slate-400">
                        Select the cleaned CSV exported from the Field Trips Detailed Report macro.
                    </p>
                </div>

                <label className="inline-flex items-center justify-center px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg cursor-pointer transition">
                    <span>Choose CSV File</span>
                    <input
                        type="file"
                        accept=".csv,text/csv"
                        onChange={handleFileSelect}
                        className="hidden"
                    />
                </label>
            </div>

            {fileName && (
                <div className="text-xs text-slate-400 mb-4">
                    Selected file: <span className="text-slate-200 font-medium">{fileName}</span>
                </div>
            )}

            {isAnalyzing && (
                <div className="p-4 rounded-lg bg-slate-800/70 border border-slate-700 text-sm text-slate-300">
                    Checking rows against database and matching staff records...
                </div>
            )}

            {parsedRows.length > 0 && !isAnalyzing && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                            <div className="text-xs text-slate-400">New Rows Ready</div>
                            <div className="text-xl font-bold text-emerald-400">{newRows.length}</div>
                        </div>
                        <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                            <div className="text-xs text-slate-400">Duplicates Skipped</div>
                            <div className="text-xl font-bold text-amber-400">{duplicateCount}</div>
                        </div>
                        <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                            <div className="text-xs text-slate-400">New Hours</div>
                            <div className="text-xl font-bold text-slate-100">{newTotalHours.toFixed(2)}</div>
                        </div>
                        <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                            <div className="text-xs text-slate-400">New Billing Total</div>
                            <div className="text-xl font-bold text-blue-400">
                                ${newTotalAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                        </div>
                    </div>

                    {unmatchedDrivers.length > 0 && (
                        <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-800/60 text-xs text-amber-200">
                            <span className="font-semibold">
                                {unmatchedDrivers.length} driver name(s) not matched to Staff table (will still import with null staff_id):
                            </span>{' '}
                            {unmatchedDrivers.join('; ')}
                        </div>
                    )}

                    {parseErrors.length > 0 && (
                        <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">
                            <div className="font-semibold mb-1">{parseErrors.length} row(s) skipped due to validation errors:</div>
                            <ul className="list-disc list-inside space-y-0.5">
                                {parseErrors.slice(0, 5).map((err, i) => (
                                    <li key={i}>{err}</li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {newRows.length > 0 && (
                        <>
                            <div className="overflow-x-auto border border-slate-800 rounded-lg">
                                <table className="min-w-full text-xs text-left">
                                    <thead className="bg-slate-950 text-slate-400 uppercase">
                                        <tr>
                                            <th className="px-3 py-2">Req #</th>
                                            <th className="px-3 py-2">Date</th>
                                            <th className="px-3 py-2">School</th>
                                            <th className="px-3 py-2">Veh #</th>
                                            <th className="px-3 py-2">Driver</th>
                                            <th className="px-3 py-2">Staff ID</th>
                                            <th className="px-3 py-2 text-right">Hrs</th>
                                            <th className="px-3 py-2 text-right">Rate</th>
                                            <th className="px-3 py-2 text-right">Total</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-800">
                                        {newRows.slice(0, 8).map((row, idx) => (
                                            <tr key={idx} className="hover:bg-slate-800/40">
                                                <td className="px-3 py-2 font-medium text-slate-200">{row.req_num}</td>
                                                <td className="px-3 py-2 text-slate-300">{row.trip_date}</td>
                                                <td className="px-3 py-2 text-slate-300">{row.school}</td>
                                                <td className="px-3 py-2 font-mono text-slate-300">{row.veh_num}</td>
                                                <td className="px-3 py-2 text-slate-300">{row.driver}</td>
                                                <td className="px-3 py-2">
                                                    {row.staff_id ? (
                                                        <span className="px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-800">
                                                            {row.staff_id}
                                                        </span>
                                                    ) : (
                                                        <span className="text-slate-500">Unlinked</span>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-right text-slate-300">{row.time_hrs.toFixed(2)}</td>
                                                <td className="px-3 py-2 text-right text-slate-300">${row.rate_hr.toFixed(2)}</td>
                                                <td className="px-3 py-2 text-right font-medium text-white">${row.total.toFixed(2)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>

                            <div className="flex items-center justify-between">
                                <span className="text-xs text-slate-400">
                                    Showing first {Math.min(8, newRows.length)} of {newRows.length} new rows
                                </span>
                                <button
                                    type="button"
                                    onClick={handleUpload}
                                    disabled={isUploading}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition"
                                >
                                    {isUploading ? 'Uploading...' : `Import ${newRows.length} New Row(s)`}
                                </button>
                            </div>
                        </>
                    )}
                </div>
            )}

            {statusMessage && (
                <div
                    className={`mt-4 p-3 rounded-lg text-sm border ${statusMessage.type === 'success'
                        ? 'bg-emerald-950/50 border-emerald-800 text-emerald-200'
                        : 'bg-rose-950/50 border-rose-800 text-rose-200'
                        }`}
                >
                    {statusMessage.text}
                </div>
            )}
        </div>
    );
}