"use client";

import * as React from "react";

import { PersonChip } from "@/components/release-wizard/release-art";
import { CoverThumb } from "@/components/ui/cover-thumb";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CabinetRelease } from "@/lib/cabinet-types";

type PersonLike = React.ComponentProps<typeof PersonChip>["person"];

/** Who made the release and what is on it: photos from the platforms, the release cover beside each track. */
export function ReleasePeopleAndTracks({ release }: { release: CabinetRelease }) {
  const people = (release.submissionData as { persons?: PersonLike[] } | null | undefined)?.persons ?? [];
  return (
    <div className="mt-4 grid grid-cols-1 items-start gap-4 xl:grid-cols-[1.4fr_1fr]">
      <Card>
        <CardHeader>
          <CardTitle>Трек-лист</CardTitle>
        </CardHeader>
        <CardContent>
          {release.tracks.length > 0 ? (
            <ol>
              {release.tracks.map((track, index) => (
                <li key={index} className="flex items-center gap-3 border-b border-white/[0.07] py-3 first:pt-0 last:border-b-0 last:pb-0">
                  <span className="w-5 shrink-0 text-center text-[13px] tabular-nums text-white/50">{index + 1}</span>
                  <CoverThumb src={release.coverUrl} className="size-11 rounded-lg" />
                  <span className="min-w-0 truncate text-[14px] font-medium text-white">{track.title}</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[14px] text-white/60">Треков пока нет.</p>
          )}
        </CardContent>
      </Card>
      {people.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Персоны и роли</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {people.map((person, index) => (
              <PersonChip key={`${person.name}-${person.role}-${index}`} person={person} others={people} />
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
