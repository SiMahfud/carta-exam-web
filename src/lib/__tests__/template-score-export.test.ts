import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import {
    buildTemplateScoreMatrix,
    buildTemplateScoreWorkbook,
    compareClassNames,
    resolveTemplateColumns,
} from "../template-score-export";

describe("template-score-export", () => {
    it("sorts classes naturally and places unassigned classes last", () => {
        const classes = ["X-10", "-", "X-2", "XI IPA 1", "X-1", ""];
        const sorted = [...classes].sort(compareClassNames);
        expect(sorted).toEqual(["X-1", "X-2", "X-10", "XI IPA 1", "-", ""]);
    });

    it("disambiguates duplicate subject headers and preserves custom labels", () => {
        const columns = resolveTemplateColumns(
            [
                { id: "t1", name: "UTS Teori", subjectName: "Matematika" },
                { id: "t2", name: "UTS Praktik", subjectName: "Matematika" },
                { id: "t3", name: "UTS Bahasa", subjectName: "Bahasa Indonesia" },
            ],
            [
                { id: "s1", templateId: "t1", sessionName: "Sesi 1" },
                { id: "s2", templateId: "t1", sessionName: "Sesi 2" },
            ],
            { t3: "B. Indo" }
        );

        expect(columns.map((c) => c.header)).toEqual([
            "Matematika (UTS Teori)",
            "Matematika (UTS Praktik)",
            "B. Indo",
        ]);
        expect(columns[0].sessionCount).toBe(2);
    });

    it("pivots student scores by template, keeps missing scores null, and sorts by class then name", () => {
        const matrix = buildTemplateScoreMatrix({
            templates: [
                { id: "t1", name: "UTS Mat", subjectName: "Matematika", totalScore: 100 },
                { id: "t2", name: "UTS Bio", subjectName: "Biologi", totalScore: 100 },
            ],
            sessions: [
                { id: "s1", templateId: "t1", sessionName: "Mat Sesi A" },
                { id: "s2", templateId: "t1", sessionName: "Mat Sesi Susulan" },
                { id: "s3", templateId: "t2", sessionName: "Bio Sesi A" },
            ],
            students: [
                { id: "u1", name: "Zaki", classNames: ["X-2"] },
                { id: "u2", name: "Budi", classNames: ["X-10"] },
                { id: "u3", name: "Andi", classNames: ["X-2"] },
                { id: "u4", name: "Sari", classNames: ["X-2"] },
            ],
            submissions: [
                // Andi took Mat (in_progress 40 vs completed 80 -> picks 80), did not take Bio -> null
                {
                    id: "sub1",
                    sessionId: "s1",
                    userId: "u3",
                    status: "in_progress",
                    score: 40,
                    earnedPoints: 40,
                    totalPoints: 100,
                    endTime: "2026-10-01T08:00:00Z",
                },
                {
                    id: "sub2",
                    sessionId: "s2",
                    userId: "u3",
                    status: "completed",
                    score: 80,
                    earnedPoints: 80,
                    totalPoints: 100,
                    endTime: "2026-10-02T08:00:00Z",
                },
                // Zaki took both Mat (70, then retake 90) and Bio (85)
                {
                    id: "sub3",
                    sessionId: "s1",
                    userId: "u1",
                    status: "completed",
                    score: 70,
                    earnedPoints: 70,
                    totalPoints: 100,
                    endTime: "2026-10-01T08:00:00Z",
                },
                {
                    id: "sub4",
                    sessionId: "s2",
                    userId: "u1",
                    status: "completed",
                    score: 90,
                    earnedPoints: 90,
                    totalPoints: 100,
                    endTime: "2026-10-02T08:00:00Z",
                },
                {
                    id: "sub5",
                    sessionId: "s3",
                    userId: "u1",
                    status: "completed",
                    score: 85,
                    earnedPoints: 85,
                    totalPoints: 100,
                    endTime: "2026-10-03T08:00:00Z",
                },
                // Budi in X-10 took Bio only
                {
                    id: "sub6",
                    sessionId: "s3",
                    userId: "u2",
                    status: "completed",
                    score: 75,
                    earnedPoints: 75,
                    totalPoints: 100,
                    endTime: "2026-10-03T08:00:00Z",
                },
            ],
            answers: [
                // Verify answer-based calculation overrides stale submission.score
                {
                    id: "a1",
                    submissionId: "sub2",
                    bankQuestionId: "q1",
                    questionId: null,
                    score: 80,
                    partialPoints: 80,
                    maxPoints: 100,
                },
            ],
            includeStudentsWithoutSubmission: false,
        });

        // Sari (u4) has no submissions -> excluded when includeStudentsWithoutSubmission is false
        // Order: X-2 Andi, X-2 Zaki, X-10 Budi
        expect(matrix.rows).toEqual([
            { no: 1, studentId: "u3", studentName: "Andi", className: "X-2", scores: [80, null] },
            { no: 2, studentId: "u1", studentName: "Zaki", className: "X-2", scores: [90, 85] },
            { no: 3, studentId: "u2", studentName: "Budi", className: "X-10", scores: [null, 75] },
        ]);

        // Generate XLSX and read back to verify exact headers, no Rata-rata column, and truly blank cells
        const buffer = buildTemplateScoreWorkbook(matrix);
        const wb = XLSX.read(buffer, { type: "buffer" });
        expect(wb.SheetNames).toEqual(["Rekap Nilai", "Info Export"]);

        const sheet = wb.Sheets["Rekap Nilai"];
        const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(sheet, {
            header: 1,
            defval: null,
        });

        expect(rows[0]).toEqual(["No", "Nama", "Kelas", "Matematika", "Biologi"]);
        expect(rows[1]).toEqual([1, "Andi", "X-2", 80, null]);
        expect(rows[2]).toEqual([2, "Zaki", "X-2", 90, 85]);
        expect(rows[3]).toEqual([3, "Budi", "X-10", null, 75]);
    });

    it("includes students without submissions when includeStudentsWithoutSubmission is true", () => {
        const matrix = buildTemplateScoreMatrix({
            templates: [{ id: "t1", name: "UTS Mat", subjectName: "Matematika", totalScore: 100 }],
            sessions: [{ id: "s1", templateId: "t1", sessionName: "Mat Sesi A" }],
            students: [
                { id: "u1", name: "Sari", classNames: ["X-2"] },
            ],
            submissions: [],
            answers: [],
            includeStudentsWithoutSubmission: true,
        });

        expect(matrix.rows).toEqual([
            { no: 1, studentId: "u1", studentName: "Sari", className: "X-2", scores: [null] },
        ]);
    });
});
