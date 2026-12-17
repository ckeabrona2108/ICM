import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { getImprintState, updateImprint } from "@/lib/imprint";
import { ImprintError, userImprintCommand } from "@/lib/imprint-policy";

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) return new NextResponse(null, { status: 401 });
  return NextResponse.json(await getImprintState(session.user.id), { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user.id) return new NextResponse(null, { status: 401 });
  const result = userImprintCommand.safeParse(await request.json().catch(() => null));
  if (!result.success) return NextResponse.json({ error: "Проверьте название и подтвердите права на него." }, { status: 400 });
  try {
    await updateImprint(session.user.id, result.data);
    return NextResponse.json(await getImprintState(session.user.id));
  } catch (error) {
    if (error instanceof ImprintError) return NextResponse.json({ error: error.message }, { status: 409 });
    throw error;
  }
}
