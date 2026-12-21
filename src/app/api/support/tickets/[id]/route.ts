import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { SupportTicketMutationResponse } from "@/lib/api/contracts";
import {
  getUserSupportTicket,
  hideUserSupportTicket,
  SupportAccessError,
  SupportNotFoundError
} from "@/lib/support-service";

export async function GET(
  _request: Request,
  context: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const ticket = await getUserSupportTicket(prisma, session.user.id, context.params.id);
    const response: SupportTicketMutationResponse = { ok: true, ticket };
    return NextResponse.json(response, { status: 200 });
  } catch (error) {
    if (error instanceof SupportNotFoundError) {
      return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
    }
    if (error instanceof SupportAccessError) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    throw error;
  }
}

/** The artist removes a ticket from their list; the admin panel keeps the whole dialog. */
export async function DELETE(
  _request: Request,
  context: { params: { id: string } }
) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const hidden = await hideUserSupportTicket(prisma, session.user.id, context.params.id);
  if (!hidden) {
    return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true }, { status: 200 });
}
