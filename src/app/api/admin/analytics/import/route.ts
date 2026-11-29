import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import {
  createAnalyticsImportJob,
  importAnalyticsCsvDirect,
  isAnalyticsDataStorageUnavailableError,
  isAnalyticsImportJobStorageUnavailableError,
  processAnalyticsImportJob,
  storeAnalyticsCsvFile
} from "@/lib/admin-analytics-service";
import { normalizeAnalyticsPeriodDays } from "@/lib/analytics-period";
import { isSpreadsheetFileName, spreadsheetToAnalyticsCsv } from "@/lib/analytics-spreadsheet";
import { prisma } from "@/lib/prisma";

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (session.user.role !== "ADMIN") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let sourceFileName = "";
  let csvText = "";
  let periodDays = 30;

  const contentType = request.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const fileName = formData.get("fileName");
      const periodField = formData.get("period_days") ?? formData.get("periodDays");
      periodDays = normalizeAnalyticsPeriodDays(
        typeof periodField === "string" ? periodField : undefined
      );

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "Expected file field in multipart request." },
          { status: 400 }
        );
      }

      sourceFileName = String(fileName || file.name || "").trim();
      // Звонко отдаёт выгрузку в .xlsx: переводим первый лист в CSV и дальше работаем как раньше.
      csvText = isSpreadsheetFileName(file.name)
        ? spreadsheetToAnalyticsCsv(await file.arrayBuffer())
        : await file.text();
      if (isSpreadsheetFileName(sourceFileName)) sourceFileName = sourceFileName.replace(/\.(xlsx|xls|xlsm|ods)$/iu, ".csv");
    } else {
      const payload = (await request.json().catch(() => null)) as
        | {
            sourceFileName?: string;
            fileName?: string;
            csvText?: string;
            period_days?: number;
            periodDays?: number;
          }
        | null;

      sourceFileName = String(payload?.sourceFileName ?? payload?.fileName ?? "").trim();
      csvText = String(payload?.csvText ?? "");
      periodDays = normalizeAnalyticsPeriodDays(payload?.period_days ?? payload?.periodDays);
    }
  } catch {
    return NextResponse.json({ error: "Invalid request payload" }, { status: 400 });
  }

  if (!sourceFileName) {
    return NextResponse.json({ error: "sourceFileName is required" }, { status: 400 });
  }
  if (!csvText.trim()) {
    return NextResponse.json({ error: "CSV payload is empty" }, { status: 400 });
  }

  try {
    const storedFilePath = await storeAnalyticsCsvFile({
      source_file_name: sourceFileName,
      csvText,
      period_days: periodDays
    });
    const sizeBytes = Buffer.byteLength(csvText, "utf8");
    try {
      const job = await createAnalyticsImportJob({
        prisma,
        adminId: session.user.id,
        source_file_name: sourceFileName,
        stored_file_path: storedFilePath
      });

      // Любой файл обрабатываем в фоне: ответ приходит сразу, а админка показывает
      // ход обработки по progress_percent задачи. Так большие отчёты не упираются в таймаут прокси.
      void processAnalyticsImportJob({ prisma, jobId: job.id }).catch((error) => {
        console.error("[analytics-import] async processing failed", error);
      });

      return NextResponse.json(
        {
          ok: true,
          mode: "background",
          job_id: job.id,
          period_days: periodDays,
          report_date: job.report_date.toISOString().slice(0, 10),
          size_bytes: sizeBytes,
          message:
            "Import job created and scheduled. Poll import status in /api/admin/analytics/imports."
        },
        { status: 202 }
      );
    } catch (jobError) {
      if (!isAnalyticsImportJobStorageUnavailableError(jobError)) {
        throw jobError;
      }

      try {
        const result = await importAnalyticsCsvDirect({
          prisma,
          source_file_name: sourceFileName,
          csvText,
          period_days: periodDays
        });

        return NextResponse.json(
          {
            ok: true,
            mode: "direct_fallback",
            period_days: periodDays,
            report_date: result.report_date,
            result,
            message:
              "Импорт выполнен без журнала импортов: таблица analytics_import_jobs пока недоступна."
          },
          { status: 200 }
        );
      } catch (directError) {
        if (isAnalyticsDataStorageUnavailableError(directError)) {
          return NextResponse.json(
            {
              error:
                "Импорт аналитики недоступен в текущей schema icecream: отсутствуют таблицы analytics_report_snapshots / analytics_daily_summaries / unmatched_analytics_imports / analytics_platform_summaries."
            },
            { status: 501 }
          );
        }
        throw directError;
      }
    }
  } catch (error) {
    if (isAnalyticsDataStorageUnavailableError(error)) {
      return NextResponse.json(
        {
          error:
            "Импорт аналитики недоступен в текущей schema icecream: отсутствуют таблицы analytics_report_snapshots / analytics_daily_summaries / unmatched_analytics_imports / analytics_platform_summaries."
        },
        { status: 501 }
      );
    }

    const message = error instanceof Error ? error.message : "Failed to create analytics import";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
