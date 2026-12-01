"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, ArrowUpDown, ArrowUp, ArrowDown, RefreshCw, Users, PlayCircle, CheckCircle, AlertTriangle, Clock, Eye, Key, Copy, RotateCcw, MoreHorizontal, Lock } from "lucide-react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import Link from "next/link";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";

interface StudentProgress {
    id: string;
    name: string;
    className: string;
    status: "not_started" | "in_progress" | "completed" | "terminated" | "graded";
    score: number | null;
    startTime: string | null;
    endTime: string | null;
    violationCount: number;
    isTemporaryScore?: boolean;
    answeredCount?: number;
    totalQuestions?: number;
    hasEssays?: boolean;
    isLate?: boolean;
    isLateEntry?: boolean;
}

interface SessionStats {
    total: number;
    notStarted: number;
    inProgress: number;
    completed: number;
    violations: number;
}

interface SessionData {
    id: string;
    name: string;
    status: string;
    startTime: string;
    endTime: string;
    lateToleranceMinutes?: number;
}

interface Violation {
    id?: string;
    type: string;
    details?: string;
    timestamp: string;
    evidenceUrl?: string;
    evidenceUrls?: string[];
}

const VIOLATION_LABELS: Record<string, string> = {
    // From use-exam-security.ts
    TAB_SWITCH: "Pindah Tab",
    WINDOW_BLUR: "Keluar Jendela",
    RIGHT_CLICK: "Klik Kanan",
    KEYBOARD_SHORTCUT: "Shortcut Keyboard",
    PRINT_ATTEMPT: "Cetak Halaman",
    DEVTOOLS: "Developer Tools",
    SCREENSHOT: "Screenshot",
    // From lockdown.ts
    tab_switch: "Pindah Tab",
    window_blur: "Keluar Jendela",
    context_menu: "Klik Kanan",
    copy: "Copy",
    paste: "Paste",
    cut: "Cut",
    screenshot_attempt: "Screenshot",
    watermark_tampering: "Manipulasi Watermark",
    // Legacy/Other
    copy_paste: "Copy/Paste",
    right_click: "Klik Kanan",
    screenshot: "Screenshot",
    fullscreen_exit: "Keluar Fullscreen",
    FULLSCREEN_EXIT: "Keluar Fullscreen",
    split_screen: "Layar Terbelah (Split Screen)",
    SPLIT_SCREEN: "Layar Terbelah (Split Screen)",
    floating_window: "Jendela Mengambang (Floating Window)",
    FLOATING_WINDOW: "Jendela Mengambang (Floating Window)",
    BACK_BUTTON: "Tombol Kembali",
    WATERMARK_TAMPERING: "Manipulasi Watermark",
    DEVICE_MISMATCH: "Perangkat Tidak Cocok / Sesi Ganda",
    AWAY_TIMEOUT: "Keluar Melebihi Batas Waktu",
    away_timeout: "Keluar Melebihi Batas Waktu",
    PROCTOR_LOCK: "Dikunci Pengawas (Kecurangan Luar)",
    proctor_lock: "Dikunci Pengawas (Kecurangan Luar)",
    LATE_ENTRY: "Terlambat Masuk (> Batas Waktu)",
    late_entry: "Terlambat Masuk (> Batas Waktu)",
    OVERLAY_DETECTED: "Layar Tertutup Aplikasi Lain (Overlay)",
    SCREEN_RECORDING: "Rekam Layar / Share Screen Terdeteksi",
    MICROPHONE_IN_USE: "Mikrofon Dipakai Aplikasi Lain",
    PIP_MODE: "Mode Picture-in-Picture Terdeteksi",
    APP_SWITCH: "Berpindah Aplikasi",
};

function getViolationTypeLabel(type: string): string {
    return VIOLATION_LABELS[type] || type;
}

type SortField = "name" | "className" | "status" | "startTime" | "violationCount" | "score";
type SortDirection = "asc" | "desc";

function getStatusSortLabel(student: StudentProgress): string {
    switch (student.status) {
        case "in_progress":
            return "Mengerjakan";
        case "completed":
            return "Selesai";
        case "graded":
            return "Selesai (Dinilai)";
        case "terminated":
            return student.isLateEntry ? "Terkunci (Terlambat)" : "Dihentikan";
        case "not_started":
        default:
            return student.isLate ? "Belum Mulai (Terlambat)" : "Belum Mulai";
    }
}

function getNumericScore(student: StudentProgress): number | null {
    if (student.score !== null && student.score !== undefined) {
        return student.score;
    }
    return student.status === "in_progress" ? 0 : null;
}

function getStartTimestamp(startTime: string | null): number | null {
    if (!startTime) return null;
    const timestamp = new Date(startTime).getTime();
    return Number.isNaN(timestamp) ? null : timestamp;
}

function formatStartDateTime(startTime: string | null): string {
    const timestamp = getStartTimestamp(startTime);
    if (timestamp === null) return "-";
    return format(new Date(timestamp), "d MMM yyyy, HH:mm", { locale: idLocale });
}

function compareDefaultOrder(a: StudentProgress, b: StudentProgress): number {
    const classCompare = a.className.localeCompare(b.className, "id", { numeric: true, sensitivity: "base" });
    if (classCompare !== 0) return classCompare;
    return a.name.localeCompare(b.name, "id", { sensitivity: "base" });
}

function compareStudents(
    a: StudentProgress,
    b: StudentProgress,
    sortField: SortField,
    sortDirection: SortDirection
): number {
    const dir = sortDirection === "asc" ? 1 : -1;
    let comparison = 0;

    switch (sortField) {
        case "name":
            comparison = a.name.localeCompare(b.name, "id", { sensitivity: "base" }) * dir;
            break;
        case "className":
            comparison = a.className.localeCompare(b.className, "id", { numeric: true, sensitivity: "base" }) * dir;
            break;
        case "status":
            comparison = getStatusSortLabel(a).localeCompare(getStatusSortLabel(b), "id", { sensitivity: "base" }) * dir;
            break;
        case "startTime": {
            const timeA = getStartTimestamp(a.startTime);
            const timeB = getStartTimestamp(b.startTime);
            if (timeA === null && timeB === null) {
                comparison = 0;
            } else if (timeA === null) {
                return 1; // Keep unstarted students at the bottom
            } else if (timeB === null) {
                return -1;
            } else {
                comparison = (timeA - timeB) * dir;
            }
            break;
        }
        case "violationCount":
            comparison = (a.violationCount - b.violationCount) * dir;
            break;
        case "score": {
            const scoreA = getNumericScore(a);
            const scoreB = getNumericScore(b);
            if (scoreA === null && scoreB === null) {
                comparison = 0;
            } else if (scoreA === null) {
                return 1; // Keep students without scores at the bottom
            } else if (scoreB === null) {
                return -1;
            } else {
                comparison = (scoreA - scoreB) * dir;
            }
            break;
        }
    }

    if (comparison !== 0) return comparison;
    return compareDefaultOrder(a, b);
}

interface SortableHeaderProps {
    label: string;
    field: SortField;
    activeField: SortField;
    direction: SortDirection;
    onSort: (field: SortField) => void;
}

function SortableHeader({ label, field, activeField, direction, onSort }: SortableHeaderProps) {
    const isActive = activeField === field;
    return (
        <th
            className="p-0 text-left font-medium select-none"
            aria-sort={isActive ? (direction === "asc" ? "ascending" : "descending") : "none"}
        >
            <button
                type="button"
                onClick={() => onSort(field)}
                className={`w-full h-full px-4 py-3.5 flex items-center gap-1.5 text-left whitespace-nowrap hover:bg-muted/80 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                    isActive ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
                }`}
                title={`Urutkan berdasarkan ${label}`}
            >
                <span>{label}</span>
                {isActive ? (
                    direction === "asc" ? (
                        <ArrowUp className="h-3.5 w-3.5 text-primary shrink-0" />
                    ) : (
                        <ArrowDown className="h-3.5 w-3.5 text-primary shrink-0" />
                    )
                ) : (
                    <ArrowUpDown className="h-3.5 w-3.5 opacity-40 shrink-0" />
                )}
            </button>
        </th>
    );
}

export default function SessionMonitorPage() {
    const params = useParams();
    const { toast } = useToast();
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);

    const [session, setSession] = useState<SessionData | null>(null);
    const [stats, setStats] = useState<SessionStats | null>(null);
    const [students, setStudents] = useState<StudentProgress[]>([]);

    // Filters & Sorting
    const [searchQuery, setSearchQuery] = useState("");
    const [classFilter, setClassFilter] = useState("all");
    const [sortField, setSortField] = useState<SortField>("className");
    const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

    // Bulk Actions
    const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
    const [actionDialogOpen, setActionDialogOpen] = useState(false);
    const [selectedAction, setSelectedAction] = useState<string>("");
    const [selectedMinutes, setSelectedMinutes] = useState<number>(10);
    const [processingAction, setProcessingAction] = useState(false);

    // Violations dialog state
    const [violationsDialogOpen, setViolationsDialogOpen] = useState(false);
    const [selectedStudent, setSelectedStudent] = useState<StudentProgress | null>(null);
    const [violations, setViolations] = useState<Violation[]>([]);
    const [loadingViolations, setLoadingViolations] = useState(false);

    // Single Student Lock Dialog state
    const [lockDialogOpen, setLockDialogOpen] = useState(false);
    const [studentToLock, setStudentToLock] = useState<StudentProgress | null>(null);
    const [lockReason, setLockReason] = useState<string>("Terdeteksi membawa HP kedua untuk browsing");
    const [processingLock, setProcessingLock] = useState(false);

    // Token state
    const [accessToken, setAccessToken] = useState<string | null>(null);
    const [requireToken, setRequireToken] = useState(false);
    const [generatingToken, setGeneratingToken] = useState(false);

    // Live Auto-Refresh & Real-time SSE State
    const [liveAutoRefresh, setLiveAutoRefresh] = useState(true);
    const [sseStatus, setSseStatus] = useState<"connected" | "connecting" | "disconnected">("connecting");
    const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

    // Resync Scores State
    const [isResyncing, setIsResyncing] = useState(false);
    const [resyncDialogOpen, setResyncDialogOpen] = useState(false);

    const handleResyncScores = async () => {
        try {
            setIsResyncing(true);
            toast({
                title: "Menyinkronkan skor...",
                description: "Sedang menghitung ulang nilai siswa berdasarkan Bank Soal terbaru",
            });

            const response = await fetch(`/api/exam-sessions/${params.id}/resync-scores`, {
                method: "POST",
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || "Gagal menyinkronkan skor");
            }

            toast({
                title: "Berhasil",
                description: data.message || "Skor siswa berhasil disinkronkan.",
            });

            // Refresh monitor data
            await fetchData(false);
        } catch (error: any) {
            console.error("Error resyncing scores:", error);
            toast({
                title: "Gagal Menyinkronkan Skor",
                description: error.message || "Terjadi kesalahan saat menyinkronkan skor.",
                variant: "destructive",
            });
        } finally {
            setIsResyncing(false);
            setResyncDialogOpen(false);
        }
    };

    const fetchData = useCallback(async (isSilent = false) => {
        if (!isSilent) setRefreshing(true);
        try {
            const response = await fetch(`/api/exam-sessions/${params.id}/monitor`);
            if (response.ok) {
                const data = await response.json();
                setSession(data.session);
                setStats(data.stats);
                setStudents(data.students);
            } else {
                throw new Error("Failed to load session data");
            }
        } catch (error) {
            console.error("Error fetching monitor data:", error);
            if (!isSilent) {
                toast({
                    title: "Error",
                    description: "Gagal memuat data monitoring",
                    variant: "destructive",
                });
            }
        } finally {
            setLoading(false);
            if (!isSilent) setRefreshing(false);
        }
    }, [params.id, toast]);

    const triggerDebouncedSync = useCallback(() => {
        if (debounceTimerRef.current) {
            clearTimeout(debounceTimerRef.current);
        }
        debounceTimerRef.current = setTimeout(() => {
            fetchData(true);
        }, 2500);
    }, [fetchData]);

    const handleSingleProctorAction = async (studentId: string, action: string) => {
        try {
            const response = await fetch(`/api/exam-sessions/${params.id}/monitor/action`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ studentId, action }),
            });

            if (response.ok) {
                const res = await response.json();
                toast({
                    title: "Aksi Berhasil",
                    description: res.message || "Aksi pengawas berhasil dijalankan.",
                });
                fetchData(true);
            } else {
                const err = await response.json();
                toast({
                    title: "Gagal",
                    description: err.error || "Gagal menjalankan aksi.",
                    variant: "destructive",
                });
            }
        } catch (error: any) {
            toast({
                title: "Error",
                description: error.message || "Terjadi kesalahan jaringan.",
                variant: "destructive",
            });
        }
    };

    const handleOpenLockDialog = (student: StudentProgress) => {
        setStudentToLock(student);
        setLockReason("Terdeteksi membawa HP kedua untuk browsing");
        setLockDialogOpen(true);
    };

    const handleConfirmLock = async () => {
        if (!studentToLock) return;
        setProcessingLock(true);
        try {
            const response = await fetch(`/api/exam-sessions/${params.id}/monitor/action`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    studentId: studentToLock.id,
                    action: "lock_session",
                    reason: lockReason.trim() || "Dikunci sementara oleh pengawas karena pelanggaran di luar sistem.",
                }),
            });

            if (response.ok) {
                const res = await response.json();
                toast({
                    title: "Ujian Siswa Dikunci",
                    description: res.message || `Ujian ${studentToLock.name} berhasil dikunci sementara.`,
                });
                setLockDialogOpen(false);
                setStudentToLock(null);
                fetchData(true);
            } else {
                const err = await response.json();
                toast({
                    title: "Gagal Mengunci Ujian",
                    description: err.error || "Gagal mengunci ujian siswa.",
                    variant: "destructive",
                });
            }
        } catch (error: any) {
            toast({
                title: "Error",
                description: error.message || "Terjadi kesalahan jaringan.",
                variant: "destructive",
            });
        } finally {
            setProcessingLock(false);
        }
    };

    const fetchToken = async () => {
        try {
            const response = await fetch(`/api/exam-sessions/${params.id}/token`);
            if (response.ok) {
                const data = await response.json();
                setAccessToken(data.accessToken);
                setRequireToken(data.requireToken);
            }
        } catch (error) {
            console.error("Error fetching token:", error);
        }
    };

    // Initial load
    useEffect(() => {
        fetchData();
        fetchToken();
    }, [fetchData]);

    // Primary Real-time Connection (SSE)
    useEffect(() => {
        if (!liveAutoRefresh || !params.id) {
            setSseStatus("disconnected");
            return;
        }

        let eventSource: EventSource | null = null;
        let isUnmounted = false;

        const connectSSE = () => {
            if (isUnmounted) return;
            setSseStatus("connecting");

            try {
                eventSource = new EventSource(`/api/exam-sessions/${params.id}/events`);

                eventSource.onopen = () => {
                    if (!isUnmounted) setSseStatus("connected");
                };

                eventSource.onmessage = (e) => {
                    if (isUnmounted) return;
                    try {
                        const event = JSON.parse(e.data);

                        if (event.type === "connected" || event.type === "ping") {
                            setSseStatus("connected");
                            return;
                        }

                        if (event.type === "violation") {
                            const violationType = event.data?.violationType;
                            const violationCount = typeof event.data?.violationCount === "number" ? event.data.violationCount : 1;
                            const isTerminated = !!event.data?.terminated;

                            toast({
                                title: isTerminated ? "🚫 Ujian Dihentikan!" : "⚠️ Pelanggaran Terdeteksi!",
                                description: `${event.studentName || "Siswa"}: ${getViolationTypeLabel(violationType)} (${violationCount} pelanggaran)${isTerminated ? " - Batas tercapai" : ""}`,
                                variant: "destructive",
                            });

                            // Immediate in-memory update (0ms lag)
                            setStudents((prev) =>
                                prev.map((s) => {
                                    if (s.id === event.studentId) {
                                        return {
                                            ...s,
                                            violationCount,
                                            status: isTerminated ? "terminated" : s.status,
                                        };
                                    }
                                    return s;
                                })
                            );

                            setStats((prev) => (prev ? { ...prev, violations: prev.violations + 1 } : prev));
                            triggerDebouncedSync();
                        } else if (event.type === "student_submit") {
                            const score = typeof event.data?.score === "number" ? event.data.score : null;

                            toast({
                                title: "Ujian Dikumpulkan",
                                description: `${event.studentName || "Siswa"} telah mengumpulkan ujian.`,
                            });

                            // Immediate in-memory update (0ms lag)
                            setStudents((prev) =>
                                prev.map((s) => {
                                    if (s.id === event.studentId) {
                                        return {
                                            ...s,
                                            status: "completed",
                                            score: score !== null ? score : s.score,
                                            isTemporaryScore: false,
                                            endTime: event.timestamp || new Date().toISOString(),
                                        };
                                    }
                                    return s;
                                })
                            );

                            setStats((prev) =>
                                prev
                                    ? {
                                        ...prev,
                                        inProgress: Math.max(0, prev.inProgress - 1),
                                        completed: prev.completed + 1,
                                    }
                                    : prev
                            );
                            triggerDebouncedSync();
                        } else if (event.type === "student_start") {
                            // Immediate in-memory update (0ms lag)
                            setStudents((prev) =>
                                prev.map((s) => {
                                    if (s.id === event.studentId) {
                                        return {
                                            ...s,
                                            status: "in_progress",
                                            score: 0,
                                            isTemporaryScore: true,
                                            answeredCount: 0,
                                            startTime: event.timestamp || new Date().toISOString(),
                                        };
                                    }
                                    return s;
                                })
                            );

                            setStats((prev) =>
                                prev
                                    ? {
                                        ...prev,
                                        notStarted: Math.max(0, prev.notStarted - 1),
                                        inProgress: prev.inProgress + 1,
                                    }
                                    : prev
                            );
                            triggerDebouncedSync();
                        } else if (event.type === "proctor_action" || event.type === "session_update") {
                            triggerDebouncedSync();
                        }
                    } catch {
                        // Non-JSON or keepalive comment
                    }
                };

                eventSource.onerror = () => {
                    if (isUnmounted) return;
                    setSseStatus("disconnected");
                };
            } catch (err) {
                console.error("SSE connection error:", err);
                if (!isUnmounted) setSseStatus("disconnected");
            }
        };

        connectSSE();

        return () => {
            isUnmounted = true;
            if (eventSource) {
                eventSource.close();
            }
        };
    }, [liveAutoRefresh, params.id, toast, triggerDebouncedSync]);

    // Fallback Polling (Relaxed 45s when SSE is connected, or faster 15s fallback when SSE is disconnected)
    useEffect(() => {
        if (!liveAutoRefresh) return;

        const pollInterval = sseStatus === "connected" ? 45000 : 15000;

        const timer = setInterval(() => {
            if (typeof document !== "undefined" && document.hidden) return;
            fetchData(true);
        }, pollInterval);

        const handleVisibilityChange = () => {
            if (typeof document !== "undefined" && !document.hidden) {
                fetchData(true);
            }
        };

        document.addEventListener("visibilitychange", handleVisibilityChange);

        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", handleVisibilityChange);
        };
    }, [liveAutoRefresh, sseStatus, fetchData]);





    const generateToken = async () => {
        setGeneratingToken(true);
        try {
            const response = await fetch(`/api/exam-sessions/${params.id}/token`, {
                method: 'POST',
            });
            if (response.ok) {
                const data = await response.json();
                setAccessToken(data.accessToken);
                toast({
                    title: "Token Generated",
                    description: `Token baru: ${data.accessToken}`,
                });
            }
        } catch (error) {
            console.error("Error generating token:", error);
            toast({
                title: "Error",
                description: "Gagal generate token",
                variant: "destructive",
            });
        } finally {
            setGeneratingToken(false);
        }
    };

    const fetchViolations = async (studentId: string) => {
        setLoadingViolations(true);
        try {
            const response = await fetch(`/api/exam-sessions/${params.id}/violations/${studentId}`);
            if (response.ok) {
                const data = await response.json();
                setViolations(data.violations);
            }
        } catch (error) {
            console.error("Error fetching violations:", error);
            toast({
                title: "Error",
                description: "Gagal memuat data pelanggaran",
                variant: "destructive",
            });
        } finally {
            setLoadingViolations(false);
        }
    };

    const handleViewViolations = (student: StudentProgress) => {
        setSelectedStudent(student);
        setViolationsDialogOpen(true);
        fetchViolations(student.id);
    };

    const handleSelectAll = (checked: boolean) => {
        if (checked) {
            setSelectedStudentIds(filteredStudents.map(s => s.id));
        } else {
            setSelectedStudentIds([]);
        }
    };

    const handleSelectStudent = (studentId: string, checked: boolean) => {
        if (checked) {
            setSelectedStudentIds(prev => [...prev, studentId]);
        } else {
            setSelectedStudentIds(prev => prev.filter(id => id !== studentId));
        }
    };

    const handleBulkAction = async () => {
        if (!selectedAction || selectedStudentIds.length === 0) return;

        setProcessingAction(true);
        try {
            const response = await fetch(`/api/exam-sessions/${params.id}/participant-actions`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    studentIds: selectedStudentIds,
                    action: selectedAction,
                    ...(selectedAction === 'add_time' && { minutes: selectedMinutes })
                }),
            });

            if (response.ok) {
                toast({
                    title: "Berhasil",
                    description: "Aksi berhasil diterapkan",
                });
                setActionDialogOpen(false);
                setSelectedStudentIds([]);
                setSelectedAction("");
                fetchData();
            } else {
                throw new Error("Failed to perform action");
            }
        } catch (error) {
            console.error("Error performing action:", error);
            toast({
                title: "Error",
                description: "Gagal menerapkan aksi",
                variant: "destructive",
            });
        } finally {
            setProcessingAction(false);
        }
    };

    const getStatusBadge = (student: StudentProgress) => {
        switch (student.status) {
            case "in_progress":
                return <Badge className="bg-blue-500">Mengerjakan</Badge>;
            case "completed":
                return <Badge className="bg-green-500">Selesai</Badge>;
            case "terminated":
                if (student.isLateEntry) {
                    return (
                        <Badge className="bg-amber-600 hover:bg-amber-700 text-white border-none font-medium">
                            Terkunci (Terlambat)
                        </Badge>
                    );
                }
                return <Badge className="bg-red-600">Dihentikan</Badge>;
            case "not_started":
            default:
                if (student.isLate) {
                    return (
                        <Badge variant="outline" className="border-rose-400 text-rose-600 bg-rose-50 dark:bg-rose-950/40 font-medium">
                            Belum Mulai (Terlambat)
                        </Badge>
                    );
                }
                return <Badge variant="outline">Belum Mulai</Badge>;
        }
    };


    const handleSort = useCallback((field: SortField) => {
        if (sortField === field) {
            setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
        } else {
            setSortField(field);
            setSortDirection("asc");
        }
    }, [sortField]);

    // Filter & sort logic
    const uniqueClasses = useMemo(
        () => Array.from(new Set(students.map((s) => s.className))).sort((a, b) => a.localeCompare(b, "id", { numeric: true, sensitivity: "base" })),
        [students]
    );

    const filteredStudents = useMemo(() => {
        const query = searchQuery.toLowerCase();
        return students
            .filter((student) => {
                const matchesSearch = student.name.toLowerCase().includes(query);
                const matchesClass = classFilter === "all" || student.className === classFilter;
                return matchesSearch && matchesClass;
            })
            .sort((a, b) => compareStudents(a, b, sortField, sortDirection));
    }, [students, searchQuery, classFilter, sortField, sortDirection]);

    if (loading) {
        return <div className="flex justify-center py-20">Memuat data monitoring...</div>;
    }

    if (!session || !stats) {
        return <div className="text-center py-20">Data tidak ditemukan</div>;
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col md:flex-row justify-between gap-4 items-start md:items-center">
                <div className="flex items-center gap-3 sm:gap-4">
                    <Link href="/admin/exam-sessions">
                        <Button variant="ghost" size="icon" className="h-8 w-8 sm:h-9 sm:w-9">
                            <ArrowLeft className="h-4 w-4" />
                        </Button>
                    </Link>
                    <div>
                        <div className="flex items-center gap-2 flex-wrap">
                            <h2 className="text-xl sm:text-2xl font-bold tracking-tight break-words">{session.name}</h2>
                            <Badge variant={session.status === 'active' ? 'default' : 'secondary'} className="text-xs">
                                {session.status === 'active' ? 'Sedang Berlangsung' : session.status}
                            </Badge>
                            {session.lateToleranceMinutes && session.lateToleranceMinutes > 0 ? (
                                <Badge variant="outline" className="text-xs border-amber-400 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40">
                                    Toleransi Terlambat: {session.lateToleranceMinutes} mnt
                                </Badge>
                            ) : null}
                        </div>
                        <p className="text-muted-foreground flex items-center gap-2 text-xs sm:text-sm mt-1">
                            <Clock className="h-3 w-3" />
                            {format(new Date(session.startTime), "d MMM HH:mm", { locale: idLocale })} - {format(new Date(session.endTime), "HH:mm")}
                        </p>
                    </div>
                </div>
                <div className="flex gap-2 items-center flex-wrap w-full sm:w-auto">
                    <Button
                        variant={liveAutoRefresh ? "default" : "outline"}
                        size="sm"
                        onClick={() => setLiveAutoRefresh(!liveAutoRefresh)}
                        className={`gap-1.5 transition-colors ${!liveAutoRefresh
                                ? ""
                                : sseStatus === "connected"
                                    ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                    : "bg-amber-600 hover:bg-amber-700 text-white"
                            }`}
                        title={
                            !liveAutoRefresh
                                ? "Live monitoring nonaktif"
                                : sseStatus === "connected"
                                    ? "Real-time SSE aktif. Data diperbarui seketika (sinkronisasi DB berkala)."
                                    : "SSE terputus. Fallback polling aktif setiap 15 detik."
                        }
                    >
                        <span
                            className={`h-2 w-2 rounded-full ${!liveAutoRefresh
                                    ? "bg-muted-foreground"
                                    : sseStatus === "connected"
                                        ? "bg-white animate-pulse"
                                        : "bg-white animate-ping"
                                }`}
                        />
                        <span>
                            {!liveAutoRefresh
                                ? "Live: Nonaktif"
                                : sseStatus === "connected"
                                    ? "Realtime (SSE): Aktif"
                                    : "Polling Fallback (15s): Aktif"}
                        </span>
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setResyncDialogOpen(true)}
                        disabled={isResyncing}
                        className="cursor-pointer"
                    >
                        <RotateCcw className={`mr-2 h-4 w-4 ${isResyncing ? "animate-spin" : ""}`} />
                        Sinkronkan Skor
                    </Button>
                    <Link href={`/admin/exam-sessions/${params.id}/results`}>
                        <Button variant="default" size="sm">
                            <Eye className="mr-2 h-4 w-4" />
                            Lihat Hasil
                        </Button>
                    </Link>
                    <Button variant="outline" size="sm" onClick={() => fetchData(false)} disabled={refreshing}>
                        <RefreshCw className={`mr-2 h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
                        Refresh
                    </Button>
                </div>
            </div>

            {/* Stats Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 sm:p-4 pb-1 sm:pb-2">
                        <CardTitle className="text-xs sm:text-sm font-medium">Total Peserta</CardTitle>
                        <Users className="h-4 w-4 text-muted-foreground" />
                    </CardHeader>
                    <CardContent className="p-3 sm:p-4 pt-0 sm:pt-0">
                        <div className="text-xl sm:text-2xl font-bold">{stats.total}</div>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 sm:p-4 pb-1 sm:pb-2">
                        <CardTitle className="text-xs sm:text-sm font-medium">Mengerjakan</CardTitle>
                        <PlayCircle className="h-4 w-4 text-blue-500" />
                    </CardHeader>
                    <CardContent className="p-3 sm:p-4 pt-0 sm:pt-0">
                        <div className="text-xl sm:text-2xl font-bold">{stats.inProgress}</div>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 sm:p-4 pb-1 sm:pb-2">
                        <CardTitle className="text-xs sm:text-sm font-medium">Selesai</CardTitle>
                        <CheckCircle className="h-4 w-4 text-green-500" />
                    </CardHeader>
                    <CardContent className="p-3 sm:p-4 pt-0 sm:pt-0">
                        <div className="text-xl sm:text-2xl font-bold">{stats.completed}</div>
                    </CardContent>
                </Card>
                <Card>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 p-3 sm:p-4 pb-1 sm:pb-2">
                        <CardTitle className="text-xs sm:text-sm font-medium">Pelanggaran</CardTitle>
                        <AlertTriangle className="h-4 w-4 text-yellow-500" />
                    </CardHeader>
                    <CardContent className="p-3 sm:p-4 pt-0 sm:pt-0">
                        <div className="text-xl sm:text-2xl font-bold">{stats.violations}</div>
                    </CardContent>
                </Card>
            </div>

            {/* Token Card - only show if requireToken is enabled */}
            {requireToken && (
                <Card className="border-orange-200 bg-orange-50/50 dark:bg-orange-950/20 dark:border-orange-900/50">
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                        <div className="flex items-center gap-2">
                            <Key className="h-5 w-5 text-orange-600 dark:text-orange-400" />
                            <CardTitle className="text-base font-medium">Token Ujian</CardTitle>
                        </div>
                        <Badge variant="outline" className="text-orange-600 border-orange-300 dark:text-orange-400 dark:border-orange-800">Diperlukan</Badge>
                    </CardHeader>
                    <CardContent>
                        {accessToken ? (
                            <div className="flex items-center gap-3">
                                <div className="text-3xl font-mono font-bold tracking-widest text-orange-700 dark:text-orange-400">
                                    {accessToken}
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={() => {
                                        navigator.clipboard.writeText(accessToken);
                                        toast({ title: "Token disalin ke clipboard" });
                                    }}
                                >
                                    <Copy className="h-4 w-4" />
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={generateToken}
                                    disabled={generatingToken}
                                >
                                    {generatingToken ? "..." : "Generate Baru"}
                                </Button>
                            </div>
                        ) : (
                            <div className="flex items-center gap-3">
                                <span className="text-muted-foreground">Belum ada token</span>
                                <Button
                                    size="sm"
                                    onClick={generateToken}
                                    disabled={generatingToken}
                                >
                                    {generatingToken ? "Generating..." : "Generate Token"}
                                </Button>
                            </div>
                        )}
                        <p className="text-xs text-muted-foreground mt-2">
                            Siswa memerlukan token ini untuk memulai ujian.
                        </p>
                    </CardContent>
                </Card>
            )}

            {/* Filters and Actions */}
            <Card className="p-3 sm:p-4">
                <div className="flex flex-col lg:flex-row gap-3 sm:gap-4 justify-between">
                    {/* Search and Filter */}
                    <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 w-full lg:w-auto">
                        <input
                            type="text"
                            placeholder="Cari nama siswa..."
                            className="flex h-9 w-full sm:w-56 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        <select
                            className="flex h-9 w-full sm:w-40 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                            value={classFilter}
                            onChange={(e) => setClassFilter(e.target.value)}
                        >
                            <option value="all">Semua Kelas</option>
                            {uniqueClasses.map(cls => (
                                <option key={cls} value={cls}>{cls}</option>
                            ))}
                        </select>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between sm:justify-end gap-2 pt-2 lg:pt-0 border-t lg:border-t-0">
                        <span className="text-xs sm:text-sm text-muted-foreground whitespace-nowrap">
                            {selectedStudentIds.length} dipilih
                        </span>
                        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                            <select
                                className="flex h-9 rounded-md border border-input bg-background px-2 sm:px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 flex-1 sm:w-44"
                                value={selectedAction}
                                onChange={(e) => setSelectedAction(e.target.value)}
                                disabled={selectedStudentIds.length === 0}
                            >
                                <option value="">Pilih Aksi...</option>
                                <option value="lock_session">Kunci Sementara (Suspend)</option>
                                <option value="add_time">Tambah Waktu</option>
                                <option value="reset_time">Reset Waktu</option>
                                <option value="reset_violations">Reset Pelanggaran</option>
                                <option value="reset_permission">Izinkan Lanjut Ujian</option>
                                <option value="force_finish">Paksa Selesai</option>
                                <option value="retake">Ulang Ujian</option>
                            </select>
                            {selectedAction === 'add_time' && (
                                <select
                                    className="flex h-9 rounded-md border border-input bg-background px-2 sm:px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring w-24 sm:w-28"
                                    value={selectedMinutes}
                                    onChange={(e) => setSelectedMinutes(parseInt(e.target.value))}
                                >
                                    <option value={5}>+5 menit</option>
                                    <option value={10}>+10 menit</option>
                                    <option value={15}>+15 menit</option>
                                    <option value={30}>+30 menit</option>
                                    <option value={60}>+60 menit</option>
                                </select>
                            )}
                            <Button
                                size="sm"
                                onClick={() => setActionDialogOpen(true)}
                                disabled={!selectedAction || selectedStudentIds.length === 0}
                                className="h-9 px-3"
                            >
                                Terapkan
                            </Button>
                        </div>
                    </div>
                </div>
            </Card>

            {/* Student List */}
            <Card>
                <CardHeader className="p-4 sm:p-6 pb-3 sm:pb-4 flex flex-row items-center justify-between">
                    <div>
                        <CardTitle className="text-base sm:text-lg">Daftar Peserta</CardTitle>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            Menampilkan {filteredStudents.length} dari {students.length} peserta
                        </p>
                    </div>
                </CardHeader>
                <CardContent className="p-0 sm:p-6 sm:pt-0">
                    {/* Desktop & Tablet View (Table) */}
                    <div className="hidden md:block rounded-md border overflow-x-auto">
                        <table className="w-full text-sm min-w-[700px]">
                            <thead>
                                <tr className="border-b bg-muted/50">
                                    <th className="p-4 w-10">
                                        <input
                                            type="checkbox"
                                            aria-label="Pilih semua peserta"
                                            checked={filteredStudents.length > 0 && selectedStudentIds.length === filteredStudents.length}
                                            onChange={(e) => handleSelectAll(e.target.checked)}
                                            className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                        />
                                    </th>
                                    <SortableHeader label="Nama Siswa" field="name" activeField={sortField} direction={sortDirection} onSort={handleSort} />
                                    <SortableHeader label="Kelas" field="className" activeField={sortField} direction={sortDirection} onSort={handleSort} />
                                    <SortableHeader label="Status" field="status" activeField={sortField} direction={sortDirection} onSort={handleSort} />
                                    <SortableHeader label="Waktu Mulai" field="startTime" activeField={sortField} direction={sortDirection} onSort={handleSort} />
                                    <SortableHeader label="Pelanggaran" field="violationCount" activeField={sortField} direction={sortDirection} onSort={handleSort} />
                                    <SortableHeader label="Nilai" field="score" activeField={sortField} direction={sortDirection} onSort={handleSort} />
                                    <th className="p-4 text-left font-medium text-muted-foreground">Detail</th>
                                </tr>
                            </thead>
                            <tbody>
                                {filteredStudents.map((student) => (
                                    <tr key={student.id} className="border-b last:border-0 hover:bg-muted/50">
                                        <td className="p-4">
                                            <input
                                                type="checkbox"
                                                checked={selectedStudentIds.includes(student.id)}
                                                onChange={(e) => handleSelectStudent(student.id, e.target.checked)}
                                                className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                            />
                                        </td>
                                        <td className="p-4 font-medium">{student.name}</td>
                                        <td className="p-4 text-muted-foreground">{student.className}</td>
                                        <td className="p-4">{getStatusBadge(student)}</td>
                                        <td className="p-4 text-muted-foreground whitespace-nowrap">
                                            {formatStartDateTime(student.startTime)}
                                        </td>
                                        <td className="p-4">
                                            {student.violationCount > 0 ? (
                                                <Badge variant="destructive">{student.violationCount}</Badge>
                                            ) : (
                                                <span className="text-muted-foreground">-</span>
                                            )}
                                        </td>
                                        <td className="p-4 font-medium">
                                            {student.status === "in_progress" ? (
                                                <div
                                                    className="inline-flex items-center gap-1.5"
                                                    title={`Nilai sementara (berjalan): ${student.score ?? 0}${student.hasEssays ? " • belum termasuk essay" : ""
                                                        }${student.totalQuestions
                                                            ? ` • ${student.answeredCount ?? 0}/${student.totalQuestions} soal dijawab`
                                                            : ""
                                                        }`}
                                                >
                                                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                                                        {student.score !== null ? student.score : 0}
                                                    </span>
                                                    <Badge
                                                        variant="outline"
                                                        className="text-[10px] px-1.5 py-0 h-4 border-blue-300 text-blue-600 bg-blue-50 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800 font-normal select-none"
                                                    >
                                                        Sementara
                                                    </Badge>
                                                </div>
                                            ) : student.score !== null ? (
                                                <span className="font-semibold">{student.score}</span>
                                            ) : (
                                                <span className="text-muted-foreground">-</span>
                                            )}
                                        </td>
                                        <td className="p-4">
                                            <div className="flex items-center gap-1">
                                                {student.status === "not_started" && (
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-8 px-2 text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                                        onClick={() => handleOpenLockDialog(student)}
                                                        title="Kunci Akses Siswa (Sebelum Mulai)"
                                                    >
                                                        <Lock className="h-3.5 w-3.5 mr-1" />
                                                        Kunci
                                                    </Button>
                                                )}
                                                {student.status === "in_progress" && (
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-8 px-2 text-xs text-rose-600 border-rose-300 hover:bg-rose-50 dark:border-rose-800 dark:hover:bg-rose-950/40"
                                                        onClick={() => handleOpenLockDialog(student)}
                                                        title="Kunci Sementara Ujian Siswa (Pelanggaran Fisik / Luar Sistem)"
                                                    >
                                                        <Lock className="h-3.5 w-3.5 mr-1" />
                                                        Kunci
                                                    </Button>
                                                )}
                                                {student.violationCount > 0 && (
                                                    <>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-8 px-2 text-xs"
                                                            onClick={() => handleViewViolations(student)}
                                                        >
                                                            <Eye className="h-3.5 w-3.5 mr-1" />
                                                            Lihat
                                                        </Button>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-8 px-2 text-xs text-amber-600 border-amber-300 hover:bg-amber-50 dark:border-amber-800 dark:hover:bg-amber-950/40"
                                                            onClick={() => handleSingleProctorAction(student.id, "reset_violations")}
                                                            title="Reset jumlah pelanggaran siswa ke 0"
                                                        >
                                                            Reset
                                                        </Button>
                                                    </>
                                                )}
                                                {student.status === "terminated" && (
                                                    <>
                                                        <Button
                                                            variant={student.isLateEntry ? "default" : "ghost"}
                                                            size="sm"
                                                            className={`h-8 px-2 text-xs ${student.isLateEntry
                                                                    ? "bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                                                                    : "text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                                                }`}
                                                            onClick={() => handleSingleProctorAction(student.id, "unlock_session")}
                                                            title={student.isLateEntry ? "Izinkan Siswa Masuk (Dispensasi Terlambat)" : "Buka Kunci Sesi Ujian"}
                                                        >
                                                            {student.isLateEntry ? "Izinkan Masuk" : "Buka Kunci"}
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-8 px-2 text-xs text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/40"
                                                            onClick={() => handleSingleProctorAction(student.id, "reset_device")}
                                                            title="Reset Kunci Perangkat (Izinkan Ganti Perangkat)"
                                                        >
                                                            Reset Device
                                                        </Button>
                                                    </>
                                                )}
                                                {student.status !== "not_started" && (
                                                    <DropdownMenu>
                                                        <DropdownMenuTrigger asChild>
                                                            <Button
                                                                variant="ghost"
                                                                size="sm"
                                                                className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
                                                                title="Menu Aksi Tambahan"
                                                            >
                                                                <MoreHorizontal className="h-4 w-4" />
                                                            </Button>
                                                        </DropdownMenuTrigger>
                                                        <DropdownMenuContent align="end" className="w-44">
                                                            {student.status === "in_progress" && (
                                                                <DropdownMenuItem
                                                                    className="text-rose-600 focus:text-rose-600 cursor-pointer text-xs"
                                                                    onClick={() => handleOpenLockDialog(student)}
                                                                >
                                                                    <Lock className="h-3.5 w-3.5 mr-2" />
                                                                    Kunci Sementara
                                                                </DropdownMenuItem>
                                                            )}
                                                            {student.status === "in_progress" && (
                                                                <DropdownMenuItem
                                                                    className="text-emerald-600 focus:text-emerald-600 cursor-pointer text-xs"
                                                                    onClick={() => {
                                                                        if (confirm(`Kumpulkan paksa ujian untuk ${student.name}? Nilai akan dihitung dari jawaban yang tersimpan saat ini.`)) {
                                                                            handleSingleProctorAction(student.id, "force_submit");
                                                                        }
                                                                    }}
                                                                >
                                                                    <CheckCircle className="h-3.5 w-3.5 mr-2" />
                                                                    Paksa Selesai
                                                                </DropdownMenuItem>
                                                            )}
                                                            {student.status === "in_progress" && (
                                                                <DropdownMenuItem
                                                                    className="text-purple-600 focus:text-purple-600 cursor-pointer text-xs"
                                                                    onClick={() => handleSingleProctorAction(student.id, "reset_device")}
                                                                >
                                                                    <Key className="h-3.5 w-3.5 mr-2" />
                                                                    Reset Device
                                                                </DropdownMenuItem>
                                                            )}
                                                            <DropdownMenuSeparator />
                                                            <DropdownMenuItem
                                                                className="text-rose-600 focus:text-rose-600 cursor-pointer text-xs"
                                                                onClick={() => {
                                                                    if (confirm(`PERINGATAN: Apakah Anda yakin ingin mereset ujian siswa ${student.name} dari awal? Seluruh jawaban tersimpan akan dihapus dan siswa akan diminta mengerjakan ulang dari awal.`)) {
                                                                        handleSingleProctorAction(student.id, "retake");
                                                                    }
                                                                }}
                                                            >
                                                                <RotateCcw className="h-3.5 w-3.5 mr-2" />
                                                                Ulang Ujian (Reset)
                                                            </DropdownMenuItem>
                                                        </DropdownMenuContent>
                                                    </DropdownMenu>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                {filteredStudents.length === 0 && (
                                    <tr>
                                        <td colSpan={8} className="p-4 text-center text-muted-foreground">
                                            Tidak ada peserta yang sesuai filter
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Mobile View (Card List) */}
                    <div className="block md:hidden border rounded-md overflow-hidden">
                        {/* Mobile Select All & Sort Bar */}
                        {filteredStudents.length > 0 && (
                            <div className="flex flex-col gap-2 p-3 border-b bg-muted/40">
                                <div className="flex items-center justify-between">
                                    <label className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none">
                                        <input
                                            type="checkbox"
                                            checked={filteredStudents.length > 0 && selectedStudentIds.length === filteredStudents.length}
                                            onChange={(e) => handleSelectAll(e.target.checked)}
                                            className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                                        />
                                        <span>Pilih Semua ({filteredStudents.length})</span>
                                    </label>
                                    <span className="text-xs text-muted-foreground">
                                        {selectedStudentIds.length} dipilih
                                    </span>
                                </div>
                                <div className="flex items-center gap-2">
                                    <select
                                        aria-label="Urutkan peserta berdasarkan"
                                        className="flex-1 h-8 rounded-md border border-input bg-background px-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-ring"
                                        value={sortField}
                                        onChange={(e) => setSortField(e.target.value as SortField)}
                                    >
                                        <option value="className">Urutkan: Kelas</option>
                                        <option value="name">Urutkan: Nama Siswa</option>
                                        <option value="status">Urutkan: Status</option>
                                        <option value="startTime">Urutkan: Waktu Mulai</option>
                                        <option value="violationCount">Urutkan: Pelanggaran</option>
                                        <option value="score">Urutkan: Nilai</option>
                                    </select>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-8 px-2.5 text-xs gap-1"
                                        onClick={() => setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"))}
                                        title={sortDirection === "asc" ? "Urutan Naik (A-Z / Terkecil)" : "Urutan Turun (Z-A / Terbesar)"}
                                    >
                                        {sortDirection === "asc" ? (
                                            <>
                                                <ArrowUp className="h-3.5 w-3.5 text-primary" />
                                                <span>Naik</span>
                                            </>
                                        ) : (
                                            <>
                                                <ArrowDown className="h-3.5 w-3.5 text-primary" />
                                                <span>Turun</span>
                                            </>
                                        )}
                                    </Button>
                                </div>
                            </div>
                        )}

                        {/* Mobile Student Cards */}
                        <div className="divide-y divide-border">
                            {filteredStudents.map((student) => (
                                <div
                                    key={student.id}
                                    className={`p-3 space-y-2 transition-colors ${selectedStudentIds.includes(student.id) ? "bg-primary/5" : "hover:bg-muted/30"
                                        }`}
                                >
                                    {/* Top Row: Checkbox, Name, Class & Status Badge */}
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="flex items-start gap-2.5 min-w-0">
                                            <input
                                                type="checkbox"
                                                checked={selectedStudentIds.includes(student.id)}
                                                onChange={(e) => handleSelectStudent(student.id, e.target.checked)}
                                                className="h-4 w-4 mt-0.5 rounded border-gray-300 text-primary focus:ring-primary flex-shrink-0"
                                            />
                                            <div className="min-w-0">
                                                <p className="font-semibold text-sm leading-tight break-words">
                                                    {student.name}
                                                </p>
                                                <span className="text-xs text-muted-foreground font-mono">
                                                    {student.className}
                                                </span>
                                            </div>
                                        </div>
                                        <div className="flex-shrink-0">
                                            {getStatusBadge(student)}
                                        </div>
                                    </div>

                                    {/* Metrics Grid: Mulai, Pelanggaran, Nilai */}
                                    <div className="grid grid-cols-3 gap-2 py-1.5 px-2.5 bg-muted/30 rounded-md text-xs">
                                        <div>
                                            <span className="text-[10px] text-muted-foreground block uppercase font-medium">Mulai</span>
                                            {getStartTimestamp(student.startTime) !== null ? (
                                                <span className="font-mono text-[11px] leading-tight block">
                                                    <span className="block">{format(new Date(student.startTime!), "d MMM yyyy", { locale: idLocale })}</span>
                                                    <span className="text-muted-foreground">{format(new Date(student.startTime!), "HH:mm")}</span>
                                                </span>
                                            ) : (
                                                <span className="font-mono text-xs">-</span>
                                            )}
                                        </div>
                                        <div>
                                            <span className="text-[10px] text-muted-foreground block uppercase font-medium">Pelanggaran</span>
                                            {student.violationCount > 0 ? (
                                                <Badge variant="destructive" className="h-4 px-1.5 text-[10px]">
                                                    {student.violationCount}
                                                </Badge>
                                            ) : (
                                                <span className="text-muted-foreground">-</span>
                                            )}
                                        </div>
                                        <div>
                                            <span className="text-[10px] text-muted-foreground block uppercase font-medium">Nilai</span>
                                            {student.status === "in_progress" ? (
                                                <div className="inline-flex items-center gap-1">
                                                    <span className="font-semibold text-blue-600 dark:text-blue-400">
                                                        {student.score !== null ? student.score : 0}
                                                    </span>
                                                    <Badge
                                                        variant="outline"
                                                        className="text-[9px] px-1 py-0 h-3.5 border-blue-300 text-blue-600 bg-blue-50 dark:bg-blue-950/40 dark:text-blue-400 font-normal"
                                                    >
                                                        Smt
                                                    </Badge>
                                                </div>
                                            ) : student.score !== null ? (
                                                <span className="font-semibold">{student.score}</span>
                                            ) : (
                                                <span className="text-muted-foreground">-</span>
                                            )}
                                        </div>
                                    </div>

                                    {/* Action Row */}
                                    <div className="flex items-center justify-between gap-1 pt-1">
                                        <div className="flex items-center gap-1.5 flex-wrap">
                                            {student.status === "not_started" && (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                                    onClick={() => handleOpenLockDialog(student)}
                                                    title="Kunci Akses Siswa"
                                                >
                                                    <Lock className="h-3 w-3 mr-1" />
                                                    Kunci
                                                </Button>
                                            )}
                                            {student.status === "in_progress" && (
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-7 px-2 text-xs text-rose-600 border-rose-300 hover:bg-rose-50 dark:border-rose-800 dark:hover:bg-rose-950/40"
                                                    onClick={() => handleOpenLockDialog(student)}
                                                    title="Kunci Sementara"
                                                >
                                                    <Lock className="h-3 w-3 mr-1" />
                                                    Kunci
                                                </Button>
                                            )}
                                            {student.violationCount > 0 && (
                                                <>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-7 px-2 text-xs"
                                                        onClick={() => handleViewViolations(student)}
                                                    >
                                                        <Eye className="h-3 w-3 mr-1" />
                                                        Lihat
                                                    </Button>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-7 px-2 text-xs text-amber-600 border-amber-300 hover:bg-amber-50 dark:border-amber-800 dark:hover:bg-amber-950/40"
                                                        onClick={() => handleSingleProctorAction(student.id, "reset_violations")}
                                                    >
                                                        Reset
                                                    </Button>
                                                </>
                                            )}
                                            {student.status === "terminated" && (
                                                <>
                                                    <Button
                                                        variant={student.isLateEntry ? "default" : "ghost"}
                                                        size="sm"
                                                        className={`h-7 px-2 text-xs ${student.isLateEntry
                                                                ? "bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                                                                : "text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                                            }`}
                                                        onClick={() => handleSingleProctorAction(student.id, "unlock_session")}
                                                    >
                                                        {student.isLateEntry ? "Izinkan Masuk" : "Buka Kunci"}
                                                    </Button>
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-7 px-2 text-xs text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/40"
                                                        onClick={() => handleSingleProctorAction(student.id, "reset_device")}
                                                    >
                                                        Reset Device
                                                    </Button>
                                                </>
                                            )}
                                        </div>

                                        {student.status !== "not_started" && (
                                            <DropdownMenu>
                                                <DropdownMenuTrigger asChild>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-7 px-2.5 text-xs text-muted-foreground ml-auto"
                                                    >
                                                        <MoreHorizontal className="h-3.5 w-3.5 mr-1" />
                                                        Aksi
                                                    </Button>
                                                </DropdownMenuTrigger>
                                                <DropdownMenuContent align="end" className="w-48">
                                                    {student.status === "in_progress" && (
                                                        <DropdownMenuItem
                                                            className="text-rose-600 focus:text-rose-600 cursor-pointer text-xs"
                                                            onClick={() => handleOpenLockDialog(student)}
                                                        >
                                                            <Lock className="h-3.5 w-3.5 mr-2" />
                                                            Kunci Sementara
                                                        </DropdownMenuItem>
                                                    )}
                                                    {student.status === "in_progress" && (
                                                        <DropdownMenuItem
                                                            className="text-emerald-600 focus:text-emerald-600 cursor-pointer text-xs"
                                                            onClick={() => {
                                                                if (confirm(`Kumpulkan paksa ujian untuk ${student.name}? Nilai akan dihitung dari jawaban yang tersimpan saat ini.`)) {
                                                                    handleSingleProctorAction(student.id, "force_submit");
                                                                }
                                                            }}
                                                        >
                                                            <CheckCircle className="h-3.5 w-3.5 mr-2" />
                                                            Paksa Selesai
                                                        </DropdownMenuItem>
                                                    )}
                                                    {student.status === "in_progress" && (
                                                        <DropdownMenuItem
                                                            className="text-purple-600 focus:text-purple-600 cursor-pointer text-xs"
                                                            onClick={() => handleSingleProctorAction(student.id, "reset_device")}
                                                        >
                                                            <Key className="h-3.5 w-3.5 mr-2" />
                                                            Reset Device
                                                        </DropdownMenuItem>
                                                    )}
                                                    <DropdownMenuSeparator />
                                                    <DropdownMenuItem
                                                        className="text-rose-600 focus:text-rose-600 cursor-pointer text-xs"
                                                        onClick={() => {
                                                            if (confirm(`PERINGATAN: Apakah Anda yakin ingin mereset ujian siswa ${student.name} dari awal? Seluruh jawaban tersimpan akan dihapus dan siswa akan diminta mengerjakan ulang dari awal.`)) {
                                                                handleSingleProctorAction(student.id, "retake");
                                                            }
                                                        }}
                                                    >
                                                        <RotateCcw className="h-3.5 w-3.5 mr-2" />
                                                        Ulang Ujian (Reset)
                                                    </DropdownMenuItem>
                                                </DropdownMenuContent>
                                            </DropdownMenu>
                                        )}
                                    </div>
                                </div>
                            ))}

                            {filteredStudents.length === 0 && (
                                <div className="p-6 text-center text-sm text-muted-foreground">
                                    Tidak ada peserta yang sesuai filter
                                </div>
                            )}
                        </div>
                    </div>
                </CardContent>
            </Card>

            {/* Action Confirmation Dialog */}
            <Dialog open={actionDialogOpen} onOpenChange={setActionDialogOpen}>
                <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto p-4 sm:p-6">
                    <DialogHeader>
                        <DialogTitle>Konfirmasi Aksi</DialogTitle>
                        <DialogDescription>
                            Apakah Anda yakin ingin melakukan aksi <strong>
                                {selectedAction === 'add_time' ? `Tambah Waktu (+${selectedMinutes} menit)` :
                                    selectedAction === 'lock_session' ? 'Kunci Sementara (Suspend)' :
                                        selectedAction === 'reset_time' ? 'Reset Waktu' :
                                            selectedAction === 'reset_violations' ? 'Reset Pelanggaran' :
                                                selectedAction === 'reset_permission' ? 'Izinkan Lanjut Ujian' :
                                                    selectedAction === 'force_finish' ? 'Paksa Selesai' :
                                                        selectedAction === 'retake' ? 'Ulang Ujian' : selectedAction}
                            </strong> pada {selectedStudentIds.length} peserta yang dipilih?
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex justify-end gap-3 mt-4">
                        <Button variant="outline" onClick={() => setActionDialogOpen(false)}>
                            Batal
                        </Button>
                        <Button onClick={handleBulkAction} disabled={processingAction}>
                            {processingAction ? "Memproses..." : "Ya, Lanjutkan"}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Violations Dialog */}
            <Dialog open={violationsDialogOpen} onOpenChange={setViolationsDialogOpen}>
                <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto p-4 sm:p-6">
                    <DialogHeader>
                        <DialogTitle>Detail Pelanggaran</DialogTitle>
                        <DialogDescription>
                            {selectedStudent?.name} - {selectedStudent?.className}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        {loadingViolations ? (
                            <div className="text-center py-8">
                                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary mx-auto"></div>
                                <p className="mt-2 text-sm text-muted-foreground">Memuat data...</p>
                            </div>
                        ) : violations.length === 0 ? (
                            <div className="text-center py-8 text-muted-foreground">
                                Tidak ada pelanggaran
                            </div>
                        ) : (
                            <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
                                {violations.map((violation, idx) => (
                                    <div key={idx} className="flex gap-3 sm:gap-4 p-3 sm:p-4 bg-muted/30 rounded-lg border">
                                        <div className="flex-shrink-0">
                                            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full bg-destructive/20 flex items-center justify-center">
                                                <AlertTriangle className="h-4 w-4 sm:h-5 sm:w-5 text-destructive" />
                                            </div>
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <div className="flex justify-between items-start gap-2">
                                                <div className="min-w-0">
                                                    <h4 className="font-semibold text-xs sm:text-sm truncate">
                                                        {getViolationTypeLabel(violation.type)}
                                                    </h4>
                                                    {violation.details && (
                                                        <p className="text-xs sm:text-sm text-muted-foreground mt-1 break-words">
                                                            {violation.details}
                                                        </p>
                                                    )}
                                                    {(() => {
                                                        const evidenceList = Array.isArray(violation.evidenceUrls) && violation.evidenceUrls.length > 0
                                                            ? violation.evidenceUrls
                                                            : (violation.evidenceUrl ? [violation.evidenceUrl] : []);
                                                        if (evidenceList.length === 0) return null;
                                                        return (
                                                            <div className="mt-2.5 space-y-1.5">
                                                                <p className="text-[11px] font-medium text-muted-foreground">
                                                                    Bukti Tangkapan Layar ({evidenceList.length} foto)
                                                                </p>
                                                                <div className={evidenceList.length > 1 ? "grid grid-cols-2 sm:grid-cols-3 gap-2" : ""}>
                                                                    {evidenceList.map((url, imgIdx) => (
                                                                        <a
                                                                            key={url}
                                                                            href={url}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            className="block group rounded-md border bg-black/5 p-1 hover:border-primary transition-colors"
                                                                        >
                                                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                                                            <img
                                                                                src={url}
                                                                                alt={`Bukti ${getViolationTypeLabel(violation.type)} #${imgIdx + 1}`}
                                                                                className={`${evidenceList.length > 1 ? "h-28 w-full" : "max-h-40"} rounded object-contain group-hover:opacity-90 transition-opacity`}
                                                                            />
                                                                            <span className="mt-1 block text-center text-[10px] text-primary underline">
                                                                                {evidenceList.length > 1 ? `Foto ${imgIdx + 1}` : "Buka ukuran penuh"}
                                                                            </span>
                                                                        </a>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                                <Badge variant="outline" className="text-[10px] sm:text-xs flex-shrink-0">
                                                    {format(new Date(violation.timestamp), "HH:mm:ss")}
                                                </Badge>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </DialogContent>
            </Dialog>

            {/* Dialog Kunci Sementara Ujian Siswa */}
            <Dialog open={lockDialogOpen} onOpenChange={setLockDialogOpen}>
                <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto p-4 sm:p-6">
                    <DialogHeader>
                        <div className="flex items-center gap-2 text-rose-600 mb-1">
                            <div className="p-2 rounded-full bg-rose-100 dark:bg-rose-950/50">
                                <Lock className="h-5 w-5" />
                            </div>
                            <DialogTitle className="text-lg">Kunci Sementara Ujian Siswa</DialogTitle>
                        </div>
                        <DialogDescription className="text-xs text-muted-foreground">
                            Kunci layar ujian siswa secara seketika (misal: terdeteksi membawa HP ke-2, mencontek, atau pelanggaran di luar sistem).
                        </DialogDescription>
                    </DialogHeader>

                    <div className="space-y-4 py-2">
                        <div className="bg-muted/50 p-3 rounded-lg border text-sm">
                            <p className="font-semibold text-foreground">{studentToLock?.name}</p>
                            <p className="text-xs text-muted-foreground">Kelas: {studentToLock?.className}</p>
                        </div>

                        <div className="space-y-2">
                            <label className="text-xs font-semibold text-foreground">
                                Pilih Alasan Pelanggaran / Catatan:
                            </label>
                            <div className="flex flex-wrap gap-1.5 mb-2">
                                {[
                                    "Terdeteksi membawa HP kedua untuk browsing",
                                    "Membuka contekan / catatan fisik",
                                    "Bekerja sama / mencontek teman",
                                    "Membuka tab / aplikasi lain",
                                ].map((preset) => (
                                    <button
                                        key={preset}
                                        type="button"
                                        onClick={() => setLockReason(preset)}
                                        className={`text-[11px] px-2.5 py-1 rounded-full border transition-colors ${lockReason === preset
                                                ? "bg-rose-600 text-white border-rose-600 font-medium"
                                                : "bg-background hover:bg-muted text-muted-foreground border-border"
                                            }`}
                                    >
                                        {preset}
                                    </button>
                                ))}
                            </div>
                            <textarea
                                rows={2}
                                className="w-full text-xs rounded-md border border-input bg-background p-2.5 focus:outline-none focus:ring-2 focus:ring-ring"
                                value={lockReason}
                                onChange={(e) => setLockReason(e.target.value)}
                                placeholder="Tuliskan catatan atau alasan penguncian..."
                            />
                        </div>

                        <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 rounded-lg text-xs text-amber-800 dark:text-amber-300">
                            <strong>Catatan:</strong> Layar ujian di HP siswa akan langsung terkunci ke layar peringatan merah. Semua jawaban yang telah diisi siswa <u>tetap tersimpan aman</u>. Pengawas dapat mengklik tombol <strong>Buka Kunci</strong> kapan saja untuk mengizinkan siswa melanjutkan ujian.
                        </div>
                    </div>

                    <div className="flex justify-end gap-2 mt-2">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => setLockDialogOpen(false)}
                            disabled={processingLock}
                        >
                            Batal
                        </Button>
                        <Button
                            type="button"
                            variant="destructive"
                            onClick={handleConfirmLock}
                            disabled={processingLock}
                            className="bg-rose-600 hover:bg-rose-700"
                        >
                            {processingLock ? "Mengunci..." : "Kunci Ujian Sekarang"}
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>

            {/* Dialog Konfirmasi Sinkronkan Skor */}
            <AlertDialog open={resyncDialogOpen} onOpenChange={setResyncDialogOpen}>
                <AlertDialogContent className="max-w-md max-h-[90vh] overflow-y-auto p-4 sm:p-6">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2">
                            <RotateCcw className="h-5 w-5 text-primary" />
                            Sinkronkan Skor dengan Bank Soal?
                        </AlertDialogTitle>
                        <AlertDialogDescription className="space-y-2 text-sm text-muted-foreground pt-2 text-left">
                            <p>
                                Tindakan ini akan <strong>menghitung ulang seluruh nilai siswa</strong> pada sesi ujian ini berdasarkan bobot poin dan skor terbaru di Bank Soal.
                            </p>
                            <p>
                                💡 <em>Catatan: Nilai koreksi manual untuk soal esai/uraian yang sudah diperiksa guru akan tetap dipertahankan.</em>
                            </p>
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={isResyncing}>Batal</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleResyncScores}
                            disabled={isResyncing}
                            className="bg-primary hover:bg-primary/90"
                        >
                            {isResyncing ? "Menyinkronkan..." : "Ya, Sinkronkan Skor"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
