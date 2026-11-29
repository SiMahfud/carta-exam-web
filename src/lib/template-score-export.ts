import * as XLSX from "xlsx";

export type ScoreMode = "percentage" | "points";

export interface TemplateExportMeta {
    id: string;
    name: string;
    subjectName: string;
    subjectCode?: string | null;
    totalScore?: number | null;
}

export interface SessionExportMeta {
    id: string;
    templateId: string;
    sessionName: string;
}

export interface SubmissionExportRow {
    id: string;
    sessionId: string | null;
    userId: string;
    status: string | null;
    score: number | null;
    earnedPoints: number | null;
    totalPoints: number | null;
    endTime: Date | string | null;
}

export interface AnswerExportRow {
    id: string;
    submissionId: string;
    bankQuestionId: string | null;
    questionId: string | null;
    score: number | null;
    partialPoints: number | null;
    maxPoints: number | null;
}

export interface StudentExportMeta {
    id: string;
    name: string;
    classNames: string[];
}

export interface ResolvedTemplateColumn {
    templateId: string;
    templateName: string;
    subjectName: string;
    header: string;
    sessionCount: number;
}

export interface StudentScoreMatrixRow {
    no: number;
    studentId: string;
    studentName: string;
    className: string;
    scores: (number | null)[];
}

export interface TemplateScoreMatrix {
    columns: ResolvedTemplateColumn[];
    rows: StudentScoreMatrixRow[];
}

interface ComputedSubmissionScore {
    percentage: number;
    earnedPoints: number;
    status: string | null;
    endTimeMs: number;
}

/**
 * Natural comparator for class names (e.g. X-2 before X-10), placing unassigned/empty classes last.
 */
export function compareClassNames(a: string, b: string): number {
    const cleanA = a.trim();
    const cleanB = b.trim();
    const emptyA = !cleanA || cleanA === "-";
    const emptyB = !cleanB || cleanB === "-";

    if (emptyA && emptyB) return 0;
    if (emptyA) return 1;
    if (emptyB) return -1;

    return cleanA.localeCompare(cleanB, "id", { numeric: true, sensitivity: "base" });
}

/**
 * Resolve display column headers for selected templates, disambiguating duplicate subjects.
 */
export function resolveTemplateColumns(
    templates: TemplateExportMeta[],
    sessions: SessionExportMeta[],
    customLabels?: Record<string, string>
): ResolvedTemplateColumn[] {
    const subjectCounts = new Map<string, number>();
    for (const t of templates) {
        const key = t.subjectName.trim();
        subjectCounts.set(key, (subjectCounts.get(key) ?? 0) + 1);
    }

    const sessionCounts = new Map<string, number>();
    for (const s of sessions) {
        sessionCounts.set(s.templateId, (sessionCounts.get(s.templateId) ?? 0) + 1);
    }

    const usedHeaders = new Map<string, number>();

    return templates.map((t) => {
        const custom = customLabels?.[t.id]?.trim();
        const isDuplicateSubject = (subjectCounts.get(t.subjectName.trim()) ?? 0) > 1;
        let baseHeader = custom || (isDuplicateSubject ? `${t.subjectName} (${t.name})` : t.subjectName);

        const prevCount = usedHeaders.get(baseHeader) ?? 0;
        usedHeaders.set(baseHeader, prevCount + 1);
        if (prevCount > 0) {
            baseHeader = `${baseHeader} (${prevCount + 1})`;
        }

        return {
            templateId: t.id,
            templateName: t.name,
            subjectName: t.subjectName,
            header: baseHeader,
            sessionCount: sessionCounts.get(t.id) ?? 0,
        };
    });
}

/**
 * Compute consistent score from answers (matching per-session export logic), with fallback to submission fields.
 */
function computeSubmissionScore(
    sub: SubmissionExportRow,
    subAnswers: AnswerExportRow[],
    templateTotalScore?: number | null
): ComputedSubmissionScore {
    const answersMap = new Map<string, AnswerExportRow>();
    for (const ans of subAnswers) {
        const key = ans.bankQuestionId || ans.questionId || ans.id;
        const prev = answersMap.get(key);
        const currentVal = ans.partialPoints ?? ans.score ?? 0;
        const prevVal = prev ? (prev.partialPoints ?? prev.score ?? 0) : -1;
        if (!prev || currentVal >= prevVal) {
            answersMap.set(key, ans);
        }
    }

    const dedupedAnswers = Array.from(answersMap.values());
    let earnedPoints: number;
    let totalPoints: number;
    let percentage: number;

    if (dedupedAnswers.length > 0) {
        earnedPoints = dedupedAnswers.reduce((sum, a) => sum + (a.partialPoints ?? a.score ?? 0), 0);
        const calculatedMax = dedupedAnswers.reduce((sum, a) => sum + (a.maxPoints ?? 0), 0);
        totalPoints = sub.totalPoints || calculatedMax || templateTotalScore || 100;
        percentage = totalPoints > 0 ? Math.round((earnedPoints / totalPoints) * 100) : 0;
    } else {
        earnedPoints = sub.earnedPoints ?? 0;
        totalPoints = sub.totalPoints || templateTotalScore || 100;
        percentage = sub.score ?? (totalPoints > 0 && sub.earnedPoints != null
            ? Math.round((sub.earnedPoints / totalPoints) * 100)
            : 0);
    }

    const endTimeMs = sub.endTime ? new Date(sub.endTime).getTime() : 0;

    return {
        percentage,
        earnedPoints,
        status: sub.status,
        endTimeMs: Number.isFinite(endTimeMs) ? endTimeMs : 0,
    };
}

function shouldReplaceScore(
    existing: ComputedSubmissionScore | undefined,
    candidate: ComputedSubmissionScore
): boolean {
    if (!existing) return true;

    const existingCompleted = existing.status === "completed";
    const candidateCompleted = candidate.status === "completed";

    if (candidateCompleted && !existingCompleted) return true;
    if (!candidateCompleted && existingCompleted) return false;

    if (candidateCompleted && existingCompleted) {
        if (candidate.percentage !== existing.percentage) {
            return candidate.percentage > existing.percentage;
        }
        if (candidate.earnedPoints !== existing.earnedPoints) {
            return candidate.earnedPoints > existing.earnedPoints;
        }
        return candidate.endTimeMs > existing.endTimeMs;
    }

    return candidate.endTimeMs > existing.endTimeMs;
}

/**
 * Build pivoted student score matrix sorted by class name (natural) then student name.
 */
export function buildTemplateScoreMatrix(params: {
    templates: TemplateExportMeta[];
    sessions: SessionExportMeta[];
    submissions: SubmissionExportRow[];
    answers: AnswerExportRow[];
    students: StudentExportMeta[];
    scoreMode?: ScoreMode;
    includeStudentsWithoutSubmission?: boolean;
    customLabels?: Record<string, string>;
}): TemplateScoreMatrix {
    const {
        templates,
        sessions,
        submissions,
        answers,
        students,
        scoreMode = "percentage",
        includeStudentsWithoutSubmission = false,
        customLabels,
    } = params;

    const columns = resolveTemplateColumns(templates, sessions, customLabels);

    const templateTotalScoreMap = new Map<string, number | null | undefined>();
    for (const t of templates) {
        templateTotalScoreMap.set(t.id, t.totalScore);
    }

    const sessionToTemplate = new Map<string, string>();
    for (const s of sessions) {
        sessionToTemplate.set(s.id, s.templateId);
    }

    const answersBySubmission = new Map<string, AnswerExportRow[]>();
    for (const ans of answers) {
        const list = answersBySubmission.get(ans.submissionId);
        if (list) {
            list.push(ans);
        } else {
            answersBySubmission.set(ans.submissionId, [ans]);
        }
    }

    // Best submission per (studentId -> templateId)
    const studentScoresMap = new Map<string, Map<string, ComputedSubmissionScore>>();

    for (const sub of submissions) {
        if (!sub.sessionId) continue;
        const templateId = sessionToTemplate.get(sub.sessionId);
        if (!templateId) continue;

        const subAnswers = answersBySubmission.get(sub.id) ?? [];
        const computed = computeSubmissionScore(
            sub,
            subAnswers,
            templateTotalScoreMap.get(templateId)
        );

        let perTemplate = studentScoresMap.get(sub.userId);
        if (!perTemplate) {
            perTemplate = new Map<string, ComputedSubmissionScore>();
            studentScoresMap.set(sub.userId, perTemplate);
        }

        const existing = perTemplate.get(templateId);
        if (shouldReplaceScore(existing, computed)) {
            perTemplate.set(templateId, computed);
        }
    }

    // Build sortable student records
    const filteredStudents = students.filter((student) => {
        if (includeStudentsWithoutSubmission) return true;
        const perTemplate = studentScoresMap.get(student.id);
        return perTemplate !== undefined && perTemplate.size > 0;
    });

    const sortedStudents = filteredStudents
        .map((student) => {
            const uniqueClasses = Array.from(
                new Set(student.classNames.map((c) => c.trim()).filter(Boolean))
            ).sort(compareClassNames);
            const classDisplay = uniqueClasses.length > 0 ? uniqueClasses.join(", ") : "-";
            const primaryClass = uniqueClasses[0] ?? "";

            return {
                ...student,
                classDisplay,
                primaryClass,
            };
        })
        .sort((a, b) => {
            const classCmp = compareClassNames(a.primaryClass, b.primaryClass);
            if (classCmp !== 0) return classCmp;
            return a.name.localeCompare(b.name, "id", { sensitivity: "base" });
        });

    const rows: StudentScoreMatrixRow[] = sortedStudents.map((student, idx) => {
        const perTemplate = studentScoresMap.get(student.id);
        const scores = columns.map((col) => {
            const entry = perTemplate?.get(col.templateId);
            if (!entry) return null;
            return scoreMode === "points" ? entry.earnedPoints : entry.percentage;
        });

        return {
            no: idx + 1,
            studentId: student.id,
            studentName: student.name,
            className: student.classDisplay,
            scores,
        };
    });

    return { columns, rows };
}

/**
 * Generate an XLSX workbook buffer from the pivoted template score matrix.
 * Missing scores are written as `null` so Excel cells remain empty.
 */
export function buildTemplateScoreWorkbook(
    matrix: TemplateScoreMatrix,
    options?: {
        scoreMode?: ScoreMode;
        exportedAt?: Date;
    }
): Buffer {
    const scoreMode = options?.scoreMode ?? "percentage";
    const exportedAt = options?.exportedAt ?? new Date();

    const workbook = XLSX.utils.book_new();

    // Sheet 1: Rekap Nilai (No | Nama | Kelas | Mapel 1 | Mapel 2 | ...)
    const headerRow = ["No", "Nama", "Kelas", ...matrix.columns.map((c) => c.header)];
    const aoa: (string | number | null)[][] = [
        headerRow,
        ...matrix.rows.map((row) => [row.no, row.studentName, row.className, ...row.scores]),
    ];

    const wsRekap = XLSX.utils.aoa_to_sheet(aoa);

    const maxNameLen = matrix.rows.reduce((max, r) => Math.max(max, r.studentName.length), 4);
    const maxClassLen = matrix.rows.reduce((max, r) => Math.max(max, r.className.length), 5);

    wsRekap["!cols"] = [
        { wch: 6 },
        { wch: Math.min(Math.max(maxNameLen + 4, 24), 45) },
        { wch: Math.min(Math.max(maxClassLen + 4, 12), 25) },
        ...matrix.columns.map((col) => ({
            wch: Math.min(Math.max(col.header.length + 4, 14), 35),
        })),
    ];

    XLSX.utils.book_append_sheet(workbook, wsRekap, "Rekap Nilai");

    // Sheet 2: Info Export
    const infoAoa: (string | number)[][] = [
        ["Informasi Export", "Nilai"],
        ["Jenis Nilai", scoreMode === "points" ? "Poin Diperoleh" : "Nilai (%)"],
        ["Total Siswa", matrix.rows.length],
        ["Total Template", matrix.columns.length],
        ["Tanggal Export", exportedAt.toLocaleString("id-ID", { dateStyle: "full", timeStyle: "short" })],
        [],
        ["No", "Nama Kolom", "Nama Template", "Mata Pelajaran", "Jumlah Sesi"],
        ...matrix.columns.map((col, idx) => [
            idx + 1,
            col.header,
            col.templateName,
            col.subjectName,
            col.sessionCount,
        ]),
    ];

    const wsInfo = XLSX.utils.aoa_to_sheet(infoAoa);
    wsInfo["!cols"] = [
        { wch: 20 },
        { wch: 28 },
        { wch: 32 },
        { wch: 24 },
        { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(workbook, wsInfo, "Info Export");

    return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
