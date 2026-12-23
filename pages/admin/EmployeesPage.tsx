import React, { useEffect, useState, useRef } from 'react';
import { Plus, Pencil, Trash2, Search, Upload, Download, Filter, ArrowUpDown, ChevronUp, ChevronDown, Calendar as CalendarIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { Employee } from '../../types';
import { createEmployee, updateEmployee, deleteEmployee, addEmployeeSchedule, importBulkEmployeeSchedules } from '../../services/admin';
import EmployeeModal from '../../components/admin/EmployeeModal';
import { calculateSeniority, getSeniorityRange } from '../../lib/hrUtils';
import TableHeaderFilter from '../../components/ui/TableHeaderFilter';
import { hasEmployeeScheduleChanges } from '../../lib/employeeScheduleForm';

interface ImportResult {
    success: number;
    failed: number;
    errors: { line: number; name: string; error: string }[];
}

// 健壯的 CSV 解析器，支援雙引號中的逗號與換行
const parseCSV = (text: string) => {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentField = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        const nextChar = text[i + 1];

        if (inQuotes) {
            if (char === '"') {
                if (nextChar === '"') {
                    currentField += '"';
                    i++;
                } else {
                    inQuotes = false;
                }
            } else {
                currentField += char;
            }
        } else {
            if (char === '"') {
                inQuotes = true;
            } else if (char === ',') {
                currentRow.push(currentField.trim());
                currentField = '';
            } else if (char === '\r' || char === '\n') {
                currentRow.push(currentField.trim());
                if (currentRow.length > 0 && currentRow.some(f => f !== '')) {
                    rows.push(currentRow);
                }
                currentRow = [];
                currentField = '';
                if (char === '\r' && nextChar === '\n') i++;
            } else {
                currentField += char;
            }
        }
    }

    if (currentField || currentRow.length > 0) {
        currentRow.push(currentField.trim());
        rows.push(currentRow);
    }

    return rows;
};

const EmployeesPage: React.FC = () => {
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedDept, setSelectedDept] = useState('ALL');
    const [importing, setImporting] = useState(false);
    const [sortConfig, setSortConfig] = useState<{ key: keyof Employee | 'seniority'; direction: 'asc' | 'desc' }>({ key: 'name', direction: 'asc' });
    const fileInputRef = useRef<HTMLInputElement>(null);
    const scheduleFileInputRef = useRef<HTMLInputElement>(null);
    const navigate = useNavigate();

    const [isModalOpen, setIsModalOpen] = useState(false);
    const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);

    // 表格標題篩選狀態
    const [columnFilters, setColumnFilters] = useState<{
        name: string[];
        gender: string[];
        department: string[];
        seniorityRange: string[];
        status: boolean[];
        bank_name: string[];
        bank_account: string[];
    }>({
        name: [],
        gender: [],
        department: [],
        seniorityRange: [],
        status: [],
        bank_name: [],
        bank_account: []
    });

    useEffect(() => {
        fetchEmployees();
    }, []);

    const fetchEmployees = async () => {
        setLoading(true);
        try {
            const { data, error } = await supabase
                .from('employees')
                .select('*')
                .order('name');
            if (error) throw error;
            setEmployees(data || []);
        } catch (error) {
            console.error('Error fetching employees:', error);
        } finally {
            setLoading(false);
        }
    };

    const handleCreate = () => {
        setEditingEmployee(null);
        setIsModalOpen(true);
    };

    const handleEdit = (employee: Employee) => {
        setEditingEmployee(employee);
        setIsModalOpen(true);
    };

    const handleDelete = async (employee: Employee) => {
        if (!confirm(`確定要將員工 ${employee.name} 設為離職狀態嗎？`)) {
            return;
        }

        const result = await deleteEmployee(employee.id);
        if (result.success) {
            fetchEmployees();
        } else {
            alert(`操作失敗: ${result.error}`);
        }
    };

    const handleSubmit = async (data: Partial<Employee>) => {
        let result;
        const {
            schedule_effective_date,
            work_start_time,
            work_end_time,
            break_start_time,
            break_end_time,
            break2_start_time,
            break2_end_time,
            break3_start_time,
            break3_end_time,
            rest_days,
            salary_type,
            standard_daily_hours,
            ...basicInfo
        } = data;

        const scheduleChanged = editingEmployee && hasEmployeeScheduleChanges(editingEmployee, data);
        if (scheduleChanged && !schedule_effective_date) {
            throw new Error('班表變更請明確指定生效日期，或至「班表紀錄」新增。');
        }

        if (editingEmployee) {
            result = await updateEmployee(editingEmployee.id, basicInfo);
            if (result.success && scheduleChanged && schedule_effective_date) {
                // 記錄班表異動
                const scheduleResult = await addEmployeeSchedule({
                    employee_id: editingEmployee.id,
                    effective_date: schedule_effective_date,
                    work_start_time,
                    work_end_time,
                    break_start_time,
                    break_end_time,
                    break2_start_time,
                    break2_end_time,
                    break3_start_time,
                    break3_end_time,
                    rest_days,
                    salary_type,
                    standard_daily_hours
                } as any);
                if (!scheduleResult.success) {
                    throw new Error(`基本資料已儲存，但班表儲存失敗：${scheduleResult.error}`);
                }
            }
        } else {
            result = await createEmployee(basicInfo);
            if (result.success && result.data) {
                // 新增員工時，同步建立第一筆歷史班表紀錄
                const scheduleResult = await addEmployeeSchedule({
                    employee_id: result.data.id,
                    effective_date: schedule_effective_date || result.data.join_date || new Date().toISOString().split('T')[0],
                    work_start_time,
                    work_end_time,
                    break_start_time,
                    break_end_time,
                    break2_start_time,
                    break2_end_time,
                    break3_start_time,
                    break3_end_time,
                    rest_days,
                    salary_type,
                    standard_daily_hours
                } as any);
                if (!scheduleResult.success) {
                    throw new Error(`員工已建立，但初始班表儲存失敗：${scheduleResult.error}`);
                }
            }
        }

        if (!result.success) {
            throw new Error(result.error);
        }

        fetchEmployees();
    };

    const handleSort = (key: keyof Employee | 'seniority') => {
        setSortConfig(prev => ({
            key,
            direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc'
        }));
    };

    const handleImportClick = () => {
        fileInputRef.current?.click();
    };

    const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        if (!file.name.endsWith('.csv')) {
            alert('請選擇 CSV 檔案');
            return;
        }
        setImporting(true);
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const text = e.target?.result as string;
                const rows = parseCSV(text);

                if (rows.length <= 1) {
                    alert('檔案中沒有資料');
                    return;
                }

                let success = 0;
                let failed = 0;
                const errors: { line: number; name: string; error: string }[] = [];

                // 從第二行開始（跳過標題）
                for (let i = 1; i < rows.length; i++) {
                    const values = rows[i];
                    if (values.length < 3) {
                        failed++;
                        errors.push({ line: i + 1, name: values[0] || '未知', error: '欄位數量不足' });
                        continue;
                    }

                    // 映射 24 個欄位 (含銀行名稱與帳號)
                    // [姓名, 帳號, PIN, 部門, 職務, 性別, 生日, 到職日, Gmail, 電話, 地址, 緊急聯絡人, 關係, 緊急電話, 加保, 退保, 上班時間, 下班時間, 休息開始, 休息結束, 薪資類型, 標準工時, 銀行名稱, 銀行帳號]
                    const [
                        name, username, pin, department, position, gender,
                        birth_date, join_date, gmail, contact_phone, mailing_address,
                        emergency_contact_name, emergency_contact_relationship, emergency_contact_phone,
                        insurance_start_date, insurance_end_date,
                        work_start_time, work_end_time, break_start_time, break_end_time,
                        salary_type, standard_daily_hours, bank_name, bank_account
                    ] = values;

                    const employeeData: Partial<Employee> = {
                        name,
                        username: username || name,
                        pin,
                        department,
                        position,
                        gender: (gender === 'MALE' || gender === 'FEMALE' || gender === 'OTHER') ? gender : undefined,
                        birth_date: birth_date || undefined,
                        join_date: join_date || undefined,
                        gmail: gmail || undefined,
                        contact_phone: contact_phone || undefined,
                        mailing_address: mailing_address || undefined,
                        emergency_contact_name: emergency_contact_name || undefined,
                        emergency_contact_relationship: emergency_contact_relationship || undefined,
                        emergency_contact_phone: emergency_contact_phone || undefined,
                        insurance_start_date: insurance_start_date || undefined,
                        insurance_end_date: insurance_end_date || undefined,
                        work_start_time: work_start_time || undefined,
                        work_end_time: work_end_time || undefined,
                        break_start_time: break_start_time || undefined,
                        break_end_time: break_end_time || undefined,
                        salary_type: (salary_type === 'MONTHLY' || salary_type === 'HOURLY') ? salary_type : undefined,
                        standard_daily_hours: standard_daily_hours ? parseFloat(standard_daily_hours) : undefined,
                        bank_name: bank_name || undefined,
                        bank_account: bank_account || undefined,
                        is_active: true
                    };

                    const res = await createEmployee(employeeData);
                    if (res.success) {
                        success++;
                    } else {
                        failed++;
                        errors.push({ line: i + 1, name: name || '未知', error: res.error || '不明錯誤' });
                    }
                }

                let resultMsg = `匯入完成！\n成功：${success} 筆\n失敗：${failed} 筆`;
                if (errors.length > 0) {
                    resultMsg += `\n\n失敗詳情：\n` + errors.map(e => `第 ${e.line} 行(${e.name}): ${e.error}`).join('\n');
                }

                alert(resultMsg);
                fetchEmployees();
            } catch (error: any) {
                alert(`匯入執行錯誤：${error.message}`);
            } finally {
                setImporting(false);
                if (fileInputRef.current) fileInputRef.current.value = '';
            }
        };
        reader.readAsText(file, 'UTF-8');
    };

    const handleDownloadTemplate = () => {
        // 更新下載範本，包含帳號與其他擴展欄位 (新增銀行名稱與帳號)
        const headers = [
            '姓名', '帳號(可與姓名相同)', 'PIN碼(6位)', '部門', '職務', '性別(MALE/FEMALE/OTHER)',
            '出生日期(YYYY-MM-DD)', '到職日期(YYYY-MM-DD)', 'Gmail', '通訊電話',
            '通訊地址', '緊急聯絡人姓名', '緊急聯絡人關係', '緊急聯絡人電話',
            '勞保加保日期(YYYY-MM-DD)', '勞保退保日期(YYYY-MM-DD)',
            '上班時間(HH:mm)', '下班時間(HH:mm)', '休息開始(HH:mm)', '休息結束(HH:mm)',
            '薪資類型(MONTHLY/HOURLY)', '每日標準工時', '銀行名稱', '銀行帳號'
        ].join(',');

        const example = [
            '王小明', 'xiaoming_wang', '123456', '行政部', '行政助理', 'MALE',
            '1990-05-20', '2023-01-01', 'xiaoming@gmail.com', '0912345678',
            '台北市中正區123號', '王大明', '父子', '0987654321',
            '2023-01-01', '',
            '08:00', '17:00', '12:00', '13:00',
            'MONTHLY', '8.0', '台灣銀行', '012345678901'
        ].join(',');

        const template = `${headers}\n${example}`;
        const blob = new Blob(['\uFEFF' + template], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', '員工擴展資料匯入範本.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const handleScheduleImportClick = () => {
        scheduleFileInputRef.current?.click();
    };

    const handleScheduleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        if (!file.name.endsWith('.csv')) {
            alert('請選擇 CSV 檔案');
            return;
        }
        setImporting(true);
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                const text = e.target?.result as string;
                const rows = parseCSV(text);

                if (rows.length <= 1) {
                    alert('檔案中沒有資料');
                    return;
                }

                const importLogs: any[] = [];
                for (let i = 1; i < rows.length; i++) {
                    const values = rows[i];
                    if (values.length < 6) {
                        continue;
                    }

                    const [
                        name, pin, effective_date, salary_type,
                        work_start_time, work_end_time,
                        break_start_time, break_end_time,
                        break2_start_time, break2_end_time,
                        break3_start_time, break3_end_time,
                        standard_daily_hours, base_salary,
                        allowance_manager, allowance_license, other_allowance,
                        rest_days, note
                    ] = values;

                    if (!effective_date) continue;

                    const baseSalaryVal = salary_type === 'MONTHLY' ? base_salary : '0';
                    const hourlyRateVal = salary_type === 'HOURLY' ? base_salary : '0';

                    importLogs.push({
                        name,
                        pin,
                        effective_date,
                        salary_type,
                        work_start_time,
                        work_end_time,
                        break_start_time,
                        break_end_time,
                        break2_start_time,
                        break2_end_time,
                        break3_start_time,
                        break3_end_time,
                        standard_daily_hours,
                        base_salary: baseSalaryVal,
                        hourly_rate: hourlyRateVal,
                        allowance_manager,
                        allowance_license,
                        other_allowance,
                        rest_days,
                        note
                    });
                }

                if (importLogs.length === 0) {
                    alert('找不到有效的班表與薪資異動資料');
                    return;
                }

                const res = await importBulkEmployeeSchedules(importLogs);
                let resultMsg = `歷史紀錄匯入完成！\n成功：${res.succeeded} 筆\n失敗：${res.failed} 筆`;
                if (res.errors && res.errors.length > 0) {
                    resultMsg += `\n\n失敗詳情：\n` + res.errors.map(err => `第 ${err.line} 行 (${err.name}): ${err.error}`).join('\n');
                }

                alert(resultMsg);
                fetchEmployees();
            } catch (error: any) {
                alert(`歷史紀錄匯入執行錯誤：${error.message}`);
            } finally {
                setImporting(false);
                if (scheduleFileInputRef.current) scheduleFileInputRef.current.value = '';
            }
        };
        reader.readAsText(file, 'UTF-8');
    };

    const handleDownloadScheduleTemplate = () => {
        const headers = [
            '姓名(供檢視)', 'PIN碼(6位，必填)', '生效日期(YYYY-MM-DD)', '薪資類型(MONTHLY/HOURLY)',
            '上班時間(HH:mm)', '下班時間(HH:mm)', '主要休息開始(HH:mm)', '主要休息結束(HH:mm)',
            '第二組休息開始(選填)', '第二組休息結束(選填)', '第三組休息開始(選填)', '第三組休息結束(選填)',
            '每日標準工時(選填)', '底薪或基本時薪', '主管加給(選填)', '證照加給(選填)', '其他津貼(選填)',
            '每週休息日(數字分號分隔，如0;6表示日和六)', '備註(選填)'
        ].join(',');

        const example = [
            '林雅雯', '123456', '2024-01-01', 'MONTHLY',
            '08:00', '17:00', '12:00', '13:00',
            '', '', '', '',
            '8.0', '37410', '0', '0', '0',
            '0;6', '調薪與更新班表'
        ].join(',');

        const template = `${headers}\n${example}`;
        const blob = new Blob(['\uFEFF' + template], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', '員工歷史班表與薪資變動匯入範本.csv');
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    };

    const departments = ['ALL', ...Array.from(new Set(employees.map(emp => emp.department || '未分配')))];

    const filteredEmployees = employees
        .filter(emp => {
            // 搜尋篩選
            const matchesSearch = (
                emp.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
                emp.department?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                emp.pin.includes(searchTerm) ||
                (emp.bank_name || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
                (emp.bank_account || '').includes(searchTerm)
            );
            // 部門下拉篩選
            const matchesDept = selectedDept === 'ALL' || (emp.department || '未分配') === selectedDept;

            // 表格欄位篩選 (加上 trim 確保比對精確)
            const empName = emp.name.trim();
            const empDept = (emp.department || '未分配').trim();
            const empGender = (emp.gender === 'MALE' ? '男' : emp.gender === 'FEMALE' ? '女' : emp.gender === 'OTHER' ? '其他' : '-').trim();
            const empBankName = (emp.bank_name || '-').trim();
            const empBankAccount = (emp.bank_account || '-').trim();

            const nameMatch = columnFilters.name.length === 0 ||
                columnFilters.name.map(v => typeof v === 'string' ? v.trim() : v).includes(empName);
            const genderMatch = columnFilters.gender.length === 0 ||
                columnFilters.gender.map(v => typeof v === 'string' ? v.trim() : v).includes(empGender);
            const deptMatch = columnFilters.department.length === 0 ||
                columnFilters.department.map(v => typeof v === 'string' ? v.trim() : v).includes(empDept);
            const seniority = emp.join_date ? calculateSeniority(emp.join_date) : 0;
            const range = emp.join_date ? getSeniorityRange(seniority) : '未設定';
            const seniorityMatch = columnFilters.seniorityRange.length === 0 ||
                columnFilters.seniorityRange.includes(range);
            const statusMatch = columnFilters.status.length === 0 ||
                columnFilters.status.includes(emp.is_active);
            const bankNameMatch = columnFilters.bank_name.length === 0 ||
                columnFilters.bank_name.map(v => typeof v === 'string' ? v.trim() : v).includes(empBankName);
            const bankAccountMatch = columnFilters.bank_account.length === 0 ||
                columnFilters.bank_account.map(v => typeof v === 'string' ? v.trim() : v).includes(empBankAccount);

            return matchesSearch && matchesDept && nameMatch && genderMatch &&
                deptMatch && seniorityMatch && statusMatch && bankNameMatch && bankAccountMatch;
        })
        .sort((a, b) => {
            const direction = sortConfig.direction === 'asc' ? 1 : -1;

            if (sortConfig.key === 'seniority') {
                const dateA = a.join_date ? new Date(a.join_date).getTime() : 0;
                const dateB = b.join_date ? new Date(b.join_date).getTime() : 0;
                // Seniority is inversely proportional to join_date
                return (dateB - dateA) * direction;
            }

            const valA = a[sortConfig.key as keyof Employee];
            const valB = b[sortConfig.key as keyof Employee];

            if (valA === valB) return 0;
            if (valA === null || valA === undefined) return 1;
            if (valB === null || valB === undefined) return -1;

            if (typeof valA === 'string' && typeof valB === 'string') {
                return valA.localeCompare(valB) * direction;
            }

            return ((valA as any) > (valB as any) ? 1 : -1) * direction;
        });

    return (
        <div className="space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
                <div>
                    <h1 className="text-2xl font-black text-slate-900 tracking-tight">員工管理</h1>
                    <p className="mt-1 text-sm text-slate-500 font-medium">
                        管理成員詳細人事資料、年資與在職狀態。
                    </p>
                </div>
                <div className="flex flex-wrap gap-2 md:gap-3">
                    <button
                        onClick={handleDownloadTemplate}
                        className="flex-1 md:flex-none inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all shadow-sm"
                        title="下載員工基本資料匯入範本"
                    >
                        <Download className="h-4 w-4 mr-2" />
                        下載員工範本
                    </button>
                    <button
                        onClick={handleImportClick}
                        disabled={importing}
                        className="flex-1 md:flex-none inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all shadow-sm disabled:opacity-50"
                        title="匯入員工基本資料 CSV"
                    >
                        <Upload className="h-4 w-4 mr-2" />
                        匯入員工 CSV
                    </button>
                    <button
                        onClick={handleDownloadScheduleTemplate}
                        className="flex-1 md:flex-none inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all shadow-sm"
                        title="下載員工歷史班表與薪資變動匯入範本"
                    >
                        <Download className="h-4 w-4 mr-2" />
                        下載歷史班表範本
                    </button>
                    <button
                        onClick={handleScheduleImportClick}
                        disabled={importing}
                        className="flex-1 md:flex-none inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 hover:bg-slate-50 transition-all shadow-sm disabled:opacity-50"
                        title="匯入員工歷史班表與薪資變動 CSV"
                    >
                        <Upload className="h-4 w-4 mr-2" />
                        匯入歷史班表 CSV
                    </button>
                    <button
                        onClick={handleCreate}
                        className="w-full md:w-auto inline-flex items-center justify-center px-6 py-2.5 rounded-xl bg-blue-600 text-sm font-bold text-white shadow-lg shadow-blue-100 hover:bg-blue-700 transition-all"
                    >
                        <Plus className="h-5 w-5 mr-2" />
                        新增員工
                    </button>
                </div>
            </div>

            <div className="flex flex-col md:flex-row gap-3 bg-white p-3 rounded-2xl border border-slate-100 shadow-sm items-stretch md:items-center">
                <div className="relative flex-1">
                    <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
                        <Search className="h-4 w-4 text-slate-400" />
                    </div>
                    <input
                        type="text"
                        className="block w-full pl-10 pr-4 py-2.5 border-slate-200 bg-slate-50/50 rounded-xl text-sm font-medium focus:ring-blue-500 focus:border-blue-500 border transition-all"
                        placeholder="搜尋姓名、部門或 PIN..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                    />
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <div className="flex items-center gap-2 px-1 text-xs font-black text-slate-400 uppercase tracking-widest">
                        <Filter className="h-3 w-3" />
                        篩選
                    </div>
                    <select
                        value={selectedDept}
                        onChange={(e) => setSelectedDept(e.target.value)}
                        className="block w-full sm:w-40 pl-3 pr-10 py-2.5 border-slate-200 bg-slate-50/50 rounded-xl text-sm font-bold text-slate-700 focus:ring-blue-500 focus:border-blue-500 border transition-all"
                    >
                        {departments.map(dept => (
                            <option key={dept} value={dept}>{dept === 'ALL' ? '全部' : dept}</option>
                        ))}
                    </select>
                </div>
            </div>

            <div className="bg-white rounded-[2rem] border border-slate-100 shadow-sm relative">
                <div className="overflow-x-auto custom-scrollbar">
                    <table className="min-w-full divide-y divide-slate-100">
                        <thead className="bg-slate-50/50">
                            <tr>
                                <TableHeaderFilter
                                    columnKey="name"
                                    label="姓名"
                                    values={employees.map(e => e.name)}
                                    selectedValues={columnFilters.name}
                                    onChange={(values) => setColumnFilters({ ...columnFilters, name: values })}
                                    sortable={true}
                                    sortConfig={sortConfig.key === 'name' ? sortConfig : null}
                                    onSort={() => handleSort('name')}
                                />
                                <TableHeaderFilter
                                    columnKey="gender"
                                    label="性別"
                                    values={employees.map(e => e.gender === 'MALE' ? '男' : e.gender === 'FEMALE' ? '女' : e.gender === 'OTHER' ? '其他' : '-')}
                                    selectedValues={columnFilters.gender}
                                    onChange={(values) => setColumnFilters({ ...columnFilters, gender: values })}
                                />
                                <TableHeaderFilter
                                    columnKey="department"
                                    label="部門"
                                    values={employees.map(e => e.department || '未分配')}
                                    selectedValues={columnFilters.department}
                                    onChange={(values) => setColumnFilters({ ...columnFilters, department: values })}
                                    sortable={true}
                                    sortConfig={sortConfig.key === 'department' ? sortConfig : null}
                                    onSort={() => handleSort('department')}
                                />
                                <TableHeaderFilter
                                    columnKey="seniority"
                                    label="年資"
                                    values={employees.map(e => {
                                        const seniority = e.join_date ? calculateSeniority(e.join_date) : 0;
                                        return e.join_date ? getSeniorityRange(seniority) : '未設定';
                                    })}
                                    selectedValues={columnFilters.seniorityRange}
                                    onChange={(values) => setColumnFilters({ ...columnFilters, seniorityRange: values })}
                                    sortable={true}
                                    sortConfig={sortConfig.key === 'seniority' ? sortConfig : null}
                                    onSort={() => handleSort('seniority')}
                                />
                                <TableHeaderFilter
                                    columnKey="bank_name"
                                    label="銀行名稱"
                                    values={employees.map(e => e.bank_name || '-')}
                                    selectedValues={columnFilters.bank_name}
                                    onChange={(values) => setColumnFilters({ ...columnFilters, bank_name: values })}
                                />
                                <TableHeaderFilter
                                    columnKey="bank_account"
                                    label="銀行帳號"
                                    values={employees.map(e => e.bank_account || '-')}
                                    selectedValues={columnFilters.bank_account}
                                    onChange={(values) => setColumnFilters({ ...columnFilters, bank_account: values })}
                                />
                                <TableHeaderFilter<boolean>
                                    columnKey="is_active"
                                    label="狀態"
                                    values={[true, false]}
                                    selectedValues={columnFilters.status}
                                    onChange={(values) => setColumnFilters({ ...columnFilters, status: values })}
                                    valueFormatter={(v) => v ? '在職' : '離職'}
                                    sortable={true}
                                    sortConfig={sortConfig.key === 'is_active' ? sortConfig : null}
                                    onSort={() => handleSort('is_active')}
                                />
                                <th className="px-6 py-5 text-right text-xs font-black text-slate-400 uppercase tracking-widest">操作</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {loading ? (
                                <tr>
                                    <td colSpan={8} className="px-6 py-20 text-center text-slate-400 font-bold text-base">數據加載中...</td>
                                </tr>
                            ) : filteredEmployees.length === 0 ? (
                                <tr>
                                    <td colSpan={8} className="px-6 py-20 text-center text-slate-400 font-bold text-base">找不到相符的員工資料</td>
                                </tr>
                            ) : filteredEmployees.map((person) => {
                                const seniority = person.join_date ? calculateSeniority(person.join_date) : 0;
                                const range = person.join_date ? getSeniorityRange(seniority) : '未設定';
                                return (
                                    <tr key={person.id} className="hover:bg-slate-50/50 transition-colors">
                                        <td className="px-6 py-5 whitespace-nowrap">
                                            <div className="text-base font-black text-slate-900">{person.name}</div>
                                        </td>
                                        <td className="px-6 py-5 whitespace-nowrap text-base font-bold text-slate-600">
                                            {person.gender === 'MALE' ? '男' : person.gender === 'FEMALE' ? '女' : person.gender === 'OTHER' ? '其他' : '-'}
                                        </td>
                                        <td className="px-6 py-5 whitespace-nowrap text-base font-bold text-slate-600">
                                            {person.department || '未分配'}
                                        </td>
                                        <td className="px-6 py-5 whitespace-nowrap">
                                            <div className="text-sm font-black text-slate-700">
                                                {seniority} 年 <span className="text-[11px] font-medium text-slate-400 ml-1">({range})</span>
                                            </div>
                                        </td>
                                        <td className="px-6 py-5 whitespace-nowrap text-base font-bold text-slate-600">
                                            {person.bank_name || '-'}
                                        </td>
                                        <td className="px-6 py-5 whitespace-nowrap text-base font-mono font-bold text-slate-600">
                                            {person.bank_account || '-'}
                                        </td>
                                        <td className="px-6 py-5 whitespace-nowrap">
                                            <span className={`inline-flex px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider border ${person.is_active
                                                ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                                                : 'bg-rose-50 text-rose-600 border-rose-100'
                                                }`}>
                                                {person.is_active ? '在職' : '離職'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-5 whitespace-nowrap text-right">
                                            <div className="flex justify-end gap-3">
                                                <button
                                                    onClick={() => navigate(`/admin/attendance-calendar?employeeId=${person.id}`)}
                                                    className="p-2.5 text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 rounded-xl transition-all border border-transparent hover:border-emerald-100"
                                                    title="查看出勤月曆"
                                                >
                                                    <CalendarIcon className="h-5 w-5" />
                                                </button>
                                                <button
                                                    onClick={() => handleEdit(person)}
                                                    className="p-2.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-xl transition-all border border-transparent hover:border-blue-100"
                                                    title="編輯資料"
                                                >
                                                    <Pencil className="h-5 w-5" />
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(person)}
                                                    className="p-2.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all border border-transparent hover:border-rose-100"
                                                    title="離職處理"
                                                >
                                                    <Trash2 className="h-5 w-5" />
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            </div>

            <EmployeeModal
                isOpen={isModalOpen}
                onClose={() => setIsModalOpen(false)}
                onSubmit={handleSubmit}
                employee={editingEmployee}
                allEmployees={employees}
            />

            <input ref={fileInputRef} type="file" accept=".csv" onChange={handleFileChange} className="hidden" />
            <input ref={scheduleFileInputRef} type="file" accept=".csv" onChange={handleScheduleFileChange} className="hidden" />
        </div>
    );
};

export default EmployeesPage;
