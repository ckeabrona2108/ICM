import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";

import { resolveAudioContentType } from "@/lib/audio-content-type";
import { readAudioDurationSec } from "@/lib/audio-file-duration";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canManageReleasesSession } from "@/lib/admin-release-service";
import {
  resolveAdminAudioSubmissionTrackIndex,
  uploadAdminReleaseAudio,
  validateAdminReleaseAudioFile
} from "@/lib/admin-release-audio-upload";

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized || null;
}

function cloneJson(value: unknown): Record<string, unknown> {
  const record = asRecord(value);
  return record ? (structuredClone(record) as Record<string, unknown>) : {};
}

export async function POST(
  request: Request,
  context: { params: { id: string; trackId: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await canManageReleasesSession({ prisma, userId: session.user.id, role: session.user.role }))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const releaseId = context.params.id?.trim();
  const trackId = context.params.trackId?.trim();
  if (!releaseId || !trackId) {
    return NextResponse.json({ error: "Release id and track id are required" }, { status: 400 });
  }

  const release = await prisma.release.findUnique({
    where: { id: releaseId },
    select: {
      id: true,
      title: true,
      roles: true,
      track: {
        select: {
          id: true,
          index: true,
          title: true,
          track: true,
          roles: true
        },
        orderBy: { index: "asc" }
      }
    }
  });
  if (!release) {
    return NextResponse.json({ error: "Release not found" }, { status: 404 });
  }

  const trackRow = release.track.find((item) => item.id === trackId);
  if (!trackRow) {
    return NextResponse.json({ error: "Track not found" }, { status: 404 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart form data" }, { status: 400 });
  }

  const fileValue = formData.get("file");
  if (!(fileValue instanceof File)) {
    return NextResponse.json({ error: "File is required" }, { status: 400 });
  }

  try {
    validateAdminReleaseAudioFile(fileValue);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid file" },
      { status: 400 }
    );
  }

  try {
    const uploaded = await uploadAdminReleaseAudio({
      trackId,
      file: fileValue
    });

    const extension = uploaded.key.split("/").pop()?.split(".").pop()?.trim().toLowerCase() ?? "wav";
    const audioFile = {
      storageKey: uploaded.key,
      url: uploaded.fileUrl,
      fileName: fileValue.name,
      contentType: resolveAudioContentType(fileValue.name, fileValue.type),
      sizeBytes: fileValue.size
    };
    // An edit cannot be sent without the length, and the artist has nothing to measure it from.
    const durationSec = await readAudioDurationSec(fileValue).catch(() => null);
    // Older tracks keep only the list of people there.
    const nextTrackRoles = Array.isArray(trackRow.roles) ? cloneJson({ trackPersons: trackRow.roles }) : cloneJson(trackRow.roles);
    nextTrackRoles.audioFile = audioFile;
    nextTrackRoles.fileName = fileValue.name;
    nextTrackRoles.hasAudio = true;
    nextTrackRoles.durationSec = durationSec;

    const found = await prisma.$transaction(async (tx) => {
      // The upload takes a while: the release is read again so nothing saved meanwhile is lost.
      await tx.$queryRaw`SELECT id FROM "icecream"."release" WHERE id::text = ${releaseId} FOR UPDATE`;
      const current = await tx.release.findUnique({ where: { id: releaseId }, select: { roles: true } });
      const nextRoles = cloneJson(current?.roles);
      const submission = asRecord(nextRoles.submissionData);
      // A release bound from the catalogue has no saved form: a form made of files alone would hide its title and dates.
      if (submission && (Array.isArray(submission.persons) || typeof submission.title === "string")) {
        const nextTracks = Array.isArray(submission.tracks) ? [...submission.tracks] : [];
        const submissionTrackIndex = resolveAdminAudioSubmissionTrackIndex({
          trackId,
          databaseTracks: release.track,
          submissionTracks: nextTracks
        });
        if (submissionTrackIndex < 0) return false;
        const currentTrack = asRecord(nextTracks[submissionTrackIndex]) ?? {};
        nextTracks[submissionTrackIndex] = {
          ...currentTrack,
          id: asString(currentTrack.id) ?? trackId,
          title: asString(currentTrack.title) ?? trackRow.title ?? "",
          fileName: asString(currentTrack.fileName) ?? fileValue.name,
          hasAudio: true,
          durationSec: durationSec ?? currentTrack.durationSec ?? null,
          audioFile
        };
        nextRoles.submissionData = { ...submission, tracks: nextTracks };
        await tx.release.update({ where: { id: releaseId }, data: { roles: nextRoles as Prisma.InputJsonValue } });
      }
      await tx.track.update({ where: { id: trackId }, data: { track: extension, roles: nextTrackRoles as Prisma.InputJsonValue } });
      return true;
    });
    if (!found) return NextResponse.json({ error: "Track not found in submission data" }, { status: 404 });

    return NextResponse.json(
      {
        ok: true,
        releaseId,
        trackId,
        storageKey: uploaded.key,
        fileUrl: uploaded.fileUrl,
        bucket: uploaded.bucket
      },
      { status: 200 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Upload failed";
    const status =
      message.includes("missing") && message.includes("S3") ? 500 :
      message === "Release not found" ? 404 :
      message === "Track not found" ? 404 :
      message === "Файл не выбран." ? 400 :
      message.includes("Разрешены") || message.includes("Неверный формат") ? 400 :
      500;
    return NextResponse.json({ error: message }, { status });
  }
}
