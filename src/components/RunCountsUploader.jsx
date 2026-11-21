import React, { useState } from 'react';
import { supabase } from '../supabaseClient'; // Adjust path to your client as needed

const DEFAULT_EFFECTIVE_DATE = '2026-08-03';

export default function RunCountsUploader({ onUploadComplete }) {
    const [loading, setLoading] = useState(false);
    const [message, setMessage] = useState(null);

    const deriveShift = (runId) => {
        return String(runId || '').trim().toUpperCase().includes('_DO') ? 'PM' : 'AM';
    };

    const handleFileUpload = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        setLoading(true);
        setMessage(null);

        const reader = new FileReader();
        reader.onload = async (event) => {
            try {
                const text = event.target.result;
                const rows = text
                    .split(/\r\n|\n/)
                    .map((row) => row.trim())
                    .filter((row) => row.length > 0);

                if (rows.length < 2) {
                    throw new Error('CSV file must include a header row and at least one data row.');
                }

                const headers = rows[0].split(',').map((h) => h.trim().toLowerCase());
                const parsedMap = new Map();

                for (let i = 1; i < rows.length; i++) {
                    const values = rows[i].split(',').map((v) => v.trim());
                    const rowObj = {};

                    headers.forEach((header, index) => {
                        rowObj[header] = values[index] ?? '';
                    });

                    const runId = String(rowObj.run_id || '').trim();
                    if (!runId) continue;

                    parsedMap.set(runId, {
                        run_id: runId,
                        shift: deriveShift(runId),
                        student_count: parseInt(rowObj.student_count, 10) || 0,
                        effective_date: DEFAULT_EFFECTIVE_DATE,
                        run_description: rowObj.run_description ? String(rowObj.run_description).trim() : null,
                    });
                }

                const csvRows = Array.from(parsedMap.values());
                if (csvRows.length === 0) {
                    throw new Error('No valid rows with a run_id were found in the CSV.');
                }

                // Fetch existing run_ids so we only update student_count on matches
                const runIds = csvRows.map((r) => r.run_id);
                const { data: existingRows, error: fetchError } = await supabase
                    .from('run_student_counts')
                    .select('run_id')
                    .in('run_id', runIds);

                if (fetchError) throw fetchError;

                const existingSet = new Set((existingRows || []).map((r) => r.run_id));

                const newRecords = csvRows.filter((r) => !existingSet.has(r.run_id));
                const existingUpdates = csvRows.filter((r) => existingSet.has(r.run_id));

                if (newRecords.length > 0) {
                    const { error: insertError } = await supabase
                        .from('run_student_counts')
                        .insert(newRecords);

                    if (insertError) throw insertError;
                }

                for (const item of existingUpdates) {
                    const { error: updateError } = await supabase
                        .from('run_student_counts')
                        .update({ student_count: item.student_count })
                        .eq('run_id', item.run_id);

                    if (updateError) throw updateError;
                }

                setMessage({
                    type: 'success',
                    text: `Inserted ${newRecords.length} new run(s) and updated student_count for ${existingUpdates.length} existing run(s) (effective date: ${DEFAULT_EFFECTIVE_DATE}).`,
                });
                if (onUploadComplete) onUploadComplete();
            } catch (err) {
                console.error('Upload error:', err);
                setMessage({ type: 'error', text: `Error uploading CSV: ${err.message}` });
            } finally {
                setLoading(false);
                e.target.value = '';
            }
        };

        reader.readAsText(file);
    };

    return (
        <div className="bg-slate-900 border border-slate-700 rounded-xl p-6 text-slate-100 shadow-xl max-w-xl">
            <h3 className="text-lg font-bold text-white mb-2">Upload Run Student Counts CSV</h3>
            <p className="text-xs text-slate-400 mb-4">
                Adds new <code className="text-slate-200">run_id</code> rows (with <code className="text-amber-300">2026-08-03</code> and <code className="text-amber-300">PM</code>/<code className="text-amber-300">AM</code> from <code className="text-slate-200">_DO</code>) and updates only <code className="text-amber-300">student_count</code> on existing runs.
            </p>

            <input
                type="file"
                accept=".csv"
                onChange={handleFileUpload}
                disabled={loading}
                className="block w-full text-sm text-slate-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-sm file:font-semibold file:bg-sky-600 file:text-white hover:file:bg-sky-550 cursor-pointer"
            />

            {loading && <p className="text-xs text-sky-400 mt-3 animate-pulse">Processing and updating database records...</p>}

            {message && (
                <p className={`text-xs mt-3 p-2 rounded-lg ${message.type === 'success' ? 'bg-emerald-950 text-emerald-300 border border-emerald-800' : 'bg-rose-950 text-rose-300 border border-rose-800'}`}>
                    {message.text}
                </p>
            )}
        </div>
    );
}