import assert from "node:assert/strict";
import test from "node:test";

import {
  isSharedSessionCookieEnabled,
  isTrustedCallbackUrl,
  planSessionCookieMove,
  resolveAuthRedirect
} from "../shared-session-cookie";

test("the shared cookie is on only for https on icecreammusic.net", () => {
  assert.equal(isSharedSessionCookieEnabled("https://www.icecreammusic.net"), true);
  assert.equal(isSharedSessionCookieEnabled("https://icecreammusic.net"), true);
  assert.equal(isSharedSessionCookieEnabled("http://localhost:3000"), false);
  assert.equal(isSharedSessionCookieEnabled("https://icecreammusic.net.evil.com"), false);
  assert.equal(isSharedSessionCookieEnabled(undefined), false);
});

test("an old host-only session moves to the shared name, chunks included", () => {
  assert.deepEqual(planSessionCookieMove([{ name: "__Secure-next-auth.session-token", value: "abc" }]), [
    { from: "__Secure-next-auth.session-token", to: "__Secure-icm.session-token", value: "abc" }
  ]);
  assert.deepEqual(
    planSessionCookieMove([
      { name: "__Secure-next-auth.session-token.0", value: "a" },
      { name: "__Secure-next-auth.session-token.1", value: "b" },
      { name: "__Host-next-auth.csrf-token", value: "x" }
    ]).map((move) => move.to),
    ["__Secure-icm.session-token.0", "__Secure-icm.session-token.1"]
  );
});

test("nothing moves when the shared session is already there or there is no session", () => {
  assert.deepEqual(
    planSessionCookieMove([
      { name: "__Secure-icm.session-token", value: "new" },
      { name: "__Secure-next-auth.session-token", value: "old" }
    ]),
    []
  );
  assert.deepEqual(planSessionCookieMove([{ name: "theme", value: "dark" }]), []);
});

test("sign-in may return to partner subdomains but not to other sites", () => {
  const base = "https://www.icecreammusic.net";
  assert.equal(resolveAuthRedirect("/dashboard", base), `${base}/dashboard`);
  assert.equal(resolveAuthRedirect("https://ckeabrona.icecreammusic.net/dashboard", base), "https://ckeabrona.icecreammusic.net/dashboard");
  assert.equal(resolveAuthRedirect("https://evil.com/x", base), base);
  assert.equal(resolveAuthRedirect("http://ckeabrona.icecreammusic.net/", base), base);
  assert.equal(resolveAuthRedirect("//evil.com", base), base);
});

test("the login page follows only local paths and our https pages", () => {
  assert.equal(isTrustedCallbackUrl("/dashboard"), true);
  assert.equal(isTrustedCallbackUrl("https://pupkin.icecreammusic.net/dashboard"), true);
  assert.equal(isTrustedCallbackUrl("//evil.com"), false);
  assert.equal(isTrustedCallbackUrl("https://evil.com"), false);
  assert.equal(isTrustedCallbackUrl("javascript:alert(1)"), false);
  assert.equal(isTrustedCallbackUrl(null), false);
});
