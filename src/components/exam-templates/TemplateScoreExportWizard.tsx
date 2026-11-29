"use client";

import { useState, useEffect, useMemo } from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Table,
    TableBody,
    TableCell,
    TableHead,
    TableHeader,
    TableRow,
} from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import {
    FileSpreadsheet,
    Search,
    ArrowLeft,
    ArrowRight,
    ArrowUp,
    ArrowDown,
    Download,
    Loader2,
    CheckCircle2,
    AlertCircle,
} from "lucide-react";

interface WizardTemplate {
    id: string;
    name: string;
    description: string | null;
    subjectId: string;
    subjectName: string;
    subjectCode: string;
    totalScore: number | null;
    sessionCount: number;
    submissionCount: number;
}

interface WizardClass {
    id: string;
    name: string;
    grade: number;
    academicYear: string;
}

interface PreviewColumn {
    templateId: string;
    templateName: string;
    subjectName: string;
    header: string;
    sessionCount: number;
}

interface PreviewRow {
    no: number;
    studentId: string;
    studentName: string;
    className: string;
    scores: (number | null)[];
}

interface PreviewData {
    columns: PreviewColumn[];
    rows: PreviewRow[];
    totalRows: number;
    sessionCount: number;
}

interface TemplateScoreExportWizardProps {
    buttonVariant?: "default" | "outline" | "secondary";
    buttonLabel?: string;
}

export function TemplateScoreExportWizard({
    buttonVariant = "outline",
    buttonLabel = "Export Nilai per Template",
}: TemplateScoreExportWizardProps) {
    const { toast } = useToast();
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState<1 | 2 | 3>(1);

    // Metadata state
    const [loadingMeta, setLoadingMeta] = useState(false);
    const [templates, setTemplates] = useState<WizardTemplate[]>([]);
    const [classes, setClasses] = useState<WizardClass[]>([]);

    // Step 1: Template selection
    const [searchQuery, setSearchQuery] = useState("");
    const [subjectFilter, setSubjectFilter] = useState("all");
    const [selectedTemplateIds, setSelectedTemplateIds] = useState<string[]>([]);

    // Step 2: Filters & column config
    const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
    const [includeStudentsWithoutSubmission, setIncludeStudentsWithoutSubmission] = useState(false);
    const [scoreMode, setScoreMode] = useState<"percentage" | "points">("percentage");
    const [columnLabels, setColumnLabels] = useState<Record<string, string>>({});

    // Step 3: Preview & download
    const [loadingPreview, setLoadingPreview] = useState(false);
    const [previewError, setPreviewError] = useState<string | null>(null);
    const [previewData, setPreviewData] = useState<PreviewData | null>(null);
    const [downloading, setDownloading] = useState(false);

    useEffect(() => {
        if (open) {
            fetchMetadata();
        } else {
            // Reset transient wizard state when closed
            setStep(1);
            setPreviewData(null);
            setPreviewError(null);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const fetchMetadata = async () => {
        setLoadingMeta(true);
        try {
            const res = await fetch("/api/admin/export-scores");
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || "Gagal memuat data template ujian");
            }
            const json = await res.json();
            const payload = json.data ?? json;
            setTemplates(payload.templates || []);
            setClasses(payload.classes || []);
        } catch (error) {
            toast({
                title: "Gagal Memuat Data",
                description: error instanceof Error ? error.message : "Terjadi kesalahan",
                variant: "destructive",
            });
        } finally {
            setLoadingMeta(false);
        }
    };

    const subjects = useMemo(() => {
        const map = new Map<string, string>();
        for (const t of templates) {
            if (!map.has(t.subjectId)) {
                map.set(t.subjectId, t.subjectName);
            }
        }
        return Array.from(map.entries())
            .map(([id, name]) => ({ id, name }))
            .sort((a, b) => a.name.localeCompare(b.name, "id"));
    }, [templates]);

    const filteredTemplates = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return templates.filter((t) => {
            if (subjectFilter !== "all" && t.subjectId !== subjectFilter) return false;
            if (!q) return true;
            return (
                t.name.toLowerCase().includes(q) ||
                t.subjectName.toLowerCase().includes(q) ||
                t.subjectCode.toLowerCase().includes(q)
            );
        });
    }, [templates, subjectFilter, searchQuery]);

    const selectedTemplates = useMemo(() => {
        const byId = new Map(templates.map((t) => [t.id, t]));
        return selectedTemplateIds
            .map((id) => byId.get(id))
            .filter((t): t is WizardTemplate => Boolean(t));
    }, [templates, selectedTemplateIds]);

    // Compute default column label per selected template (disambiguate duplicate subjects)
    const defaultColumnLabels = useMemo(() => {
        const subjectCounts = new Map<string, number>();
        for (const t of selectedTemplates) {
            subjectCounts.set(t.subjectName, (subjectCounts.get(t.subjectName) ?? 0) + 1);
        }
        const defaults: Record<string, string> = {};
        for (const t of selectedTemplates) {
            const isDup = (subjectCounts.get(t.subjectName) ?? 0) > 1;
            defaults[t.id] = isDup ? `${t.subjectName} (${t.name})` : t.subjectName;
        }
        return defaults;
    }, [selectedTemplates]);

    const toggleTemplate = (id: string, checked: boolean) => {
        setSelectedTemplateIds((prev) => {
            if (checked) {
                return prev.includes(id) ? prev : [...prev, id];
            }
            return prev.filter((item) => item !== id);
        });
    };

    const selectAllFiltered = () => {
        const filteredIds = filteredTemplates.map((t) => t.id);
        setSelectedTemplateIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    };

    const clearSelection = () => {
        setSelectedTemplateIds([]);
    };

    const moveTemplateOrder = (index: number, direction: -1 | 1) => {
        const targetIndex = index + direction;
        if (targetIndex < 0 || targetIndex >= selectedTemplateIds.length) return;
        setSelectedTemplateIds((prev) => {
            const next = [...prev];
            const [item] = next.splice(index, 1);
            next.splice(targetIndex, 0, item);
            return next;
        });
    };

    const toggleClass = (classId: string, checked: boolean) => {
        setSelectedClassIds((prev) => {
            if (checked) {
                return prev.includes(classId) ? prev : [...prev, classId];
            }
            return prev.filter((id) => id !== classId);
        });
    };

    const buildRequestPayload = (mode: "preview" | "download") => {
        const sanitizedLabels: Record<string, string> = {};
        for (const id of selectedTemplateIds) {
            const custom = columnLabels[id]?.trim();
            if (custom) {
                sanitizedLabels[id] = custom;
            }
        }

        return {
            templateIds: selectedTemplateIds,
            classIds: selectedClassIds.length > 0 ? selectedClassIds : undefined,
            includeStudentsWithoutSubmission,
            scoreMode,
            columnLabels: Object.keys(sanitizedLabels).length > 0 ? sanitizedLabels : undefined,
            mode,
        };
    };

    const loadPreview = async () => {
        setLoadingPreview(true);
        setPreviewError(null);
        try {
            const res = await fetch("/api/admin/export-scores", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(buildRequestPayload("preview")),
            });
            const json = await res.json();
            if (!res.ok) {
                throw new Error(json.error || "Gagal memuat preview rekap nilai");
            }
            setPreviewData(json.data);
        } catch (error) {
            setPreviewError(error instanceof Error ? error.message : "Gagal memuat preview");
        } finally {
            setLoadingPreview(false);
        }
    };

    const handleNext = () => {
        if (step === 1) {
            if (selectedTemplateIds.length === 0) {
                toast({
                    title: "Pilih Template",
                    description: "Silakan pilih minimal satu template ujian terlebih dahulu.",
                    variant: "destructive",
                });
                return;
            }
            setStep(2);
        } else if (step === 2) {
            setStep(3);
            loadPreview();
        }
    };

    const handleBack = () => {
        if (step === 2) setStep(1);
        else if (step === 3) setStep(2);
    };

    const handleDownloadExcel = async () => {
        setDownloading(true);
        try {
            const res = await fetch("/api/admin/export-scores", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(buildRequestPayload("download")),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                throw new Error(err.error || "Gagal mengekspor file Excel");
            }

            const blob = await res.blob();
            const disposition = res.headers.get("Content-Disposition") || "";
            const match = disposition.match(/filename="([^"]+)"/);
            const filename = match?.[1] || `Rekap_Nilai_Template_${new Date().toISOString().split("T")[0]}.xlsx`;

            const url = window.URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);

            toast({
                title: "Export Berhasil",
                description: `File ${filename} berhasil diunduh.`,
            });
            setOpen(false);
        } catch (error) {
            toast({
                title: "Export Gagal",
                description: error instanceof Error ? error.message : "Terjadi kesalahan saat ekspor",
                variant: "destructive",
            });
        } finally {
            setDownloading(false);
        }
    };

    const stepsMeta = [
        { num: 1 as const, label: "Pilih Template" },
        { num: 2 as const, label: "Filter & Kolom" },
        { num: 3 as const, label: "Preview & Export" },
    ];

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
                <Button variant={buttonVariant}>
                    <FileSpreadsheet className="mr-2 h-4 w-4" />
                    {buttonLabel}
                </Button>
            </DialogTrigger>
            <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col">
                <DialogHeader>
                    <DialogTitle>Wizard Export Nilai Siswa per Template</DialogTitle>
                    <DialogDescription>
                        Gabungkan nilai siswa dari beberapa template ujian menjadi satu file Excel yang terurut berdasarkan kelas dan nama.
                    </DialogDescription>
                </DialogHeader>

                {/* Stepper Indicator */}
                <div className="flex items-center gap-2 border-b pb-3">
                    {stepsMeta.map((s, idx) => {
                        const isActive = step === s.num;
                        const isDone = step > s.num;
                        return (
                            <div key={s.num} className="flex items-center gap-2 flex-1">
                                <div
                                    className={`flex items-center justify-center w-7 h-7 rounded-full text-xs font-semibold shrink-0 ${
                                        isActive
                                            ? "bg-primary text-primary-foreground"
                                            : isDone
                                            ? "bg-green-600 text-white"
                                            : "bg-muted text-muted-foreground"
                                    }`}
                                >
                                    {isDone ? <CheckCircle2 className="h-4 w-4" /> : s.num}
                                </div>
                                <span
                                    className={`text-sm truncate ${
                                        isActive ? "font-semibold text-foreground" : "text-muted-foreground"
                                    }`}
                                >
                                    {s.label}
                                </span>
                                {idx < stepsMeta.length - 1 && (
                                    <div className="h-px bg-border flex-1 hidden sm:block" />
                                )}
                            </div>
                        );
                    })}
                </div>

                {/* Body Content */}
                <div className="flex-1 overflow-y-auto py-2 pr-1 space-y-4 min-h-[320px]">
                    {step === 1 && (
                        <>
                            <div className="flex flex-col sm:flex-row gap-2">
                                <div className="relative flex-1">
                                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        placeholder="Cari nama template atau mapel..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="pl-8"
                                    />
                                </div>
                                <Select value={subjectFilter} onValueChange={setSubjectFilter}>
                                    <SelectTrigger className="w-full sm:w-[200px]">
                                        <SelectValue placeholder="Filter Mapel" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="all">Semua Mapel</SelectItem>
                                        {subjects.map((subj) => (
                                            <SelectItem key={subj.id} value={subj.id}>
                                                {subj.name}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div className="flex items-center justify-between text-sm">
                                <span className="text-muted-foreground">
                                    Dipilih: <strong className="text-foreground">{selectedTemplateIds.length}</strong> template
                                </span>
                                <div className="flex gap-2">
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={selectAllFiltered}
                                        disabled={filteredTemplates.length === 0}
                                    >
                                        Pilih Semua Tampil
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={clearSelection}
                                        disabled={selectedTemplateIds.length === 0}
                                    >
                                        Reset Pilihan
                                    </Button>
                                </div>
                            </div>

                            {loadingMeta ? (
                                <div className="flex items-center justify-center py-12 text-muted-foreground">
                                    <Loader2 className="h-5 w-5 animate-spin mr-2" />
                                    Memuat daftar template ujian...
                                </div>
                            ) : filteredTemplates.length === 0 ? (
                                <div className="text-center py-12 border rounded-lg text-muted-foreground">
                                    Tidak ada template ujian yang sesuai filter.
                                </div>
                            ) : (
                                <div className="border rounded-md divide-y max-h-[340px] overflow-y-auto">
                                    {filteredTemplates.map((t) => {
                                        const checked = selectedTemplateIds.includes(t.id);
                                        return (
                                            <label
                                                key={t.id}
                                                className={`flex items-start gap-3 p-3 cursor-pointer hover:bg-muted/40 transition-colors ${
                                                    checked ? "bg-muted/30" : ""
                                                }`}
                                            >
                                                <Checkbox
                                                    checked={checked}
                                                    onCheckedChange={(val) => toggleTemplate(t.id, val === true)}
                                                    className="mt-1"
                                                />
                                                <div className="flex-1 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="font-medium text-sm">{t.name}</span>
                                                        <Badge variant="secondary" className="text-xs">
                                                            {t.subjectName}
                                                        </Badge>
                                                    </div>
                                                    <div className="text-xs text-muted-foreground mt-1 flex flex-wrap gap-3">
                                                        <span>{t.sessionCount} sesi ujian</span>
                                                        <span>{t.submissionCount} submission</span>
                                                        <span>Skor Maks: {t.totalScore ?? 100}</span>
                                                    </div>
                                                </div>
                                            </label>
                                        );
                                    })}
                                </div>
                            )}
                        </>
                    )}

                    {step === 2 && (
                        <div className="space-y-5">
                            {/* Class Filter & Options */}
                            <div className="grid gap-4 md:grid-cols-2">
                                <div className="space-y-2 border rounded-lg p-3">
                                    <div className="flex items-center justify-between">
                                        <Label className="font-semibold">Filter Kelas</Label>
                                        {selectedClassIds.length > 0 && (
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                size="sm"
                                                className="h-6 px-2 text-xs"
                                                onClick={() => setSelectedClassIds([])}
                                            >
                                                Semua Kelas
                                            </Button>
                                        )}
                                    </div>
                                    <p className="text-xs text-muted-foreground">
                                        Kosongkan pilihan untuk mengekspor seluruh kelas.
                                    </p>
                                    <div className="max-h-[160px] overflow-y-auto space-y-1.5 pt-1">
                                        {classes.length === 0 ? (
                                            <p className="text-xs text-muted-foreground italic">Belum ada data kelas.</p>
                                        ) : (
                                            classes.map((cls) => (
                                                <label
                                                    key={cls.id}
                                                    className="flex items-center gap-2 text-sm cursor-pointer hover:bg-muted/40 p-1 rounded"
                                                >
                                                    <Checkbox
                                                        checked={selectedClassIds.includes(cls.id)}
                                                        onCheckedChange={(val) => toggleClass(cls.id, val === true)}
                                                    />
                                                    <span>{cls.name}</span>
                                                    <span className="text-xs text-muted-foreground ml-auto">
                                                        {cls.academicYear}
                                                    </span>
                                                </label>
                                            ))
                                        )}
                                    </div>
                                </div>

                                <div className="space-y-4 border rounded-lg p-3">
                                    <div className="space-y-2">
                                        <Label className="font-semibold">Jenis Nilai</Label>
                                        <Select
                                            value={scoreMode}
                                            onValueChange={(val: "percentage" | "points") => setScoreMode(val)}
                                        >
                                            <SelectTrigger>
                                                <SelectValue />
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="percentage">Nilai (%) — Skala 0–100</SelectItem>
                                                <SelectItem value="points">Poin Diperoleh (Raw Points)</SelectItem>
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    <label className="flex items-start gap-2.5 pt-2 cursor-pointer">
                                        <Checkbox
                                            checked={includeStudentsWithoutSubmission}
                                            onCheckedChange={(val) =>
                                                setIncludeStudentsWithoutSubmission(val === true)
                                            }
                                            className="mt-0.5"
                                        />
                                        <div className="space-y-0.5">
                                            <span className="text-sm font-medium block">
                                                Sertakan siswa yang belum ikut ujian
                                            </span>
                                            <span className="text-xs text-muted-foreground block">
                                                Siswa pada kelas terpilih yang belum memiliki nilai tetap dimunculkan dengan sel kosong.
                                            </span>
                                        </div>
                                    </label>
                                </div>
                            </div>

                            {/* Column Ordering & Header Labels */}
                            <div className="space-y-2">
                                <Label className="font-semibold">Urutan & Nama Kolom Mata Pelajaran</Label>
                                <p className="text-xs text-muted-foreground">
                                    Atur urutan kolom dari kiri ke kanan (setelah kolom No, Nama, Kelas) dan sesuaikan judul kolom jika perlu.
                                </p>
                                <div className="border rounded-md divide-y max-h-[220px] overflow-y-auto">
                                    {selectedTemplates.map((t, index) => (
                                        <div key={t.id} className="flex items-center gap-2 p-2.5">
                                            <span className="text-xs text-muted-foreground w-6 text-center">
                                                {index + 1}
                                            </span>
                                            <div className="flex-1 min-w-0">
                                                <Input
                                                    value={columnLabels[t.id] ?? ""}
                                                    placeholder={defaultColumnLabels[t.id]}
                                                    onChange={(e) =>
                                                        setColumnLabels((prev) => ({
                                                            ...prev,
                                                            [t.id]: e.target.value,
                                                        }))
                                                    }
                                                    className="h-8 text-sm"
                                                    aria-label={`Judul kolom untuk ${t.name}`}
                                                />
                                                <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                                                    Template: {t.name} ({t.subjectName})
                                                </p>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="icon"
                                                    className="h-7 w-7"
                                                    disabled={index === 0}
                                                    onClick={() => moveTemplateOrder(index, -1)}
                                                    aria-label="Geser ke atas"
                                                >
                                                    <ArrowUp className="h-3.5 w-3.5" />
                                                </Button>
                                                <Button
                                                    type="button"
                                                    variant="outline"
                                                    size="icon"
                                                    className="h-7 w-7"
                                                    disabled={index === selectedTemplates.length - 1}
                                                    onClick={() => moveTemplateOrder(index, 1)}
                                                    aria-label="Geser ke bawah"
                                                >
                                                    <ArrowDown className="h-3.5 w-3.5" />
                                                </Button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </div>
                    )}

                    {step === 3 && (
                        <div className="space-y-3">
                            {loadingPreview ? (
                                <div className="flex items-center justify-center py-16 text-muted-foreground">
                                    <Loader2 className="h-5 w-5 animate-spin mr-2" />
                                    Menyiapkan preview rekap nilai...
                                </div>
                            ) : previewError ? (
                                <div className="flex items-center gap-2 p-4 border border-destructive/40 rounded-lg text-destructive text-sm">
                                    <AlertCircle className="h-4 w-4 shrink-0" />
                                    <span>{previewError}</span>
                                </div>
                            ) : previewData ? (
                                <>
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex flex-wrap gap-2">
                                            <Badge variant="secondary">Total Siswa: {previewData.totalRows}</Badge>
                                            <Badge variant="secondary">
                                                Kolom Mapel: {previewData.columns.length}
                                            </Badge>
                                            <Badge variant="outline">
                                                Sesi Tercakup: {previewData.sessionCount}
                                            </Badge>
                                        </div>
                                        {previewData.totalRows > previewData.rows.length && (
                                            <span className="text-xs text-muted-foreground">
                                                Menampilkan {previewData.rows.length} baris pertama (Excel berisi semua {previewData.totalRows} baris)
                                            </span>
                                        )}
                                    </div>

                                    {previewData.rows.length === 0 ? (
                                        <div className="text-center py-12 border rounded-lg text-muted-foreground text-sm">
                                            Belum ada data siswa/nilai yang sesuai dengan filter ini.
                                        </div>
                                    ) : (
                                        <div className="border rounded-md overflow-auto max-h-[340px]">
                                            <Table>
                                                <TableHeader>
                                                    <TableRow>
                                                        <TableHead className="w-12">No</TableHead>
                                                        <TableHead className="min-w-[180px]">Nama</TableHead>
                                                        <TableHead className="min-w-[100px]">Kelas</TableHead>
                                                        {previewData.columns.map((col) => (
                                                            <TableHead
                                                                key={col.templateId}
                                                                className="text-right min-w-[110px]"
                                                                title={`${col.subjectName} — ${col.templateName}`}
                                                            >
                                                                {col.header}
                                                            </TableHead>
                                                        ))}
                                                    </TableRow>
                                                </TableHeader>
                                                <TableBody>
                                                    {previewData.rows.map((row) => (
                                                        <TableRow key={row.studentId}>
                                                            <TableCell className="text-muted-foreground">
                                                                {row.no}
                                                            </TableCell>
                                                            <TableCell className="font-medium">
                                                                {row.studentName}
                                                            </TableCell>
                                                            <TableCell>{row.className}</TableCell>
                                                            {row.scores.map((score, idx) => (
                                                                <TableCell key={idx} className="text-right tabular-nums">
                                                                    {score === null ? "" : score}
                                                                </TableCell>
                                                            ))}
                                                        </TableRow>
                                                    ))}
                                                </TableBody>
                                            </Table>
                                        </div>
                                    )}
                                </>
                            ) : null}
                        </div>
                    )}
                </div>

                {/* Wizard Footer Navigation */}
                <DialogFooter className="border-t pt-3 flex-row justify-between sm:justify-between gap-2">
                    <div>
                        {step > 1 && (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={handleBack}
                                disabled={downloading}
                            >
                                <ArrowLeft className="mr-2 h-4 w-4" />
                                Kembali
                            </Button>
                        )}
                    </div>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setOpen(false)}
                            disabled={downloading}
                        >
                            Batal
                        </Button>
                        {step < 3 ? (
                            <Button
                                type="button"
                                onClick={handleNext}
                                disabled={step === 1 && selectedTemplateIds.length === 0}
                            >
                                Lanjut
                                <ArrowRight className="ml-2 h-4 w-4" />
                            </Button>
                        ) : (
                            <Button
                                type="button"
                                onClick={handleDownloadExcel}
                                disabled={
                                    downloading ||
                                    loadingPreview ||
                                    !previewData ||
                                    previewData.totalRows === 0
                                }
                            >
                                {downloading ? (
                                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                                ) : (
                                    <Download className="mr-2 h-4 w-4" />
                                )}
                                {downloading ? "Menyiapkan Excel..." : "Download Excel (.xlsx)"}
                            </Button>
                        )}
                    </div>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
