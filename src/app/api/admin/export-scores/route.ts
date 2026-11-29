import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { db } from "@/lib/db";
import {
    examTemplates,
    examSessions,
    subjects,
    submissions,
    answers,
    users,
    classes,
    classStudents,
} from "@/lib/schema";
import { eq, inArray, sql } from "drizzle-orm";
import { requireAuth } from "@/lib/auth-guard";
import { apiHandler, ApiError } from "@/lib/api-handler";
import {
    buildTemplateScoreMatrix,
    buildTemplateScoreWorkbook,
    compareClassNames,
    type StudentExportMeta,
} from "@/lib/template-score-export";

const exportRequestSchema = z.object({
    templateIds: z.array(z.string().min(1)).min(1, "Pilih minimal satu template ujian"),
    classIds: z.array(z.string().min(1)).optional(),
    includeStudentsWithoutSubmission: z.boolean().optional().default(false),
    scoreMode: z.enum(["percentage", "points"]).optional().default("percentage"),
    columnLabels: z.record(z.string(), z.string()).optional(),
    mode: z.enum(["preview", "download"]).optional().default("download"),
});

// GET /api/admin/export-scores - Fetch all templates & classes for export wizard (Admin only)
export const GET = () =>
    apiHandler(async () => {
        await requireAuth(["admin"]);

        const [rawTemplates, rawSessions, submissionCounts, rawClasses] = await Promise.all([
            db
                .select({
                    id: examTemplates.id,
                    name: examTemplates.name,
                    description: examTemplates.description,
                    subjectId: examTemplates.subjectId,
                    subjectName: subjects.name,
                    subjectCode: subjects.code,
                    totalScore: examTemplates.totalScore,
                    createdAt: examTemplates.createdAt,
                })
                .from(examTemplates)
                .innerJoin(subjects, eq(examTemplates.subjectId, subjects.id)),
            db
                .select({
                    id: examSessions.id,
                    templateId: examSessions.templateId,
                })
                .from(examSessions),
            db
                .select({
                    sessionId: submissions.sessionId,
                    count: sql<number>`count(*)`,
                })
                .from(submissions)
                .groupBy(submissions.sessionId),
            db
                .select({
                    id: classes.id,
                    name: classes.name,
                    grade: classes.grade,
                    academicYear: classes.academicYear,
                })
                .from(classes),
        ]);

        const subCountBySession = new Map<string, number>();
        for (const row of submissionCounts) {
            if (row.sessionId) {
                subCountBySession.set(row.sessionId, Number(row.count || 0));
            }
        }

        const sessionStatsByTemplate = new Map<string, { sessionCount: number; submissionCount: number }>();
        for (const s of rawSessions) {
            const current = sessionStatsByTemplate.get(s.templateId) ?? {
                sessionCount: 0,
                submissionCount: 0,
            };
            current.sessionCount += 1;
            current.submissionCount += subCountBySession.get(s.id) ?? 0;
            sessionStatsByTemplate.set(s.templateId, current);
        }

        const templates = rawTemplates
            .map((t: (typeof rawTemplates)[0]) => {
                const stats = sessionStatsByTemplate.get(t.id) ?? {
                    sessionCount: 0,
                    submissionCount: 0,
                };
                return {
                    ...t,
                    sessionCount: stats.sessionCount,
                    submissionCount: stats.submissionCount,
                };
            })
            .sort((a: { subjectName: string; name: string }, b: { subjectName: string; name: string }) => {
                const subjCmp = a.subjectName.localeCompare(b.subjectName, "id", { sensitivity: "base" });
                if (subjCmp !== 0) return subjCmp;
                return a.name.localeCompare(b.name, "id", { sensitivity: "base" });
            });

        const sortedClasses = [...rawClasses].sort((a, b) => compareClassNames(a.name, b.name));

        return {
            templates,
            classes: sortedClasses,
        };
    });

// POST /api/admin/export-scores - Preview or download cross-template score matrix Excel (Admin only)
export async function POST(request: Request) {
    try {
        await requireAuth(["admin"]);

        const body = await request.json();
        const parsed = exportRequestSchema.parse(body);

        // Preserve exact selection order while deduplicating IDs
        const uniqueTemplateIds = Array.from(new Set(parsed.templateIds));

        const rawTemplates = await db
            .select({
                id: examTemplates.id,
                name: examTemplates.name,
                subjectName: subjects.name,
                subjectCode: subjects.code,
                totalScore: examTemplates.totalScore,
            })
            .from(examTemplates)
            .innerJoin(subjects, eq(examTemplates.subjectId, subjects.id))
            .where(inArray(examTemplates.id, uniqueTemplateIds));

        const templateById = new Map<string, (typeof rawTemplates)[0]>(
            rawTemplates.map((t: (typeof rawTemplates)[0]) => [t.id, t])
        );
        const orderedTemplates = uniqueTemplateIds
            .map((id) => templateById.get(id))
            .filter((t): t is (typeof rawTemplates)[0] => Boolean(t));

        if (orderedTemplates.length === 0) {
            throw new ApiError("Template ujian tidak ditemukan", 404);
        }

        const orderedTemplateIds = orderedTemplates.map((t) => t.id);

        // Fetch all sessions belonging to the selected templates
        const sessions = await db
            .select({
                id: examSessions.id,
                templateId: examSessions.templateId,
                sessionName: examSessions.sessionName,
            })
            .from(examSessions)
            .where(inArray(examSessions.templateId, orderedTemplateIds));

        const sessionIds = sessions.map((s: (typeof sessions)[0]) => s.id);

        // Fetch submissions for those sessions
        const rawSubmissions =
            sessionIds.length > 0
                ? await db
                      .select({
                          id: submissions.id,
                          sessionId: submissions.sessionId,
                          userId: submissions.userId,
                          status: submissions.status,
                          score: submissions.score,
                          earnedPoints: submissions.earnedPoints,
                          totalPoints: submissions.totalPoints,
                          endTime: submissions.endTime,
                      })
                      .from(submissions)
                      .where(inArray(submissions.sessionId, sessionIds))
                : [];

        // Fetch student roster & class mappings
        const classIds = parsed.classIds?.filter(Boolean) ?? [];
        const studentMap = new Map<string, StudentExportMeta>();

        if (classIds.length > 0) {
            const enrolledRows = await db
                .select({
                    studentId: users.id,
                    studentName: users.name,
                    role: users.role,
                    className: classes.name,
                })
                .from(classStudents)
                .innerJoin(users, eq(classStudents.studentId, users.id))
                .innerJoin(classes, eq(classStudents.classId, classes.id))
                .where(inArray(classStudents.classId, classIds));

            for (const row of enrolledRows) {
                if (row.role !== "student") continue;
                const existing = studentMap.get(row.studentId);
                if (existing) {
                    existing.classNames.push(row.className);
                } else {
                    studentMap.set(row.studentId, {
                        id: row.studentId,
                        name: row.studentName,
                        classNames: [row.className],
                    });
                }
            }
        } else {
            const uniqueSubUserIds = Array.from(
                new Set<string>(rawSubmissions.map((s: (typeof rawSubmissions)[0]) => s.userId))
            );

            if (parsed.includeStudentsWithoutSubmission) {
                const allStudentRows = await db
                    .select({
                        studentId: users.id,
                        studentName: users.name,
                        className: classes.name,
                    })
                    .from(users)
                    .leftJoin(classStudents, eq(users.id, classStudents.studentId))
                    .leftJoin(classes, eq(classStudents.classId, classes.id))
                    .where(eq(users.role, "student"));

                for (const row of allStudentRows) {
                    const existing = studentMap.get(row.studentId);
                    if (existing) {
                        if (row.className) existing.classNames.push(row.className);
                    } else {
                        studentMap.set(row.studentId, {
                            id: row.studentId,
                            name: row.studentName,
                            classNames: row.className ? [row.className] : [],
                        });
                    }
                }
            } else if (uniqueSubUserIds.length > 0) {
                const participantRows = await db
                    .select({
                        studentId: users.id,
                        studentName: users.name,
                        className: classes.name,
                    })
                    .from(users)
                    .leftJoin(classStudents, eq(users.id, classStudents.studentId))
                    .leftJoin(classes, eq(classStudents.classId, classes.id))
                    .where(inArray(users.id, uniqueSubUserIds));

                for (const row of participantRows) {
                    const existing = studentMap.get(row.studentId);
                    if (existing) {
                        if (row.className) existing.classNames.push(row.className);
                    } else {
                        studentMap.set(row.studentId, {
                            id: row.studentId,
                            name: row.studentName,
                            classNames: row.className ? [row.className] : [],
                        });
                    }
                }
            }
        }

        // Only query answers for submissions belonging to included students
        const relevantSubmissions = rawSubmissions.filter((sub: (typeof rawSubmissions)[0]) =>
            studentMap.has(sub.userId)
        );
        const relevantSubmissionIds = relevantSubmissions.map((s: (typeof relevantSubmissions)[0]) => s.id);

        const rawAnswers =
            relevantSubmissionIds.length > 0
                ? await db
                      .select({
                          id: answers.id,
                          submissionId: answers.submissionId,
                          bankQuestionId: answers.bankQuestionId,
                          questionId: answers.questionId,
                          score: answers.score,
                          partialPoints: answers.partialPoints,
                          maxPoints: answers.maxPoints,
                      })
                      .from(answers)
                      .where(inArray(answers.submissionId, relevantSubmissionIds))
                : [];

        const matrix = buildTemplateScoreMatrix({
            templates: orderedTemplates,
            sessions,
            submissions: relevantSubmissions,
            answers: rawAnswers,
            students: Array.from(studentMap.values()),
            scoreMode: parsed.scoreMode,
            includeStudentsWithoutSubmission: parsed.includeStudentsWithoutSubmission,
            customLabels: parsed.columnLabels,
        });

        if (parsed.mode === "preview") {
            return NextResponse.json({
                data: {
                    columns: matrix.columns,
                    rows: matrix.rows.slice(0, 100),
                    totalRows: matrix.rows.length,
                    sessionCount: sessions.length,
                },
            });
        }

        const buffer = buildTemplateScoreWorkbook(matrix, {
            scoreMode: parsed.scoreMode,
        });

        const dateStr = new Date().toISOString().split("T")[0];
        const filename = `Rekap_Nilai_Template_${dateStr}.xlsx`;

        return new NextResponse(new Uint8Array(buffer), {
            headers: {
                "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "Content-Disposition": `attachment; filename="${filename}"`,
            },
        });
    } catch (error: unknown) {
        if (error instanceof ZodError) {
            return NextResponse.json(
                { error: "Input tidak valid", details: error.issues },
                { status: 400 }
            );
        }

        const status = (error as { status?: number })?.status || 500;
        const message = (error as { message?: string })?.message || "Gagal mengekspor nilai";

        if (status >= 500) {
            console.error("Error exporting template scores:", error);
        }

        return NextResponse.json({ error: message }, { status });
    }
}
