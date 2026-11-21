import React, { useState } from 'react';
import { supabase } from '../supabaseClient';

export default function RunsUploader({ onUploadComplete }) {
    const [file, setFile] = useState(null);
    const [loading, setLoading] = useState(false);
    const [statusMessage, setStatusMessage] = useState({ type: '', text: '' });

    const parseCSV = (text) => {
        const lines = text.trim().split(/\r\n|\n/);
        if (lines.length < 2) return [];

        const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());

        return lines
            .slice(1)
            .filter((line) => line.trim() !== '')
            .map((line) => {
                const values = line.split(',').map((v) => v.trim());
                const row = {};
                headers.forEach((header, index) => {
                    row[header] = values[index] || null;
                });
                return row;
            });
    };

    // Converts Excel day fractions (e.g. 0.327778), 12h strings ("7:52 AM"),
    // or 24h strings ("07:52:00") into clean "h:mm AM/PM" display text
    const formatRunTime = (rawTime) => {
        if (rawTime === null || rawTime === undefined) return null;
        const trimmed = String(rawTime).trim();
        if (!trimmed) return null;

        let hours24;
        let minutes;

        // Case 1: Pure decimal fraction of a day (e.g. 0.327778 or .629861)
        if (/^\.?\d+(\.\d+)?$/.test(trimmed)) {
            const num = parseFloat(trimmed);
            if (Number.isNaN(num)) return null;

            // If between 0 and <1, treat as Excel serial time fraction of 24 hours
            if (num >= 0 && num < 1) {
                const totalMinutes = Math.round(num * 24 * 60) % (24 * 60);
                hours24 = Math.floor(totalMinutes / 60);
                minutes = totalMinutes % 60;
            } else {
                return trimmed;
            }
        } else {
            // Case 2: Text time string ("7:52 AM", "3:07 PM", "14:30:00", etc.)
            const upper = trimmed.toUpperCase();
            const hasPM = upper.includes('PM');
            const hasAM = upper.includes('AM');
            const cleanClock = upper.replace(/(AM|PM)/g, '').trim();
            const parts = cleanClock.split(':');
            if (parts.length < 2) return trimmed;

            hours24 = parseInt(parts[0], 10);
            minutes = parseInt(parts[1], 10);

            if (Number.isNaN(hours24) || Number.isNaN(minutes)) return trimmed;

            if (hasPM && hours24 < 12) hours24 += 12;
            if (hasAM && hours24 === 12) hours24 = 0;
        }

        const period = hours24 >= 12 ? 'PM' : 'AM';
        let hours12 = hours24 % 12;
        if (hours12 === 0) hours12 = 12;

        return `${hours12}:${String(minutes).padStart(2, '0')} ${period}`;
    };

    // Normalize "Yes"/"No"/"True"/"1" to "Yes" or "No" matching the runs table
    const normalizeActive = (val) => {
        if (!val) return 'Yes';
        const clean = val.toString().trim().toLowerCase();
        if (clean === 'no' || clean === 'false' || clean === '0' || clean === 'inactive') {
            return 'No';
        }
        return 'Yes';
    };

    // Infer Pickup vs Drop Off from _DO suffix if type column is omitted in CSV
    const normalizeType = (rawType, runId) => {
        if (rawType) {
            const clean = rawType.trim().toLowerCase();
            if (clean.includes('drop') || clean === 'do' || clean === 'pm') return 'Drop Off';
            if (clean.includes('pick') || clean === 'pu' || clean === 'am') return 'Pickup';
            return rawType.trim();
        }
        return runId && runId.toUpperCase().includes('_DO') ? 'Drop Off' : 'Pickup';
    };

    const handleFileUpload = async (e) => {
        e.preventDefault();
        if (!file) {
            setStatusMessage({ type: 'error', text: 'Please select a CSV file.' });
            return;
        }

        setLoading(true);
        setStatusMessage({ type: 'info', text: 'Parsing CSV and updating runs table...' });

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const parsedRows = parseCSV(event.target.result);

                if (parsedRows.length === 0) {
                    throw new Error('CSV file contains no valid rows.');
                }

                const formattedPayload = parsedRows
                    .map((row) => {
                        const runId = row['run_id'] || row['run'] || null;
                        const routeId = row['route_id'] || row['route'] || row['bus_number'] || null;

                        if (!runId || !routeId) return null;

                        const record = {
                            run_id: runId.trim(),
                            route_id: routeId.toString().trim(),
                            type: normalizeType(row['type'], runId),
                            active: normalizeActive(row['active']),
                        };

                        const formattedStart = formatRunTime(row['start_time']);
                        const formattedEnd = formatRunTime(row['end_time']);

                        if (formattedStart) record.start_time = formattedStart;
                        if (formattedEnd) record.end_time = formattedEnd;

                        return record;
                    })
                    .filter(Boolean);

                // Deduplicate by run_id (last row wins)
                const uniquePayload = Array.from(
                    formattedPayload
                        .reduce((map, item) => {
                            map.set(item.run_id, item);
                            return map;
                        }, new Map())
                        .values()
                );

                if (uniquePayload.length === 0) {
                    throw new Error('No valid rows found with required columns (run_id, route_id).');
                }

                const { data, error } = await supabase
                    .from('runs')
                    .upsert(uniquePayload, {
                        onConflict: 'run_id',
                        ignoreDuplicates: false,
                    });

                if (error) throw error;

                setStatusMessage({
                    type: 'success',
                    text: `Successfully synced ${uniquePayload.length} run(s) to the runs table!`,
                });

                if (onUploadComplete) {
                    onUploadComplete(data);
                }
            } catch (err) {
                setStatusMessage({ type: 'error', text: `Upload failed: ${err.message}` });
            } finally {
                setLoading(false);
            }
        };

        reader.readAsText(file);
    };

    return (
        <div className="bg-[#0f172a] p-6 rounded-lg border border-slate-700 text-slate-100 max-w-xl shadow-lg">
            <h3 className="text-lg font-semibold mb-2 text-sky-400">Upload Runs & Route Assignments CSV</h3>
            <p className="text-xs text-slate-400 mb-4">
                Updates existing <code className="text-amber-300">run_id</code> records with new{' '}
                <code className="text-amber-300">route_id</code> assignments and normalizes times automatically. Supports{' '}
                <code className="text-amber-300">run_id, route_id, type, start_time, end_time, active</code>.
            </p>

            <form onSubmit={handleFileUpload} className="space-y-4">
                <input
                    type="file"
                    accept=".csv"
                    onChange={(e) => setFile(e.target.files[0])}
                    className="block w-full text-sm text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-semibold file:bg-slate-800 file:text-sky-400 hover:file:bg-slate-700 cursor-pointer"
                />

                <button
                    type="submit"
                    disabled={loading || !file}
                    className={`w-full py-2 px-4 rounded-md font-medium transition-colors ${loading || !file
                            ? 'bg-slate-700 text-slate-500 cursor-not-allowed'
                            : 'bg-sky-600 hover:bg-sky-500 text-white'
                        }`}
                >
                    {loading ? 'Syncing Runs...' : 'Upload & Sync Runs CSV'}
                </button>
            </form>

            {statusMessage.text && (
                <div
                    className={`mt-4 p-3 rounded-md text-sm font-medium ${statusMessage.type === 'error'
                            ? 'bg-red-900/50 text-red-300 border border-red-700'
                            : statusMessage.type === 'success'
                                ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-700'
                                : 'bg-slate-800 text-sky-300 border border-slate-700'
                        }`}
                >
                    {statusMessage.text}
                </div>
            )}
        </div>
    );
}