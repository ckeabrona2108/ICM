import assert from "node:assert/strict";
import test from "node:test";

import { getContractTextPages, renderContractTextPagesHtml } from "@/lib/contract-document";
import { CONTRACT_VERSION, getContractSigningClauseNumber } from "@/lib/contract-verification-shared";

test("current contract shows every page, page 10 included", async () => {
  const pages = await getContractTextPages(CONTRACT_VERSION);
  assert.deepEqual(
    pages.map((page) => page.number),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
  );

  const html = await renderContractTextPagesHtml(CONTRACT_VERSION);
  assert.match(html, /data-page="10"/u);
  assert.match(html, /10\. КОНФИДЕНЦИАЛЬНОСТЬ И ПЕРСОНАЛЬНЫЕ ДАННЫЕ/u);
  assert.match(html, /9\.6\. После прекращения лицензии/u);
});

test("current contract presents the payout order as clause 12.7, details as 12.8", async () => {
  const html = await renderContractTextPagesHtml(CONTRACT_VERSION);
  assert.doesNotMatch(html, /ПРИЛОЖЕНИЕ/u);
  assert.match(html, /<p class="contract-paragraph">12\.7\. Порядок подачи заявки на выплату\. Заявка на выплату формируется в ЛКПО/u);
  assert.match(html, /\n• ФИО \/ наименование получателя/u);
  assert.equal(getContractSigningClauseNumber(), "12.8");
  assert.equal(getContractSigningClauseNumber(CONTRACT_VERSION), "12.8");
});

test("2026-05 copies are rebuilt as signed: no page 10, appendix title kept, details 12.7", async () => {
  const pages = await getContractTextPages("2026-05");
  assert.ok(!pages.some((page) => page.number === 10));

  const html = await renderContractTextPagesHtml("2026-05");
  assert.doesNotMatch(html, /10\. КОНФИДЕНЦИАЛЬНОСТЬ/u);
  assert.match(html, /ПРИЛОЖЕНИЕ №/u);
  assert.equal(getContractSigningClauseNumber("2026-05"), "12.7");
});
