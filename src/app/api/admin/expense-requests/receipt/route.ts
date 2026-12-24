import { randomUUID } from "node:crypto";
import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";

import { canManageUsers } from "@/lib/admin-users-service";
import { authOptions } from "@/lib/auth";
import { RECEIPT_MAX_BYTES, RECEIPT_TYPES, receiptBytesMatchType } from "@/lib/expense-receipt-file";
import { expenseReceiptPrefix } from "@/lib/expense-requests";
import { uploadObjectToStorage } from "@/lib/s3";

export const runtime = "nodejs";

/** The admin uploads the bank receipt before marking a request paid: form { file, userId }. */
export async function POST(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageUsers(session.user.role)) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const userId = String(form?.get("userId") ?? "");
  if (!/^[0-9a-f-]{36}$/iu.test(userId)) return NextResponse.json({ error: "Не указан артист." }, { status: 400 });
  if (!(file instanceof File)) return NextResponse.json({ error: "Выберите чек." }, { status: 400 });
  const extension = RECEIPT_TYPES[file.type];
  if (!extension || file.size <= 0 || file.size > RECEIPT_MAX_BYTES) return NextResponse.json({ error: "Чек — PDF, JPG или PNG до 10 МБ." }, { status: 415 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (!receiptBytesMatchType(bytes, file.type)) return NextResponse.json({ error: "Файл не похож на PDF или картинку." }, { status: 415 });
  const key = `${expenseReceiptPrefix(userId)}${randomUUID()}.${extension}`;
  try {
    await uploadObjectToStorage({ key, body: bytes, contentType: file.type });
  } catch {
    return NextResponse.json({ error: "Не удалось сохранить чек." }, { status: 503 });
  }
  return NextResponse.json({ key, name: file.name.slice(0, 160) || `Чек.${extension}`, type: file.type }, { status: 201 });
}
