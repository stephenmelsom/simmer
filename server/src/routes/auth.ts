import { Hono } from "hono";
import { getCookie } from "hono/cookie";
import { env } from "../env.js";
import { completeLogin, startLogin } from "../auth/oidc.js";
import { createSession, destroySession, sessionCookie, sign, unsign } from "../auth/session.js";

const OIDC_TXN_COOKIE = "simmer_oidc_txn";

export const authRoutes = new Hono();

authRoutes.get("/login", async (c) => {
  if (env.authMode === "disabled") return c.redirect("/");

  let started: Awaited<ReturnType<typeof startLogin>>;
  try {
    // Discovery talks to Pocket ID over the network. It fails for boring
    // reasons (IdP down, container DNS wedged) and must not surface as a
    // bare 500 on the page every signed-out visitor lands on.
    started = await startLogin();
  } catch (err) {
    console.error("[simmer] OIDC discovery failed:", err);
    return c.html(
      authPage({
        title: "Simmer — sign-in unavailable",
        eyebrow: "SIGN-IN UNAVAILABLE",
        message: "Couldn't reach the identity provider. This is usually temporary.",
        action: "TRY AGAIN",
      }),
      502,
    );
  }

  const { url, codeVerifier, state } = started;
  // base64url the JSON: raw quotes/commas are illegal in cookie values and
  // browsers silently drop the cookie, killing the flow at the callback.
  const txn = sign(Buffer.from(JSON.stringify({ v: codeVerifier, s: state })).toString("base64url"));
  const secure = env.baseUrl.startsWith("https://") ? "; Secure" : "";
  c.header(
    "Set-Cookie",
    `${OIDC_TXN_COOKIE}=${txn}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=600${secure}`,
  );
  return c.redirect(url);
});

authRoutes.get("/callback", async (c) => {
  if (env.authMode === "disabled") return c.redirect("/");
  const raw = unsign(getCookie(c, OIDC_TXN_COOKIE));
  if (!raw) {
    return c.html(
      authPage({
        title: "Simmer — sign-in expired",
        eyebrow: "SIGN-IN EXPIRED",
        message: "That login attempt timed out. Start again.",
        action: "TRY AGAIN",
      }),
      400,
    );
  }
  let txn: { v: string; s: string };
  try {
    txn = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
  } catch {
    return c.html(
      authPage({
        title: "Simmer — sign-in failed",
        eyebrow: "SIGN-IN FAILED",
        message: "That login attempt was malformed. Start again.",
        action: "TRY AGAIN",
      }),
      400,
    );
  }

  // Rebuild the callback URL on our canonical base (behind Caddy the request
  // arrives over plain HTTP; the registered redirect URI is the public one).
  const here = new URL(c.req.url);
  const callbackUrl = `${env.baseUrl}/auth/callback${here.search}`;

  try {
    const identity = await completeLogin(callbackUrl, txn.v, txn.s);
    const sessionId = createSession(identity);
    c.header("Set-Cookie", `${OIDC_TXN_COOKIE}=; Path=/auth; HttpOnly; Max-Age=0`, { append: true });
    c.header("Set-Cookie", sessionCookie.set(sessionId), { append: true });
    return c.redirect("/");
  } catch (err) {
    console.error("[simmer] OIDC callback failed:", err);
    return c.html(
      authPage({
        title: "Simmer — sign-in failed",
        eyebrow: "SIGN-IN FAILED",
        message: "Sign-in didn't complete. Check the server log, then try again.",
        action: "TRY AGAIN",
      }),
      502,
    );
  }
});

authRoutes.get("/logout", (c) => {
  const id = unsign(getCookie(c, sessionCookie.name));
  if (id) destroySession(id);
  c.header("Set-Cookie", sessionCookie.clear());
  return c.redirect(env.authMode === "disabled" ? "/" : "/auth/logged-out");
});

interface AuthPage {
  title: string;
  /** Small caps label above the message, e.g. "SESSION CLOSED". */
  eyebrow: string;
  message: string;
  /** Button label; always returns to /auth/login. */
  action: string;
}

/**
 * Standalone page for the /auth routes. These render before (or instead of)
 * the SPA, so they carry their own styles rather than loading the bundle.
 */
function authPage({ title, eyebrow, message, action }: AuthPage): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="dark">
  <title>${title}</title>
  <style>
    body {
      margin: 0; min-height: 100vh; display: grid; place-items: center;
      background: #0B0E11; color: #C9D3DA;
      font-family: system-ui, -apple-system, sans-serif;
    }
    .panel {
      background: #151A1F; box-shadow: 0 0 0 1px #242C33; border-radius: 6px;
      padding: 34px 38px; margin: 16px; max-width: 340px; text-align: center;
    }
    .brand {
      font-family: ui-monospace, monospace; font-weight: 600; font-size: 15px;
      letter-spacing: .32em; color: #E8B23A; margin: 0 0 4px;
      text-shadow: 0 0 8px rgba(232,178,58,.32);
    }
    .eyebrow {
      font-size: 10px; letter-spacing: .24em; color: #7D8A94; margin: 0 0 18px;
    }
    p.msg { margin: 0 0 22px; font-size: 14px; }
    a.button {
      display: inline-block; padding: 11px 24px; border-radius: 4px;
      box-shadow: 0 0 0 1px #E8B23A; color: #E8B23A; text-decoration: none;
      font-family: ui-monospace, monospace; font-size: 12px; letter-spacing: .18em;
    }
    a.button:hover, a.button:focus-visible {
      background: rgba(232,178,58,.1); text-shadow: 0 0 8px rgba(232,178,58,.32);
    }
  </style>
</head>
<body>
  <div class="panel">
    <p class="brand">SIMMER</p>
    <p class="eyebrow">${eyebrow}</p>
    <p class="msg">${message}</p>
    <a class="button" href="/auth/login">${action}</a>
  </div>
</body>
</html>`;
}

authRoutes.get("/logged-out", (c) =>
  c.html(
    authPage({
      title: "Simmer — signed out",
      eyebrow: "SESSION CLOSED",
      message: "You're signed out.",
      action: "SIGN BACK IN",
    }),
  ),
);
