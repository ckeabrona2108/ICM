import Link from "next/link";

import { Button } from "@/components/ui/button";

export default function PartnerShowcaseNotFound() {
  return (
    <main className="mx-auto flex min-h-[65vh] max-w-lg flex-col items-center justify-center px-5 py-12 text-center">
      <h1 className="text-3xl font-semibold">Страница недоступна</h1>
      <p className="mt-3 text-muted-foreground">Проверьте адрес или уточните ссылку у партнёра.</p>
      <Button asChild size="lg" variant="outline" className="mt-6">
        <Link href="/">На главную</Link>
      </Button>
    </main>
  );
}
