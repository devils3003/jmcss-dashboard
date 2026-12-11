import { useState, useEffect, useMemo } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import RunCountsUploader from '../components/RunCountsUploader';
import RunsUploader from '../components/RunsUploader';
import FieldTripUploader from '../components/FieldTripUploader';
import SchoolInfoUploader from '../components/SchoolInfoUploader';

export default function AdminPage() {
    const [searchParams, setSearchParams] = useSearchParams();
    const activeTab = searchParams.get('tab') || 'employees';

    // Employee Roster State
    const [staffList, setStaffList] = useState([]);
    const [loading, setLoading] = useState(false);
    const [search, setSearch] = useState('');
    const [form, setForm] = useState({
        staffId: '',
        firstName: '',
        lastName: '',
        hireDate: '',
        Position: 'Driver',
        Active: 'Yes',
    });
    const [statusMsg, setStatusMsg] = useState(null);

    // McKinney-Vento Roster State
    const [mvStudents, setMvStudents] = useState([]);
    const [schools, setSchools] = useState([]);
    const [mvLoading, setMvLoading] = useState(false);
    const [mvSearch, setMvSearch] = useState('');
    const [mvStatusFilter, setMvStatusFilter] = useState('active'); // 'active' | 'inactive' | 'all'
    const [mvZoneFilter, setMvZoneFilter] = useState('ALL'); // 'ALL' | 'Out-of-Zone' | 'In-Zone'
    const [mvStatusMsg, setMvStatusMsg] = useState(null);
    const [mvForm, setMvForm] = useState({
        studentName: '',
        studentIdNumber: '',
        schoolId: '',
        zoneStatus: 'Out-of-Zone',
    });
    const [editingStudent, setEditingStudent] = useState(null);
    const [savingEdit, setSavingEdit] = useState(false);

    // Stipend Entry Editor State
    const [allStipends, setAllStipends] = useState([]);
    const [stipendTypes, setStipendTypes] = useState([]);
    const [stipendStudentsMap, setStipendStudentsMap] = useState({});
    const [stipendsLoading, setStipendsLoading] = useState(false);
    const [stipendFilterStaff, setStipendFilterStaff] = useState('ALL');
    const [stipendFilterType, setStipendFilterType] = useState('ALL');
    const [stipendStartDate, setStipendStartDate] = useState('');
    const [stipendEndDate, setStipendEndDate] = useState('');

    // Edit Stipend Modal State
    const [editingStipend, setEditingStipend] = useState(null);
    const [editStipendStudentIds, setEditStipendStudentIds] = useState([]);
    const [editStipendSchoolFilter, setEditStipendSchoolFilter] = useState('ALL');
    const [editStipendStudentSearch, setEditStipendStudentSearch] = useState('');
    const [editStipendShowInactive, setEditStipendShowInactive] = useState(false);
    const [savingStipendEdit, setSavingStipendEdit] = useState(false);

    // Locked Invoices State (Data Cleanup)
    const [lockedStipends, setLockedStipends] = useState([]);
    const [lockedLoading, setLockedLoading] = useState(false);

    const tabs = [
        { id: 'employees', label: 'Employee Roster' },
        { id: 'mckinney', label: 'McKinney-Vento Roster' },
        { id: 'stipends', label: 'Edit Stipend Entries' },
        { id: 'schoolInfoUploader', label: 'School Info Uploader' },
        { id: 'cleanup', label: 'Data Cleanup' },
    ];

    useEffect(() => {
        document.title = 'Admin & Data Maintenance';
    }, []);

    const fetchStaff = async () => {
        setLoading(true);
        const { data, error } = await supabase
            .from('staff')
            .select('*')
            .order('Last Name', { ascending: true });
        if (!error && data) setStaffList(data);
        setLoading(false);
    };

    const fetchMvData = async () => {
        setMvLoading(true);
        const [mvRes, schRes] = await Promise.all([
            supabase
                .from('mckinney_vento_students')
                .select('*')
                .order('student_name', { ascending: true }),
            supabase
                .from('school_info')
                .select('id, school_name, school_number')
                .order('school_name', { ascending: true }),
        ]);

        if (!mvRes.error && mvRes.data) setMvStudents(mvRes.data);
        if (!schRes.error && schRes.data) setSchools(schRes.data);
        setMvLoading(false);
    };

    const fetchStipendEditorData = async () => {
        setStipendsLoading(true);
        const [stipendRes, typeRes, staffRes, mvRes, schRes, linkRes] = await Promise.all([
            supabase
                .from('employee_stipends')
                .select('*')
                .order('effective_date', { ascending: false })
                .order('id', { ascending: false }),
            supabase.from('stipend_types').select('*').order('id', { ascending: true }),
            supabase.from('staff').select('*').order('Last Name', { ascending: true }),
            supabase
                .from('mckinney_vento_students')
                .select('*')
                .order('student_name', { ascending: true }),
            supabase
                .from('school_info')
                .select('id, school_name, school_number')
                .order('school_name', { ascending: true }),
            supabase.from('employee_stipend_students').select('stipend_id, mv_student_id'),
        ]);

        if (!stipendRes.error && stipendRes.data) setAllStipends(stipendRes.data);
        if (!typeRes.error && typeRes.data) setStipendTypes(typeRes.data);
        if (!staffRes.error && staffRes.data) setStaffList(staffRes.data);
        if (!mvRes.error && mvRes.data) setMvStudents(mvRes.data);
        if (!schRes.error && schRes.data) setSchools(schRes.data);

        if (!linkRes.error && linkRes.data) {
            const map = {};
            linkRes.data.forEach((row) => {
                const key = String(row.stipend_id);
                if (!map[key]) map[key] = [];
                map[key].push(row.mv_student_id);
            });
            setStipendStudentsMap(map);
        }
        setStipendsLoading(false);
    };

    const fetchLockedStipends = async () => {
        setLockedLoading(true);
        const [stipendRes, staffRes] = await Promise.all([
            supabase
                .from('employee_stipends')
                .select('*')
                .eq('invoiced', true)
                .order('effective_date', { ascending: false }),
            supabase.from('staff').select('*'),
        ]);

        if (!staffRes.error && staffRes.data) setStaffList(staffRes.data);
        if (!stipendRes.error && stipendRes.data) setLockedStipends(stipendRes.data);
        setLockedLoading(false);
    };

    useEffect(() => {
        if (activeTab === 'employees') fetchStaff();
        if (activeTab === 'mckinney') fetchMvData();
        if (activeTab === 'stipends') fetchStipendEditorData();
        if (activeTab === 'cleanup') fetchLockedStipends();
    }, [activeTab]);

    const schoolById = useMemo(() => {
        const map = {};
        schools.forEach((s) => {
            map[String(s.id)] = s;
        });
        return map;
    }, [schools]);

    const staffById = useMemo(() => {
        const map = {};
        staffList.forEach((emp) => {
            map[String(emp['Staff ID'])] = emp;
        });
        return map;
    }, [staffList]);

    const typeById = useMemo(() => {
        const map = {};
        stipendTypes.forEach((t) => {
            map[String(t.id)] = t;
        });
        return map;
    }, [stipendTypes]);

    const mvStudentById = useMemo(() => {
        const map = {};
        mvStudents.forEach((st) => {
            map[String(st.id)] = st;
        });
        return map;
    }, [mvStudents]);

    const isMcKinneyVentoType = (stipendTypeId) => {
        if (!stipendTypeId) return false;
        if (String(stipendTypeId) === '3') return true;
        const typeObj = typeById[String(stipendTypeId)];
        return Boolean(typeObj?.name?.toLowerCase().includes('mckinney'));
    };

    // Employee Roster Handlers
    const handleAddEmployee = async (e) => {
        e.preventDefault();
        setStatusMsg(null);
        const { error } = await supabase.from('staff').insert([
            {
                'Staff ID': parseInt(form.staffId, 10),
                'First Name': form.firstName.trim(),
                'Last Name': form.lastName.trim(),
                'Hire Date': form.hireDate || null,
                Position: form.Position,
                Active: form.Active,
            },
        ]);

        if (error) {
            setStatusMsg({ type: 'error', text: error.message });
        } else {
            setStatusMsg({ type: 'success', text: 'Employee added to roster.' });
            setForm({
                staffId: '',
                firstName: '',
                lastName: '',
                hireDate: '',
                Position: 'Driver',
                Active: 'Yes',
            });
            fetchStaff();
        }
    };

    const toggleActiveStatus = async (member) => {
        const nextStatus = String(member.Active).trim().toLowerCase() === 'yes' ? 'No' : 'Yes';
        const { error } = await supabase
            .from('staff')
            .update({ Active: nextStatus })
            .eq('Staff ID', member['Staff ID']);

        if (!error) fetchStaff();
    };

    // McKinney-Vento Student Handlers
    const handleAddMvStudent = async (e) => {
        e.preventDefault();
        setMvStatusMsg(null);

        if (!mvForm.studentName.trim() || !mvForm.schoolId) {
            setMvStatusMsg({ type: 'error', text: 'Student name and school are required.' });
            return;
        }

        const { error } = await supabase.from('mckinney_vento_students').insert([
            {
                student_name: mvForm.studentName.trim(),
                student_id_number: mvForm.studentIdNumber.trim() || null,
                school_id: parseInt(mvForm.schoolId, 10),
                zone_status: mvForm.zoneStatus,
                active: true,
            },
        ]);

        if (error) {
            setMvStatusMsg({ type: 'error', text: error.message });
        } else {
            setMvStatusMsg({ type: 'success', text: 'McKinney-Vento student added.' });
            setMvForm({
                studentName: '',
                studentIdNumber: '',
                schoolId: '',
                zoneStatus: 'Out-of-Zone',
            });
            fetchMvData();
        }
    };

    const handleToggleMvZone = async (student) => {
        const nextZone = student.zone_status === 'Out-of-Zone' ? 'In-Zone' : 'Out-of-Zone';
        const { error } = await supabase
            .from('mckinney_vento_students')
            .update({ zone_status: nextZone })
            .eq('id', student.id);

        if (!error) {
            setMvStudents((prev) =>
                prev.map((s) => (s.id === student.id ? { ...s, zone_status: nextZone } : s))
            );
        }
    };

    const handleToggleMvActive = async (student) => {
        const nextActive = !student.active;
        const { error } = await supabase
            .from('mckinney_vento_students')
            .update({ active: nextActive })
            .eq('id', student.id);

        if (!error) {
            setMvStudents((prev) =>
                prev.map((s) => (s.id === student.id ? { ...s, active: nextActive } : s))
            );
        }
    };

    const handleSaveEditedStudent = async (e) => {
        e.preventDefault();
        if (!editingStudent) return;
        if (!editingStudent.student_name.trim() || !editingStudent.school_id) {
            return alert('Student name and school are required.');
        }

        setSavingEdit(true);
        const { error } = await supabase
            .from('mckinney_vento_students')
            .update({
                student_name: editingStudent.student_name.trim(),
                student_id_number: editingStudent.student_id_number?.trim() || null,
                school_id: parseInt(editingStudent.school_id, 10),
                zone_status: editingStudent.zone_status,
                active: Boolean(editingStudent.active),
            })
            .eq('id', editingStudent.id);

        setSavingEdit(false);

        if (error) {
            alert(`Error updating student: ${error.message}`);
        } else {
            setEditingStudent(null);
            fetchMvData();
        }
    };

    // Open Edit Stipend Entry Modal
    const openEditStipendModal = (stipend) => {
        const typeObj = typeById[String(stipend.stipend_type_id)];
        const effectiveRate =
            stipend.custom_rate !== null &&
                stipend.custom_rate !== undefined &&
                stipend.custom_rate !== ''
                ? stipend.custom_rate
                : typeObj?.default_rate ?? 18;

        setEditingStipend({
            ...stipend,
            staff_id: String(stipend.staff_id),
            stipend_type_id: String(stipend.stipend_type_id),
            quantity: stipend.quantity ?? 1,
            custom_rate: effectiveRate,
        });
        setEditStipendStudentIds([...(stipendStudentsMap[String(stipend.id)] || [])]);
        setEditStipendSchoolFilter('ALL');
        setEditStipendStudentSearch('');
        setEditStipendShowInactive(false);
    };

    // Save Edited Stipend & Sync Student Assignments
    const handleSaveEditedStipend = async (e) => {
        e.preventDefault();
        if (!editingStipend) return;

        const isMv = isMcKinneyVentoType(editingStipend.stipend_type_id);
        const uniqueStudentIds = [...new Set(editStipendStudentIds.filter((id) => id !== ''))];

        if (isMv && uniqueStudentIds.length === 0) {
            return alert('Please assign at least one McKinney-Vento student to this entry.');
        }

        setSavingStipendEdit(true);
        try {
            const { error: updateErr } = await supabase
                .from('employee_stipends')
                .update({
                    staff_id: parseInt(editingStipend.staff_id, 10),
                    stipend_type_id: parseInt(editingStipend.stipend_type_id, 10),
                    effective_date: editingStipend.effective_date,
                    quantity: parseInt(editingStipend.quantity, 10) || 1,
                    custom_rate: parseFloat(editingStipend.custom_rate) || 0,
                })
                .eq('id', editingStipend.id);

            if (updateErr) throw updateErr;

            // Replace student links cleanly so removed students are unlinked and new ones added
            const { error: delLinksErr } = await supabase
                .from('employee_stipend_students')
                .delete()
                .eq('stipend_id', editingStipend.id);

            if (delLinksErr) throw delLinksErr;

            if (isMv && uniqueStudentIds.length > 0) {
                const linkRows = uniqueStudentIds.map((studentId) => ({
                    stipend_id: editingStipend.id,
                    mv_student_id: studentId,
                }));
                const { error: insLinksErr } = await supabase
                    .from('employee_stipend_students')
                    .insert(linkRows);

                if (insLinksErr) throw insLinksErr;
            }

            setEditingStipend(null);
            await fetchStipendEditorData();
        } catch (err) {
            alert(`Error updating stipend entry: ${err.message}`);
        } finally {
            setSavingStipendEdit(false);
        }
    };

    // Unlock an invoiced stipend record
    const handleUnlockStipend = async (stipend) => {
        const confirmed = window.confirm(
            `Unlock stipend #${stipend.id} (${stipend.effective_date}${stipend.invoice_number ? ` — Invoice #${stipend.invoice_number}` : ''
            }) so it can be edited or re-billed?`
        );
        if (!confirmed) return;

        const { error } = await supabase
            .from('employee_stipends')
            .update({
                invoiced: false,
                invoiced_at: null,
                invoice_number: null,
            })
            .eq('id', stipend.id);

        if (error) {
            alert(`Unlock failed: ${error.message}`);
        } else {
            fetchLockedStipends();
        }
    };

    const filteredStaff = staffList.filter((s) =>
        `${s['First Name'] || ''} ${s['Last Name'] || ''} ${s['Staff ID'] || ''}`
            .toLowerCase()
            .includes(search.toLowerCase())
    );

    const filteredMvStudents = mvStudents.filter((st) => {
        if (mvStatusFilter === 'active' && !st.active) return false;
        if (mvStatusFilter === 'inactive' && st.active) return false;
        if (mvZoneFilter !== 'ALL' && st.zone_status !== mvZoneFilter) return false;

        if (mvSearch.trim()) {
            const sch = schoolById[String(st.school_id)];
            const haystack = `${st.student_name || ''} ${st.student_id_number || ''} ${sch ? sch.school_name : ''
                }`.toLowerCase();
            if (!haystack.includes(mvSearch.toLowerCase())) return false;
        }
        return true;
    });

    const filteredAdminStipends = allStipends.filter((item) => {
        if (
            stipendFilterStaff !== 'ALL' &&
            String(item.staff_id) !== String(stipendFilterStaff)
        ) {
            return false;
        }
        if (
            stipendFilterType !== 'ALL' &&
            String(item.stipend_type_id) !== String(stipendFilterType)
        ) {
            return false;
        }
        const d = item.effective_date ? String(item.effective_date).trim() : '';
        if (stipendStartDate && d < stipendStartDate) return false;
        if (stipendEndDate && d > stipendEndDate) return false;
        return true;
    });

    // Students visible inside the Edit Stipend Modal (active-only by default, multi-school)
    const editModalVisibleStudents = mvStudents.filter((st) => {
        if (!editStipendShowInactive && !st.active) return false;
        if (
            editStipendSchoolFilter !== 'ALL' &&
            String(st.school_id) !== String(editStipendSchoolFilter)
        ) {
            return false;
        }
        if (editStipendStudentSearch.trim()) {
            const q = editStipendStudentSearch.trim().toLowerCase();
            const sch = schoolById[String(st.school_id)];
            const matchName = String(st.student_name || '').toLowerCase().includes(q);
            const matchSchool = String(sch?.school_name || '').toLowerCase().includes(q);
            if (!matchName && !matchSchool) return false;
        }
        return true;
    });

    return (
        <div className="min-h-[calc(100vh-4rem)] bg-[#0f172a] text-slate-100 px-6 py-8">
            <div className="max-w-7xl mx-auto">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
                    <div>
                        <Link to="/" className="text-xs text-amber-400 hover:text-amber-300 font-medium">
                            ← Back to Command Hub
                        </Link>
                        <h1 className="text-2xl font-bold text-white mt-1">Admin & Data Maintenance</h1>
                    </div>

                    <div className="flex flex-wrap gap-2 bg-slate-900 p-1.5 rounded-lg border border-slate-800">
                        {tabs.map((tab) => (
                            <button
                                key={tab.id}
                                onClick={() => setSearchParams({ tab: tab.id })}
                                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${activeTab === tab.id
                                        ? 'bg-amber-600 text-white shadow'
                                        : 'text-slate-400 hover:text-white hover:bg-slate-800'
                                    }`}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* EMPLOYEE ROSTER TAB */}
                {activeTab === 'employees' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <form
                            onSubmit={handleAddEmployee}
                            className="bg-slate-900/90 border border-slate-800 rounded-xl p-6 h-fit"
                        >
                            <h2 className="text-lg font-bold text-white mb-4">Add New Employee</h2>

                            {statusMsg && (
                                <div
                                    className={`mb-4 p-3 rounded-lg text-xs font-medium ${statusMsg.type === 'error'
                                            ? 'bg-red-500/10 text-red-400 border border-red-500/30'
                                            : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                        }`}
                                >
                                    {statusMsg.text}
                                </div>
                            )}

                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                                        Staff ID
                                    </label>
                                    <input
                                        type="number"
                                        required
                                        value={form.staffId}
                                        onChange={(e) => setForm({ ...form, staffId: e.target.value })}
                                        placeholder="e.g. 19298"
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                    />
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-400 mb-1">
                                            First Name
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={form.firstName}
                                            onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                                            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-400 mb-1">
                                            Last Name
                                        </label>
                                        <input
                                            type="text"
                                            required
                                            value={form.lastName}
                                            onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                                            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                        />
                                    </div>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                                        Hire Date
                                    </label>
                                    <input
                                        type="date"
                                        value={form.hireDate}
                                        onChange={(e) => setForm({ ...form, hireDate: e.target.value })}
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                                        Position / Role
                                    </label>
                                    <select
                                        value={form.Position}
                                        onChange={(e) => setForm({ ...form, Position: e.target.value })}
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                    >
                                        <option value="Driver">Driver</option>
                                        <option value="Bus Attendant">Bus Attendant</option>
                                        <option value="Crossing Guard">Crossing Guard</option>
                                        <option value="Cafeteria Monitor">Cafeteria Monitor</option>
                                        <option value="Transportation Office Mgr-7 Hr">Office / Staff</option>
                                    </select>
                                </div>

                                <button
                                    type="submit"
                                    className="w-full bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm py-2.5 rounded-lg transition-colors cursor-pointer"
                                >
                                    + Add to Roster
                                </button>
                            </div>
                        </form>

                        <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800 rounded-xl p-6">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                                <h2 className="text-lg font-bold text-white">
                                    Current Roster ({filteredStaff.length})
                                </h2>
                                <input
                                    type="text"
                                    placeholder="Search name or ID..."
                                    value={search}
                                    onChange={(e) => setSearch(e.target.value)}
                                    className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-sm text-white focus:outline-none focus:border-amber-500"
                                />
                            </div>

                            {loading ? (
                                <p className="text-sm text-slate-400 py-8 text-center">Loading roster...</p>
                            ) : (
                                <div className="overflow-x-auto max-h-130 overflow-y-auto">
                                    <table className="w-full text-left text-sm">
                                        <thead className="text-xs uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                                            <tr>
                                                <th className="py-2.5 px-3">Staff ID</th>
                                                <th className="py-2.5 px-3">Name</th>
                                                <th className="py-2.5 px-3">Position</th>
                                                <th className="py-2.5 px-3">Status</th>
                                                <th className="py-2.5 px-3 text-right">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/60">
                                            {filteredStaff.map((person) => {
                                                const isActive =
                                                    String(person.Active).trim().toLowerCase() === 'yes';
                                                return (
                                                    <tr key={person['Staff ID']} className="hover:bg-slate-800/40">
                                                        <td className="py-2.5 px-3 font-mono text-xs text-slate-400">
                                                            {person['Staff ID']}
                                                        </td>
                                                        <td className="py-2.5 px-3 font-medium text-white">
                                                            {person['Last Name']}, {person['First Name']}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-slate-300">
                                                            {person.Position}
                                                        </td>
                                                        <td className="py-2.5 px-3">
                                                            <span
                                                                className={`text-xs px-2 py-0.5 rounded-full font-medium ${isActive
                                                                        ? 'bg-emerald-500/10 text-emerald-400'
                                                                        : 'bg-slate-800 text-slate-400'
                                                                    }`}
                                                            >
                                                                {isActive ? 'Yes' : 'No'}
                                                            </span>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right">
                                                            <button
                                                                type="button"
                                                                onClick={() => toggleActiveStatus(person)}
                                                                className="text-xs text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
                                                            >
                                                                {isActive ? 'Deactivate' : 'Activate'}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* MCKINNEY-VENTO STUDENT ROSTER TAB */}
                {activeTab === 'mckinney' && (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        {/* Add Student Form */}
                        <form
                            onSubmit={handleAddMvStudent}
                            className="bg-slate-900/90 border border-slate-800 rounded-xl p-6 h-fit"
                        >
                            <h2 className="text-lg font-bold text-white mb-1">
                                Add McKinney-Vento Student
                            </h2>
                            <p className="text-xs text-slate-400 mb-4">
                                Only active <span className="text-amber-400 font-semibold">Out-of-Zone</span>{' '}
                                students appear in the stipend selector.
                            </p>

                            {mvStatusMsg && (
                                <div
                                    className={`mb-4 p-3 rounded-lg text-xs font-medium ${mvStatusMsg.type === 'error'
                                            ? 'bg-red-500/10 text-red-400 border border-red-500/30'
                                            : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                        }`}
                                >
                                    {mvStatusMsg.text}
                                </div>
                            )}

                            <div className="space-y-4">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                                        Student Full Name *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={mvForm.studentName}
                                        onChange={(e) =>
                                            setMvForm({ ...mvForm, studentName: e.target.value })
                                        }
                                        placeholder="Last, First"
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                                        PowerSchool / Student ID (Optional)
                                    </label>
                                    <input
                                        type="text"
                                        value={mvForm.studentIdNumber}
                                        onChange={(e) =>
                                            setMvForm({ ...mvForm, studentIdNumber: e.target.value })
                                        }
                                        placeholder="e.g. 123456"
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                                        School *
                                    </label>
                                    <select
                                        required
                                        value={mvForm.schoolId}
                                        onChange={(e) =>
                                            setMvForm({ ...mvForm, schoolId: e.target.value })
                                        }
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                    >
                                        <option value="">Select School</option>
                                        {schools.map((s) => (
                                            <option key={s.id} value={s.id}>
                                                {s.school_name} ({s.school_number})
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-400 mb-1">
                                        Zone Status *
                                    </label>
                                    <select
                                        value={mvForm.zoneStatus}
                                        onChange={(e) =>
                                            setMvForm({ ...mvForm, zoneStatus: e.target.value })
                                        }
                                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-amber-500"
                                    >
                                        <option value="Out-of-Zone">Out-of-Zone (Eligible for Stipend)</option>
                                        <option value="In-Zone">In-Zone (No Stipend)</option>
                                    </select>
                                </div>

                                <button
                                    type="submit"
                                    className="w-full bg-amber-600 hover:bg-amber-500 text-white font-semibold text-sm py-2.5 rounded-lg transition-colors cursor-pointer"
                                >
                                    + Add Student to Roster
                                </button>
                            </div>
                        </form>

                        {/* Student Roster Table */}
                        <div className="lg:col-span-2 bg-slate-900/90 border border-slate-800 rounded-xl p-6">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                                <h2 className="text-lg font-bold text-white">
                                    McKinney-Vento Roster ({filteredMvStudents.length})
                                </h2>

                                <div className="flex flex-wrap items-center gap-2">
                                    <select
                                        value={mvZoneFilter}
                                        onChange={(e) => setMvZoneFilter(e.target.value)}
                                        className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                    >
                                        <option value="ALL">All Zones</option>
                                        <option value="Out-of-Zone">Out-of-Zone</option>
                                        <option value="In-Zone">In-Zone</option>
                                    </select>

                                    <select
                                        value={mvStatusFilter}
                                        onChange={(e) => setMvStatusFilter(e.target.value)}
                                        className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-white"
                                    >
                                        <option value="active">Active Only</option>
                                        <option value="inactive">Inactive Only</option>
                                        <option value="all">All Statuses</option>
                                    </select>

                                    <input
                                        type="text"
                                        placeholder="Search student, ID, school..."
                                        value={mvSearch}
                                        onChange={(e) => setMvSearch(e.target.value)}
                                        className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-500"
                                    />
                                </div>
                            </div>

                            {mvLoading ? (
                                <p className="text-sm text-slate-400 py-8 text-center">
                                    Loading McKinney-Vento students...
                                </p>
                            ) : filteredMvStudents.length === 0 ? (
                                <p className="text-sm text-slate-400 py-8 text-center">
                                    No students match the current filter.
                                </p>
                            ) : (
                                <div className="overflow-x-auto max-h-130 overflow-y-auto">
                                    <table className="w-full text-left text-sm">
                                        <thead className="text-xs uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                                            <tr>
                                                <th className="py-2.5 px-3">Student</th>
                                                <th className="py-2.5 px-3">School</th>
                                                <th className="py-2.5 px-3">Zone</th>
                                                <th className="py-2.5 px-3">Status</th>
                                                <th className="py-2.5 px-3 text-right">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/60">
                                            {filteredMvStudents.map((st) => {
                                                const sch = schoolById[String(st.school_id)];
                                                const isOutOfZone = st.zone_status === 'Out-of-Zone';
                                                return (
                                                    <tr key={st.id} className="hover:bg-slate-800/40">
                                                        <td className="py-2.5 px-3">
                                                            <div className="font-medium text-white">
                                                                {st.student_name}
                                                            </div>
                                                            {st.student_id_number && (
                                                                <div className="text-[11px] font-mono text-slate-400">
                                                                    ID: {st.student_id_number}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-xs text-slate-300">
                                                            {sch ? sch.school_name : 'Unassigned'}
                                                        </td>
                                                        <td className="py-2.5 px-3">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleToggleMvZone(st)}
                                                                title="Click to toggle Out-of-Zone / In-Zone"
                                                                className={`text-xs px-2.5 py-0.5 rounded-full font-semibold cursor-pointer transition-colors ${isOutOfZone
                                                                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30'
                                                                        : 'bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25'
                                                                    }`}
                                                            >
                                                                {st.zone_status}
                                                            </button>
                                                        </td>
                                                        <td className="py-2.5 px-3">
                                                            <span
                                                                className={`text-xs px-2 py-0.5 rounded-full font-medium ${st.active
                                                                        ? 'bg-emerald-500/10 text-emerald-400'
                                                                        : 'bg-slate-800 text-slate-400'
                                                                    }`}
                                                            >
                                                                {st.active ? 'Active' : 'Inactive'}
                                                            </span>
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right space-x-3 whitespace-nowrap">
                                                            <button
                                                                type="button"
                                                                onClick={() => setEditingStudent({ ...st })}
                                                                className="text-xs text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                                                            >
                                                                Edit
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleToggleMvActive(st)}
                                                                className="text-xs text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
                                                            >
                                                                {st.active ? 'Deactivate' : 'Activate'}
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* EDIT STIPEND ENTRIES TAB */}
                {activeTab === 'stipends' && (
                    <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-6">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
                            <div>
                                <h2 className="text-lg font-bold text-white">
                                    Edit Stipend Entries ({filteredAdminStipends.length})
                                </h2>
                                <p className="text-xs text-slate-400">
                                    Correct stipend quantities, rates, dates, or McKinney-Vento student assignments across schools.
                                </p>
                            </div>
                        </div>

                        {/* Filter Bar */}
                        <div className="flex flex-wrap items-center gap-2.5 mb-5 p-3 rounded-lg bg-slate-950/60 border border-slate-800">
                            <select
                                value={stipendFilterStaff}
                                onChange={(e) => setStipendFilterStaff(e.target.value)}
                                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                            >
                                <option value="ALL">All Employees</option>
                                {staffList.map((emp) => (
                                    <option key={emp['Staff ID']} value={emp['Staff ID']}>
                                        {emp['Last Name']}, {emp['First Name']}
                                    </option>
                                ))}
                            </select>

                            <select
                                value={stipendFilterType}
                                onChange={(e) => setStipendFilterType(e.target.value)}
                                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                            >
                                <option value="ALL">All Stipend Types</option>
                                {stipendTypes.map((t) => (
                                    <option key={t.id} value={t.id}>
                                        {t.name}
                                    </option>
                                ))}
                            </select>

                            <input
                                type="date"
                                value={stipendStartDate}
                                onChange={(e) => setStipendStartDate(e.target.value)}
                                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                            />
                            <input
                                type="date"
                                value={stipendEndDate}
                                onChange={(e) => setStipendEndDate(e.target.value)}
                                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                            />

                            <button
                                type="button"
                                onClick={() => {
                                    setStipendFilterStaff('ALL');
                                    setStipendFilterType('ALL');
                                    setStipendStartDate('');
                                    setStipendEndDate('');
                                }}
                                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
                            >
                                Reset
                            </button>
                        </div>

                        {stipendsLoading ? (
                            <p className="text-sm text-slate-400 py-8 text-center">
                                Loading stipend records...
                            </p>
                        ) : filteredAdminStipends.length === 0 ? (
                            <p className="text-sm text-slate-400 py-8 text-center">
                                No stipend entries match the current filters.
                            </p>
                        ) : (
                            <div className="overflow-x-auto max-h-140 overflow-y-auto">
                                <table className="w-full text-left text-xs">
                                    <thead className="uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                                        <tr>
                                            <th className="py-2.5 px-3">Date</th>
                                            <th className="py-2.5 px-3">Employee</th>
                                            <th className="py-2.5 px-3">Stipend Type & Students</th>
                                            <th className="py-2.5 px-3 text-center">Qty</th>
                                            <th className="py-2.5 px-3 text-right">Rate</th>
                                            <th className="py-2.5 px-3 text-right">Total</th>
                                            <th className="py-2.5 px-3 text-center">Status</th>
                                            <th className="py-2.5 px-3 text-right">Action</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-800/60">
                                        {filteredAdminStipends.map((item) => {
                                            const emp = staffById[String(item.staff_id)];
                                            const typeObj = typeById[String(item.stipend_type_id)];
                                            const rate =
                                                item.custom_rate !== null &&
                                                    item.custom_rate !== undefined &&
                                                    item.custom_rate !== ''
                                                    ? parseFloat(item.custom_rate)
                                                    : parseFloat(typeObj?.default_rate || 0);
                                            const total = ((item.quantity || 0) * rate).toFixed(2);
                                            const linkedIds = stipendStudentsMap[String(item.id)] || [];

                                            return (
                                                <tr key={item.id} className="hover:bg-slate-800/40">
                                                    <td className="py-2.5 px-3 font-medium text-white whitespace-nowrap">
                                                        {item.effective_date}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-slate-200 whitespace-nowrap">
                                                        {emp
                                                            ? `${emp['Last Name']}, ${emp['First Name']}`
                                                            : `Staff #${item.staff_id}`}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-slate-300">
                                                        <div className="font-medium">
                                                            {typeObj
                                                                ? typeObj.name
                                                                : `Type #${item.stipend_type_id}`}
                                                        </div>
                                                        {linkedIds.length > 0 && (
                                                            <div className="flex flex-wrap gap-1 mt-1">
                                                                {linkedIds.map((sid) => {
                                                                    const st = mvStudentById[String(sid)];
                                                                    const sch = st
                                                                        ? schoolById[String(st.school_id)]
                                                                        : null;
                                                                    return (
                                                                        <span
                                                                            key={sid}
                                                                            className="inline-block px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px]"
                                                                        >
                                                                            {st ? st.student_name : `ID #${sid}`}
                                                                            {sch ? ` (${sch.school_name})` : ''}
                                                                        </span>
                                                                    );
                                                                })}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-center font-semibold">
                                                        {item.quantity}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right text-slate-300">
                                                        ${rate.toFixed(2)}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right font-bold text-emerald-400">
                                                        ${total}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-center whitespace-nowrap">
                                                        {item.invoiced ? (
                                                            <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-semibold">
                                                                Invoiced
                                                                {item.invoice_number
                                                                    ? ` #${item.invoice_number}`
                                                                    : ''}
                                                            </span>
                                                        ) : (
                                                            <span className="text-slate-500">Open</span>
                                                        )}
                                                    </td>
                                                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                                                        <button
                                                            type="button"
                                                            onClick={() => openEditStipendModal(item)}
                                                            className="px-2.5 py-1 bg-sky-600/20 hover:bg-sky-600/40 border border-sky-500/40 text-sky-300 rounded font-semibold cursor-pointer"
                                                        >
                                                            Edit
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {/* EDIT STIPEND ENTRY MODAL */}
                {editingStipend && (
                    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
                        <div className="bg-slate-900 border border-slate-700 rounded-xl p-6 max-w-xl w-full max-h-[90vh] overflow-y-auto shadow-2xl">
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="text-base font-bold text-white">
                                    Edit Stipend Entry #{editingStipend.id}
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => setEditingStipend(null)}
                                    className="text-slate-400 hover:text-white text-lg cursor-pointer"
                                >
                                    ✕
                                </button>
                            </div>

                            {editingStipend.invoiced && (
                                <div className="mb-4 p-3 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-200 text-xs">
                                    <strong>Heads up:</strong> This stipend is marked as invoiced
                                    {editingStipend.invoice_number
                                        ? ` (${editingStipend.invoice_number})`
                                        : ''}
                                    . Saving changes here will update the underlying record directly.
                                </div>
                            )}

                            <form onSubmit={handleSaveEditedStipend} className="space-y-4">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                                            Employee *
                                        </label>
                                        <select
                                            required
                                            value={editingStipend.staff_id}
                                            onChange={(e) =>
                                                setEditingStipend({
                                                    ...editingStipend,
                                                    staff_id: e.target.value,
                                                })
                                            }
                                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                                        >
                                            {staffList.map((emp) => (
                                                <option key={emp['Staff ID']} value={emp['Staff ID']}>
                                                    {emp['Last Name']}, {emp['First Name']} (#{emp['Staff ID']})
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                                            Effective Date *
                                        </label>
                                        <input
                                            type="date"
                                            required
                                            value={editingStipend.effective_date || ''}
                                            onChange={(e) =>
                                                setEditingStipend({
                                                    ...editingStipend,
                                                    effective_date: e.target.value,
                                                })
                                            }
                                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                                        />
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                                            Stipend Type *
                                        </label>
                                        <select
                                            required
                                            value={editingStipend.stipend_type_id}
                                            onChange={(e) =>
                                                setEditingStipend({
                                                    ...editingStipend,
                                                    stipend_type_id: e.target.value,
                                                })
                                            }
                                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                                        >
                                            {stipendTypes.map((t) => (
                                                <option key={t.id} value={t.id}>
                                                    {t.name}
                                                </option>
                                            ))}
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                                            Quantity *
                                        </label>
                                        <input
                                            type="number"
                                            min="1"
                                            required
                                            value={editingStipend.quantity}
                                            onChange={(e) =>
                                                setEditingStipend({
                                                    ...editingStipend,
                                                    quantity: e.target.value,
                                                })
                                            }
                                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                                        />
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                                            Rate ($) *
                                        </label>
                                        <input
                                            type="number"
                                            step="0.01"
                                            required
                                            value={editingStipend.custom_rate}
                                            onChange={(e) =>
                                                setEditingStipend({
                                                    ...editingStipend,
                                                    custom_rate: e.target.value,
                                                })
                                            }
                                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white"
                                        />
                                    </div>
                                </div>

                                <div className="text-right text-xs text-slate-400">
                                    Updated Entry Total:{' '}
                                    <span className="text-emerald-400 font-bold text-sm">
                                        $
                                        {(
                                            (parseInt(editingStipend.quantity, 10) || 0) *
                                            (parseFloat(editingStipend.custom_rate) || 0)
                                        ).toFixed(2)}
                                    </span>
                                </div>

                                {/* McKinney-Vento Multi-School Student Assignment Section */}
                                {isMcKinneyVentoType(editingStipend.stipend_type_id) && (
                                    <div className="pt-3 border-t border-slate-800 space-y-3">
                                        <div className="flex items-center justify-between">
                                            <span className="text-xs font-bold text-amber-400">
                                                Assigned McKinney-Vento Students ({editStipendStudentIds.length})
                                            </span>
                                            {editStipendStudentIds.length > 0 && (
                                                <button
                                                    type="button"
                                                    onClick={() => setEditStipendStudentIds([])}
                                                    className="text-[11px] text-slate-300 hover:text-white underline cursor-pointer"
                                                >
                                                    Clear All
                                                </button>
                                            )}
                                        </div>

                                        {/* Selected Student Chips */}
                                        {editStipendStudentIds.length > 0 && (
                                            <div className="flex flex-wrap gap-1.5 p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 max-h-24 overflow-y-auto">
                                                {editStipendStudentIds.map((sid) => {
                                                    const st = mvStudentById[String(sid)];
                                                    const sch = st
                                                        ? schoolById[String(st.school_id)]
                                                        : null;
                                                    return (
                                                        <span
                                                            key={sid}
                                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-900 border border-amber-500/40 text-amber-200 text-[11px]"
                                                        >
                                                            <span>
                                                                {st ? st.student_name : `ID #${sid}`}
                                                                {sch ? ` (${sch.school_name})` : ''}
                                                            </span>
                                                            <button
                                                                type="button"
                                                                onClick={() =>
                                                                    setEditStipendStudentIds((prev) =>
                                                                        prev.filter((id) => id !== sid)
                                                                    )
                                                                }
                                                                className="text-amber-400 hover:text-white ml-0.5 cursor-pointer"
                                                            >
                                                                ×
                                                            </button>
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        )}

                                        {/* Multi-School & Search Controls */}
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                            <select
                                                value={editStipendSchoolFilter}
                                                onChange={(e) =>
                                                    setEditStipendSchoolFilter(e.target.value)
                                                }
                                                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                                            >
                                                <option value="ALL">All Schools</option>
                                                {schools.map((sch) => (
                                                    <option key={sch.id} value={sch.id}>
                                                        {sch.school_name}
                                                    </option>
                                                ))}
                                            </select>

                                            <input
                                                type="text"
                                                value={editStipendStudentSearch}
                                                onChange={(e) =>
                                                    setEditStipendStudentSearch(e.target.value)
                                                }
                                                placeholder="Search student or school..."
                                                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-white"
                                            />
                                        </div>

                                        <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                                            <input
                                                type="checkbox"
                                                checked={editStipendShowInactive}
                                                onChange={(e) =>
                                                    setEditStipendShowInactive(e.target.checked)
                                                }
                                                className="accent-amber-500 rounded cursor-pointer"
                                            />
                                            <span>Include inactive students</span>
                                        </label>

                                        {/* Student Checklist */}
                                        <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 max-h-44 overflow-y-auto space-y-1">
                                            {editModalVisibleStudents.length === 0 ? (
                                                <p className="text-xs text-slate-500 py-2 text-center">
                                                    No matching students found.
                                                </p>
                                            ) : (
                                                editModalVisibleStudents.map((st) => {
                                                    const checked = editStipendStudentIds.includes(
                                                        st.id
                                                    );
                                                    const sch = schoolById[String(st.school_id)];
                                                    return (
                                                        <label
                                                            key={st.id}
                                                            className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded cursor-pointer text-xs ${checked
                                                                    ? 'bg-amber-500/15 border border-amber-500/40'
                                                                    : 'bg-slate-900/80 hover:bg-slate-800 border border-transparent'
                                                                }`}
                                                        >
                                                            <input
                                                                type="checkbox"
                                                                checked={checked}
                                                                onChange={() =>
                                                                    setEditStipendStudentIds((prev) =>
                                                                        prev.includes(st.id)
                                                                            ? prev.filter(
                                                                                (id) => id !== st.id
                                                                            )
                                                                            : [...prev, st.id]
                                                                    )
                                                                }
                                                                className="accent-amber-500 rounded cursor-pointer"
                                                            />
                                                            <span className="text-white font-medium flex-1 truncate">
                                                                {st.student_name}
                                                                {sch && (
                                                                    <span className="text-slate-400 font-normal">
                                                                        {' '}
                                                                        • {sch.school_name}
                                                                    </span>
                                                                )}
                                                            </span>
                                                            <span className="text-[10px] text-slate-400 shrink-0">
                                                                {st.zone_status}
                                                                {!st.active ? ' • Inactive' : ''}
                                                            </span>
                                                        </label>
                                                    );
                                                })
                                            )}
                                        </div>
                                    </div>
                                )}

                                <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                                    <button
                                        type="button"
                                        onClick={() => setEditingStipend(null)}
                                        className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingStipendEdit}
                                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50"
                                    >
                                        {savingStipendEdit ? 'Saving...' : 'Save Changes'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* EDIT MCKINNEY-VENTO STUDENT MODAL */}
                {editingStudent && (
                    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4">
                        <div className="bg-slate-900 border border-slate-700 rounded-xl p-6 max-w-md w-full shadow-2xl">
                            <div className="flex items-center justify-between mb-4">
                                <h3 className="text-base font-bold text-white">
                                    Edit McKinney-Vento Student
                                </h3>
                                <button
                                    type="button"
                                    onClick={() => setEditingStudent(null)}
                                    className="text-slate-400 hover:text-white text-lg cursor-pointer"
                                >
                                    ✕
                                </button>
                            </div>

                            <form onSubmit={handleSaveEditedStudent} className="space-y-3">
                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                                        Student Full Name *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={editingStudent.student_name}
                                        onChange={(e) =>
                                            setEditingStudent({
                                                ...editingStudent,
                                                student_name: e.target.value,
                                            })
                                        }
                                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                                        PowerSchool / Student ID
                                    </label>
                                    <input
                                        type="text"
                                        value={editingStudent.student_id_number || ''}
                                        onChange={(e) =>
                                            setEditingStudent({
                                                ...editingStudent,
                                                student_id_number: e.target.value,
                                            })
                                        }
                                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-semibold text-slate-300 mb-1">
                                        School *
                                    </label>
                                    <select
                                        required
                                        value={editingStudent.school_id || ''}
                                        onChange={(e) =>
                                            setEditingStudent({
                                                ...editingStudent,
                                                school_id: e.target.value,
                                            })
                                        }
                                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                                    >
                                        <option value="">Select School</option>
                                        {schools.map((s) => (
                                            <option key={s.id} value={s.id}>
                                                {s.school_name} ({s.school_number})
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                                            Zone Status
                                        </label>
                                        <select
                                            value={editingStudent.zone_status}
                                            onChange={(e) =>
                                                setEditingStudent({
                                                    ...editingStudent,
                                                    zone_status: e.target.value,
                                                })
                                            }
                                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                                        >
                                            <option value="Out-of-Zone">Out-of-Zone</option>
                                            <option value="In-Zone">In-Zone</option>
                                        </select>
                                    </div>

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-300 mb-1">
                                            Roster Status
                                        </label>
                                        <select
                                            value={editingStudent.active ? 'true' : 'false'}
                                            onChange={(e) =>
                                                setEditingStudent({
                                                    ...editingStudent,
                                                    active: e.target.value === 'true',
                                                })
                                            }
                                            className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white"
                                        >
                                            <option value="true">Active</option>
                                            <option value="false">Inactive</option>
                                        </select>
                                    </div>
                                </div>

                                <div className="flex justify-end gap-2 pt-3">
                                    <button
                                        type="button"
                                        onClick={() => setEditingStudent(null)}
                                        className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold rounded-lg cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingEdit}
                                        className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold rounded-lg cursor-pointer disabled:opacity-50"
                                    >
                                        {savingEdit ? 'Saving...' : 'Save Changes'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                )}

                {/* SCHOOL INFO UPLOADER TAB */}
                {activeTab === 'schoolInfoUploader' && (
                    <SchoolInfoUploader onUploadComplete={() => console.log('School info updated successfully')} />
                )}

                {/* DATA CLEANUP TAB */}
                {activeTab === 'cleanup' && (
                    <div className="space-y-6">
                        <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-8 text-center space-y-6">
                            <div>
                                <h2 className="text-lg font-bold text-white">Database Audit & Record Cleanup</h2>
                                <p className="text-sm text-slate-400 mt-1">
                                    CSV uploaders and locked invoice overrides.
                                </p>
                            </div>

                            <div className="flex flex-wrap justify-center gap-6">
                                <RunCountsUploader
                                    onUploadComplete={() => console.log('Run counts updated successfully')}
                                />
                                <RunsUploader
                                    onUploadComplete={() => console.log('Runs table updated successfully')}
                                />
                                <FieldTripUploader
                                    onUploadComplete={() => console.log('Field trips updated successfully')}
                                />
                            </div>
                        </div>

                        {/* Locked Invoiced Stipends Override Table */}
                        <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-6">
                            <div className="flex items-center justify-between mb-4">
                                <div>
                                    <h3 className="text-base font-bold text-white">
                                        Invoiced & Locked Stipends ({lockedStipends.length})
                                    </h3>
                                    <p className="text-xs text-slate-400">
                                        Unlock individual entries here if a billed batch needs correction or re-invoicing.
                                    </p>
                                </div>
                            </div>

                            {lockedLoading ? (
                                <p className="text-sm text-slate-400 py-6 text-center">
                                    Loading locked stipend records...
                                </p>
                            ) : lockedStipends.length === 0 ? (
                                <p className="text-sm text-slate-400 py-6 text-center">
                                    No stipends are currently locked as invoiced.
                                </p>
                            ) : (
                                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                                    <table className="w-full text-left text-xs">
                                        <thead className="uppercase text-slate-400 border-b border-slate-800 sticky top-0 bg-slate-900">
                                            <tr>
                                                <th className="py-2.5 px-3">Date</th>
                                                <th className="py-2.5 px-3">Employee</th>
                                                <th className="py-2.5 px-3 text-center">Qty</th>
                                                <th className="py-2.5 px-3">Invoice #</th>
                                                <th className="py-2.5 px-3">Locked On</th>
                                                <th className="py-2.5 px-3 text-right">Action</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-800/60">
                                            {lockedStipends.map((st) => {
                                                const emp = staffById[String(st.staff_id)];
                                                return (
                                                    <tr key={st.id} className="hover:bg-slate-800/40">
                                                        <td className="py-2.5 px-3 font-medium text-white">
                                                            {st.effective_date}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-slate-300">
                                                            {emp
                                                                ? `${emp['Last Name']}, ${emp['First Name']}`
                                                                : `Staff #${st.staff_id}`}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-center">
                                                            {st.quantity}
                                                        </td>
                                                        <td className="py-2.5 px-3 font-mono text-amber-300">
                                                            {st.invoice_number || '-'}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-slate-400">
                                                            {st.invoiced_at
                                                                ? new Date(st.invoiced_at).toLocaleDateString()
                                                                : '-'}
                                                        </td>
                                                        <td className="py-2.5 px-3 text-right">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleUnlockStipend(st)}
                                                                className="px-2.5 py-1 bg-amber-600/20 hover:bg-amber-600/40 border border-amber-500/40 text-amber-300 rounded font-semibold cursor-pointer"
                                                            >
                                                                Unlock
                                                            </button>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}