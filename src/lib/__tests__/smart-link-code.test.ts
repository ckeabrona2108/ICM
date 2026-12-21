import assert from "node:assert/strict";
import { test } from "node:test";

import { generateSmartLinkCode, SMART_LINK_CODE_LENGTH } from "../smart-link-urls";

test("smart link codes are short and avoid look-alike characters", () => {
  const seen = new Set<string>();
  for (let index = 0; index < 500; index += 1) {
    const code = generateSmartLinkCode();
    assert.equal(code.length, SMART_LINK_CODE_LENGTH);
    assert.match(code, /^[2-9a-hjkmnp-z]+$/u);
    seen.add(code);
  }
  assert.equal(seen.size, 500);
});
