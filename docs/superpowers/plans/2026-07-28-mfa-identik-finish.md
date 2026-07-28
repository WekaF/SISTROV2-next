# MFA Identik — Finish Stranded Backend Fix + Password-Change Redirect Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the MFA Identik feature: recover the backend `/Token` Identik-password fix that was stranded on the wrong branch (done, see Verified Findings), then close the one remaining gap — Identik's mandatory-password-change signal (`RedirectUrl`) is produced by the backend in two places but never read by the frontend, leaving affected users stuck on a dead-end error screen.

**Architecture:** Two repos, two dedicated worktrees (both already created and building/typechecking clean — see Verified Findings):
- Backend: `C:\Users\weka\Indigo\sistropigroup\.worktrees\mfa-identik-finish` (branch `mfa-identik-finish`, based on `origin/prod-v2`)
- Frontend: `C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish` (branch `worktree-mfa-identik-finish`, based on `origin/main`)

The fix reuses the existing sentinel-string convention already in the codebase for `MFA_REQUIRED` (a magic string smuggled through OAuth's flat `error_description` field, then pattern-matched client-side) — extended with a new sentinel `PASSWORD_CHANGE_REQUIRED::<url>` for the 203/mandatory-password-change case, plus a straight `RedirectUrl` passthrough on the OTP-verify JSON path (which isn't constrained to OAuth's flat error format).

**Tech Stack:** ASP.NET Web API / OWIN OAuth (C#), EF6, Next.js 16 App Router, NextAuth v4.

---

## Verified Findings (Pre-Plan)

**Q: Is the previously-planned MFA backend fix (the `/Token` Identik-password fix from `docs/superpowers/plans/2026-07-22-mfa-identik-password-bypass-fix.md`) actually deployed?**
> No — confirmed via `git merge-base --is-ancestor` and branch tip dates. All 8 commits implementing MFA parity + the critical `/Token` fix (`1f8bdb4` … `776018a`) landed only on `feature/manager-hierarchy-mapping`, a 280+-commit branch entangled with unrelated hierarchy-mapping work, never merged anywhere. The dedicated branch `feature/mfa-parity-sistronext` is stale, stopping at `7a0857e` — missing the actual `/Token` fix (`776018a`) entirely, meaning Identik users still can't log in on that branch. Neither `main` (tip from 2023-07-18, abandoned) nor `prod` (tip 2026-01-13, frozen — predates `Helper/MfaService.cs` existing at all) has any of this. `prod-v2` (tip `d3097e2`, 2026-07-14) is the branch closest to current production by commit recency — **confirmed with the user** as the correct base before building on it.

**Q: Does cherry-picking the 8 commits onto `prod-v2` apply cleanly?**
> Almost. 7 of 8 apply with zero conflicts (already done — see below). One additional fix was required: `ApplicationOAuthProvider.cs` references `MfaService` (`SISTROAWESOME.Helper` namespace) but was missing `using SISTROAWESOME.Helper;` — present by coincidence on `feature/manager-hierarchy-mapping` (from unrelated work touching that file), absent on `prod-v2`. This has been added as a follow-up commit. The full chain now builds with **0 errors** on branch `mfa-identik-finish` in the backend worktree above. (Two local-environment-only artifacts also had to be restored into the worktree — `SISTROAWESOME/bin/DataTablesParser.dll` and the `SISTROAWESOME/SqlServerTypes/{x64,x86}/*.dll` folder, both gitignored vendored binaries that a fresh worktree checkout doesn't get automatically. Already done; not required again unless this worktree is recreated from scratch.)

**Q: What's the actual "belum kelar" gap, once the backend fix is recovered?**
> The mandatory-password-change flow (Identik's `203` response) has been signaled by the backend since the very first day of this feature, in two places, but the Next.js frontend has never read either signal:
> 1. **At initial login**, before OTP (`/Token`) — `ApplicationOAuthProvider.cs`'s `isIdentikUser` branch gets `mfaResult.RedirectUrl` from `MfaService.LoginAsync`'s 203 case (`Helper/MfaService.cs:161-166`) but silently drops it, surfacing only `mfaResult.Message` via `context.SetError("invalid_grant", ...)` (`ApplicationOAuthProvider.cs:83`).
> 2. **After OTP verification** (`verifyotp`) — `MfaController.VerifyOtp` already returns `RedirectUrl` in its JSON body when Identik demands a password change (`MfaController.cs:234-243`, added in commit `7a0857e`), but `src/app/api/auth/mfa-verify/route.ts` only ever reads `data.success`/`data.message`, never `data.RedirectUrl`.
>
> In both cases, an Identik user forced to change their password today sees a dead-end error message with no way to actually change it. Confirmed via commit timestamps this was never implemented (not deliberately deferred): the backend signal (`7a0857e`, 14:30:56) predates the frontend route's creation (`bfa1d0a`, 14:34:13) by under 4 minutes, and none of the 3 prior MFA plan docs' "known limitations" sections mention it.

**Q: How should the frontend distinguish "must change password" from a normal login failure, given `/Token` only returns a flat `error`/`error_description` string pair?**
> Reuse the sentinel-string convention already in this codebase for `MFA_REQUIRED` (`ApplicationOAuthProvider.cs` → `auth.ts` → `SignInForm.tsx`, all three already pattern-match on that exact string). New sentinel: `PASSWORD_CHANGE_REQUIRED::<url>` (fixed prefix + Identik's redirect URL). `auth.ts`'s `/Token`-failure handling already forwards `error_description` verbatim as `Error.message` — no new parsing needed there, only an audit-log exclusion (Task 2). `SignInForm.tsx` recognizes the prefix and extracts the URL with `.slice()`, not `.split("::")`, so a URL that happens to contain `::` can't break the parse.

**Q: Is `MfaResponse.RedirectUrl` serialized as `RedirectUrl` or `redirectUrl` in the JSON `verifyotp` response?**
> `RedirectUrl` (PascalCase) — confirmed: `MfaModels.cs`'s `MfaResponse` class has explicit `[JsonProperty("success")]`/`[JsonProperty("message")]` attributes on other fields but none on `RedirectUrl`, and no global camelCase contract resolver is configured anywhere in `App_Start` — so Newtonsoft's default resolver preserves the C# member name as-is for that one field.

---

## File Map

| File | Location | Action | Purpose |
|------|----------|--------|---------|
| `SISTROAWESOME/Provider/ApplicationOAuthProvider.cs` | backend worktree | Modify | Signal `PASSWORD_CHANGE_REQUIRED::<url>` distinctly instead of dropping `RedirectUrl` |
| `src/lib/auth.ts` | frontend worktree | Modify | Don't audit-log the new sentinel as a failed login |
| `src/components/auth/SignInForm.tsx` | frontend worktree | Modify | Catch the sentinel, render a "wajib ganti password" screen with a working link |
| `src/app/api/auth/mfa-verify/route.ts` | frontend worktree | Modify | Forward `RedirectUrl` from the `verifyotp` response instead of swallowing it |
| `src/components/auth/MfaOtpStep.tsx` | frontend worktree | Modify | Render the same "wajib ganti password" screen when `redirectUrl` comes back from verify |

---

## Task 1: Backend — Signal Password-Change-Required Distinctly at `/Token`

**Files:**
- Modify: `C:\Users\weka\Indigo\sistropigroup\.worktrees\mfa-identik-finish\SISTROAWESOME\Provider\ApplicationOAuthProvider.cs`

**Context:** `GrantResourceOwnerCredentials`'s `isIdentikUser` branch currently has:
```csharp
                var mfaResult = await _mfaService.LoginAsync(context.UserName, context.Password);
                if (!mfaResult.Success)
                {
                    context.SetError("invalid_grant", mfaResult.Message ?? "username atau password salah.");
                    return;
                }
```
`mfaResult.RedirectUrl` (populated by `MfaService.LoginAsync` when Identik returns 203 — see `Helper/MfaService.cs:161-166`) is never inspected. We add a branch for it, mirroring how `MfaController.VerifyOtp` already special-cases the same 203 signal.

- [ ] **Step 1: Add the `RedirectUrl` branch**

Replace:
```csharp
                var mfaResult = await _mfaService.LoginAsync(context.UserName, context.Password);
                if (!mfaResult.Success)
                {
                    context.SetError("invalid_grant", mfaResult.Message ?? "username atau password salah.");
                    return;
                }
```
with:
```csharp
                var mfaResult = await _mfaService.LoginAsync(context.UserName, context.Password);
                if (!mfaResult.Success)
                {
                    if (!string.IsNullOrEmpty(mfaResult.RedirectUrl))
                    {
                        // Identik demands a mandatory password change — signal it distinctly so
                        // the client can send the user to change their password instead of
                        // showing a generic login-failed message (matches AccountController.
                        // LoginAjax's handling of the same 203 response from Identik).
                        context.SetError("password_change_required", "PASSWORD_CHANGE_REQUIRED::" + mfaResult.RedirectUrl);
                        return;
                    }
                    context.SetError("invalid_grant", mfaResult.Message ?? "username atau password salah.");
                    return;
                }
```

Everything else in the method (the `IsMfaRequired` branch right after, ticket issuance, etc.) stays unchanged.

- [ ] **Step 2: Build**

```bash
cd "C:/Users/weka/Indigo/sistropigroup/.worktrees/mfa-identik-finish" && MSYS_NO_PATHCONV=1 "/c/Program Files/Microsoft Visual Studio/2022/Community/MSBuild/Current/Bin/MSBuild.exe" "SISTROAWESOME/SISTROAWESOME.csproj" -p:Configuration=Debug -t:Build -nologo
```
Expected: `0 Error(s)`.

- [ ] **Step 3: Restart IIS Express against this worktree and manually verify**

```bash
taskkill //F //IM iisexpress.exe
"C:\Program Files\IIS Express\iisexpress.exe" /path:"C:\Users\weka\Indigo\sistropigroup\.worktrees\mfa-identik-finish\SISTROAWESOME" /port:8090 &
```
Then, with an Identik test account currently flagged for mandatory password change on Identik's side:
```bash
curl -s -X POST http://localhost:8090/Token -H "Content-Type: application/x-www-form-urlencoded" -d "grant_type=password&username=<that-username>&password=<their-real-password>&companycode=<their-company-code>"
```
Expected: `{"error":"password_change_required","error_description":"PASSWORD_CHANGE_REQUIRED::<some-url>"}`. If no such test account is available right now, skip live verification here and rely on Task 6's end-to-end pass plus the code-path trace in Verified Findings — do not block this step on Identik test-account availability.

- [ ] **Step 4: Commit**

```bash
cd C:\Users\weka\Indigo\sistropigroup\.worktrees\mfa-identik-finish
git add SISTROAWESOME/Provider/ApplicationOAuthProvider.cs
git commit -m "feat(auth): signal mandatory password-change redirect distinctly at /Token"
```

- [ ] **Step 5: Report ke user**

Lapor: file yang diedit/dibuat (path lengkap) + method/fungsi yang kena + ringkas perubahan (1-3 kalimat).

---

## Task 2: Frontend — `auth.ts` — Don't Audit-Log the New Sentinel as a Failure

**Files:**
- Modify: `C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish\src\lib\auth.ts`

**Context:** `auth.ts` already forwards `/Token`'s `error_description` verbatim as `Error.message` — once Task 1 ships, `PASSWORD_CHANGE_REQUIRED::<url>` reaches `SignInForm.tsx` with **no code change needed** for the throw itself. The only gap: both places that guard `LOGIN_FAILED` audit-logging check for the exact string `"MFA_REQUIRED"` and would wrongly log this new sentinel as a failed login too (it's a flow branch, not a failure — same treatment `MFA_REQUIRED` already gets).

- [ ] **Step 1: Exclude the sentinel in the `/Token`-failure branch**

Current (`auth.ts:124-136`):
```typescript
          if (!res.ok) {
            const text = await res.text().catch(() => res.statusText);
            let errMsg = "Login gagal";
            try { errMsg = JSON.parse(text)?.error_description || text || errMsg; } catch {}
            if (errMsg !== "MFA_REQUIRED") {
              await logEvent({
                eventType: "LOGIN_FAILED",
                username:  credentials.username,
                metadata:  { reason: errMsg },
              });
            }
            throw new Error(errMsg);
          }
```
Change the condition to:
```typescript
          if (!res.ok) {
            const text = await res.text().catch(() => res.statusText);
            let errMsg = "Login gagal";
            try { errMsg = JSON.parse(text)?.error_description || text || errMsg; } catch {}
            if (errMsg !== "MFA_REQUIRED" && !errMsg.startsWith("PASSWORD_CHANGE_REQUIRED::")) {
              await logEvent({
                eventType: "LOGIN_FAILED",
                username:  credentials.username,
                metadata:  { reason: errMsg },
              });
            }
            throw new Error(errMsg);
          }
```

- [ ] **Step 2: Exclude the sentinel in the outer catch block**

Current (`auth.ts:138-152`):
```typescript
        } catch (err: any) {
          if (
            err.message &&
            err.message !== "MFA_REQUIRED" &&
            !err.message.startsWith("Login gagal") &&
            !(err.message.includes("error_description"))
          ) {
            await logEvent({
              eventType: "LOGIN_FAILED",
              username:  credentials.username,
              metadata:  { reason: err.message },
            });
          }
          throw new Error(err?.message || "Tidak dapat terhubung ke server");
        }
```
Change to:
```typescript
        } catch (err: any) {
          if (
            err.message &&
            err.message !== "MFA_REQUIRED" &&
            !err.message.startsWith("PASSWORD_CHANGE_REQUIRED::") &&
            !err.message.startsWith("Login gagal") &&
            !(err.message.includes("error_description"))
          ) {
            await logEvent({
              eventType: "LOGIN_FAILED",
              username:  credentials.username,
              metadata:  { reason: err.message },
            });
          }
          throw new Error(err?.message || "Tidak dapat terhubung ke server");
        }
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
cd C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish
npx tsc --noEmit
```
Expected: no errors referencing `auth.ts`.

- [ ] **Step 4: Commit**

```bash
git add src/lib/auth.ts
git commit -m "fix(auth): don't audit-log the password-change-required sentinel as LOGIN_FAILED"
```

- [ ] **Step 5: Report ke user**

Lapor: file yang diedit/dibuat (path lengkap) + method/fungsi yang kena + ringkas perubahan (1-3 kalimat).

---

## Task 3: Frontend — `SignInForm.tsx` — Render Password-Change Screen

**Files:**
- Modify: `C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish\src\components\auth\SignInForm.tsx`

**Context:** `doSignIn`'s `if (result?.error)` branch (`SignInForm.tsx:93-110`) currently handles `MFA_REQUIRED` and falls through to a generic error message for everything else. We add a branch before the generic fallback, plus a new `passwordChangeUrl` state and an early-return render block (same pattern already used for `phase === "mfa"` at `SignInForm.tsx:132-143`).

- [ ] **Step 1: Add the `passwordChangeUrl` state**

In the component, alongside the other `useState` calls (after `const [companycode, setCompanycode] = useState("");`), add:
```typescript
  const [passwordChangeUrl, setPasswordChangeUrl] = useState("");
```

- [ ] **Step 2: Catch the sentinel in `doSignIn`**

Current (`SignInForm.tsx:93-110`):
```typescript
    if (result?.error) {
      if (result.error === "MFA_REQUIRED") {
        if (mfaToken) {
          setError("Kode OTP tidak valid atau kedaluwarsa, silakan coba lagi.");
        }
        setPhase("mfa");
        setIsLoading(false);
        return;
      }
      const lowerError = result.error.toLowerCase();
      const isSystemError =
        lowerError.includes("network") ||
        lowerError.includes("timeout") ||
        lowerError.includes("fetch failed") ||
        lowerError.includes("econnrefused") ||
        lowerError.includes("kesalahan sistem");
      setError(isSystemError ? "Terjadi kesalahan sistem, silakan coba lagi." : (result.error || "Akun tidak terdaftar"));
      setIsLoading(false);
    } else if (result?.ok) {
```
Change to:
```typescript
    if (result?.error) {
      if (result.error === "MFA_REQUIRED") {
        if (mfaToken) {
          setError("Kode OTP tidak valid atau kedaluwarsa, silakan coba lagi.");
        }
        setPhase("mfa");
        setIsLoading(false);
        return;
      }
      if (result.error.startsWith("PASSWORD_CHANGE_REQUIRED::")) {
        setPasswordChangeUrl(result.error.slice("PASSWORD_CHANGE_REQUIRED::".length));
        setIsLoading(false);
        return;
      }
      const lowerError = result.error.toLowerCase();
      const isSystemError =
        lowerError.includes("network") ||
        lowerError.includes("timeout") ||
        lowerError.includes("fetch failed") ||
        lowerError.includes("econnrefused") ||
        lowerError.includes("kesalahan sistem");
      setError(isSystemError ? "Terjadi kesalahan sistem, silakan coba lagi." : (result.error || "Akun tidak terdaftar"));
      setIsLoading(false);
    } else if (result?.ok) {
```

- [ ] **Step 3: Render the password-change screen**

Current (`SignInForm.tsx:132-144`):
```tsx
  if (phase === "mfa") {
    return (
      <MfaOtpStep
        username={username.trim().toLowerCase()}
        companycode={companycode}
        onVerified={handleMfaVerified}
        onBack={() => { setError(""); setPhase("login"); }}
        externalError={error}
        retrying={isLoading}
      />
    );
  }

  return (
```
Change to:
```tsx
  if (phase === "mfa") {
    return (
      <MfaOtpStep
        username={username.trim().toLowerCase()}
        companycode={companycode}
        onVerified={handleMfaVerified}
        onBack={() => { setError(""); setPhase("login"); }}
        externalError={error}
        retrying={isLoading}
      />
    );
  }

  if (passwordChangeUrl) {
    return (
      <div className="flex flex-col flex-1 w-full max-w-md mx-auto text-gray-900 dark:text-white">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">Wajib Ganti Password</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Akun Identik Anda mewajibkan penggantian password sebelum dapat login.
          </p>
        </div>
        <a
          href={passwordChangeUrl}
          className="w-full py-3 text-center bg-gradient-to-r from-brand-600 to-brand-500 hover:from-brand-700 hover:to-brand-600 text-white font-semibold text-sm rounded-xl"
        >
          Ganti Password Sekarang
        </a>
        <button
          type="button"
          onClick={() => setPasswordChangeUrl("")}
          className="w-full mt-6 text-sm text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
        >
          Kembali ke halaman login
        </button>
      </div>
    );
  }

  return (
```

- [ ] **Step 4: Verify TypeScript compiles**

```bash
cd C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish
npx tsc --noEmit
```
Expected: no errors referencing `SignInForm.tsx`.

- [ ] **Step 5: Commit**

```bash
git add src/components/auth/SignInForm.tsx
git commit -m "feat(login): show password-change screen when /Token signals PASSWORD_CHANGE_REQUIRED"
```

- [ ] **Step 6: Report ke user**

Lapor: file yang diedit/dibuat (path lengkap) + method/fungsi yang kena + ringkas perubahan (1-3 kalimat).

---

## Task 4: Frontend — `mfa-verify/route.ts` — Forward `RedirectUrl`

**Files:**
- Modify: `C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish\src\app\api\auth\mfa-verify\route.ts`

**Context:** `MfaController.VerifyOtp` already returns `{Success: false, Message: "...", RedirectUrl: "..."}` (PascalCase — see Verified Findings) when Identik demands a password change after OTP verification. This route currently only reads the lowercase `success`/`message` fields (set via `[JsonProperty]` — see Verified Findings) and never looks at `RedirectUrl`.

- [ ] **Step 1: Read and forward `RedirectUrl`**

Current (`route.ts:60-67`):
```typescript
    const data = await res.json();

    if (!data.success) {
      return NextResponse.json({ success: false, message: data.message ?? "Kode OTP tidak valid." });
    }

    const mfaToken = signMfaToken(username, companycode ?? "");
    return NextResponse.json({ success: true, mfaToken });
```
Change to:
```typescript
    const data = await res.json();

    if (data.RedirectUrl) {
      return NextResponse.json({ success: false, redirectUrl: data.RedirectUrl });
    }

    if (!data.success) {
      return NextResponse.json({ success: false, message: data.message ?? "Kode OTP tidak valid." });
    }

    const mfaToken = signMfaToken(username, companycode ?? "");
    return NextResponse.json({ success: true, mfaToken });
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish
npx tsc --noEmit
```
Expected: no errors referencing `mfa-verify/route.ts`.

- [ ] **Step 3: Commit**

```bash
git add src/app/api/auth/mfa-verify/route.ts
git commit -m "fix(auth): forward RedirectUrl from verifyotp instead of swallowing it"
```

- [ ] **Step 4: Report ke user**

Lapor: file yang diedit/dibuat (path lengkap) + method/fungsi yang kena + ringkas perubahan (1-3 kalimat).

---

## Task 5: Frontend — `MfaOtpStep.tsx` — Render Password-Change Screen on Verify

**Files:**
- Modify: `C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish\src\components\auth\MfaOtpStep.tsx`

**Context:** `verifyOtp()` currently branches only on `data.success`. Once Task 4 ships, a mandatory-password-change response comes back as `{success: false, redirectUrl: "..."}` — add a state + branch, and a render block identical in spirit to Task 3's (same copy, same visual language, this file already owns its own JSX rather than delegating to `SignInForm`).

- [ ] **Step 1: Add `passwordChangeUrl` state**

In the component, alongside the other `useState` calls, add:
```typescript
  const [passwordChangeUrl, setPasswordChangeUrl] = useState("");
```

- [ ] **Step 2: Branch on `redirectUrl` in `verifyOtp`**

Current (`MfaOtpStep.tsx:48-69`):
```typescript
  async function verifyOtp() {
    if (!otpCode.trim()) return;
    setVerifying(true);
    setError("");
    try {
      const res = await fetch("/api/auth/mfa-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, companycode, code: otpCode.trim() }),
      });
      const data = await res.json();
      if (!data.success) {
        setError(data.message || "Kode OTP tidak valid.");
      } else {
        onVerified(data.mfaToken);
      }
    } catch {
      setError("Tidak dapat memverifikasi OTP.");
    } finally {
      setVerifying(false);
    }
  }
```
Change to:
```typescript
  async function verifyOtp() {
    if (!otpCode.trim()) return;
    setVerifying(true);
    setError("");
    try {
      const res = await fetch("/api/auth/mfa-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, companycode, code: otpCode.trim() }),
      });
      const data = await res.json();
      if (data.redirectUrl) {
        setPasswordChangeUrl(data.redirectUrl);
      } else if (!data.success) {
        setError(data.message || "Kode OTP tidak valid.");
      } else {
        onVerified(data.mfaToken);
      }
    } catch {
      setError("Tidak dapat memverifikasi OTP.");
    } finally {
      setVerifying(false);
    }
  }
```

- [ ] **Step 3: Render the password-change screen**

Current (`MfaOtpStep.tsx:71-72`):
```tsx
  return (
    <div className="flex flex-col flex-1 w-full max-w-md mx-auto text-gray-900 dark:text-white">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">Verifikasi Dua Langkah</h1>
```
Change to:
```tsx
  if (passwordChangeUrl) {
    return (
      <div className="flex flex-col flex-1 w-full max-w-md mx-auto text-gray-900 dark:text-white">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">Wajib Ganti Password</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Akun Identik Anda mewajibkan penggantian password sebelum dapat login.
          </p>
        </div>
        <a
          href={passwordChangeUrl}
          className="w-full py-3 text-center bg-gradient-to-r from-brand-600 to-brand-500 hover:from-brand-700 hover:to-brand-600 text-white font-semibold text-sm rounded-xl"
        >
          Ganti Password Sekarang
        </a>
        <button
          type="button"
          onClick={onBack}
          className="w-full mt-6 text-sm text-gray-500 hover:text-gray-700 dark:hover:text-gray-300"
        >
          Kembali ke halaman login
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 w-full max-w-md mx-auto text-gray-900 dark:text-white">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-800 dark:text-white mb-2">Verifikasi Dua Langkah</h1>
```
(Only the return for the main OTP UI gains a new sibling early-return above it — the rest of the existing JSX, from that `<h1>` line to the file's closing tags, is untouched.)

- [ ] **Step 4: Verify TypeScript compiles**

```bash
cd C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish
npx tsc --noEmit
```
Expected: no errors referencing `MfaOtpStep.tsx`.

- [ ] **Step 5: Commit**

```bash
git add src/components/auth/MfaOtpStep.tsx
git commit -m "feat(auth): show password-change screen when OTP verify signals a redirect"
```

- [ ] **Step 6: Report ke user**

Lapor: file yang diedit/dibuat (path lengkap) + method/fungsi yang kena + ringkas perubahan (1-3 kalimat).

---

## Task 6: Close Final-Review Findings (Auto-Relogin Sentinel + Silent Scheme-Check Failures)

**Files:**
- Modify: `C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish\src\components\auth\SignInForm.tsx`
- Modify: `C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish\src\components\auth\MfaOtpStep.tsx`

**Context:** Added after the final cross-task review (run after Tasks 1-5 were all individually done and approved) found two gaps that no single task's File Map covered:

1. **`handleAutoRelogin` (`SignInForm.tsx:42-61`) never checks for the `PASSWORD_CHANGE_REQUIRED::` sentinel.** This function hits `/api/auth/relogin` (a *different* route from the one this plan touches — `src/app/api/auth/relogin/route.ts`, not modified by this plan and calling `/Token` directly with stored credentials, for the "Sesi Berakhir" auto-relogin dialog). That route already forwards `error_description` verbatim as `json.error` — correct on its part, matching how `auth.ts` itself behaves — but `handleAutoRelogin`'s failure branch just does `setError(json.error || "Gagal login otomatis, silakan login manual.")` with no sentinel check. Result: a user whose session expired, and who Identik has since flagged for mandatory password change, clicks "Ya, Login Lagi" and sees the literal text `PASSWORD_CHANGE_REQUIRED::https://...` in the red error box instead of the proper screen. (This mirrors the plan's whole reason for existing — Identik's password-change signal reaching a UI that doesn't know how to display it — just via a caller Tasks 1-5 didn't enumerate.)

2. **Both `SignInForm.tsx` and `MfaOtpStep.tsx` fail completely silently when a `redirectUrl` fails the `https?://` scheme check** (added in Task 3/5 after the earlier review round). Today: `setPasswordChangeUrl(regexTest ? url : "")` with no `else` — if the regex fails, nothing renders and no error shows. Requires an anomalous (non-http/https) URL from Identik/backend to trigger, but recreates the exact "silent dead end" this whole feature exists to eliminate.

- [ ] **Step 1: Fix `handleAutoRelogin` to recognize the sentinel**

Current (`SignInForm.tsx:42-61`):
```typescript
  const handleAutoRelogin = async () => {
    setReloginLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/relogin", { method: "POST" });
      const json = await res.json();
      if (json.success && json.aspnetToken) {
        // Update the NextAuth session client-side with the new token
        await update({ aspnetToken: json.aspnetToken });
        // Redirect back
        router.push(callbackUrl);
      } else {
        setError(json.error || "Gagal login otomatis, silakan login manual.");
      }
    } catch (err) {
      setError("Terjadi kesalahan sistem, silakan login manual.");
    } finally {
      setReloginLoading(false);
    }
  };
```
Change to:
```typescript
  const handleAutoRelogin = async () => {
    setReloginLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/relogin", { method: "POST" });
      const json = await res.json();
      if (json.success && json.aspnetToken) {
        // Update the NextAuth session client-side with the new token
        await update({ aspnetToken: json.aspnetToken });
        // Redirect back
        router.push(callbackUrl);
      } else if (typeof json.error === "string" && json.error.startsWith("PASSWORD_CHANGE_REQUIRED::")) {
        const url = json.error.slice("PASSWORD_CHANGE_REQUIRED::".length);
        setPasswordChangeUrl(/^https?:\/\//i.test(url) ? url : "");
      } else {
        setError(json.error || "Gagal login otomatis, silakan login manual.");
      }
    } catch (err) {
      setError("Terjadi kesalahan sistem, silakan login manual.");
    } finally {
      setReloginLoading(false);
    }
  };
```
`passwordChangeUrl`/`setPasswordChangeUrl` already exist (Task 3) — this reuses the same state and the same render block, no new UI needed.

- [ ] **Step 2: Add a visible error on scheme-check failure, `SignInForm.tsx`**

Current (`SignInForm.tsx:103-109`, after Task 3+fix):
```tsx
      if (result.error.startsWith("PASSWORD_CHANGE_REQUIRED::")) {
        const url = result.error.slice("PASSWORD_CHANGE_REQUIRED::".length);
        setPasswordChangeUrl(/^https?:\/\//i.test(url) ? url : "");
        setPhase("login");
        setIsLoading(false);
        return;
      }
```
Change to:
```tsx
      if (result.error.startsWith("PASSWORD_CHANGE_REQUIRED::")) {
        const url = result.error.slice("PASSWORD_CHANGE_REQUIRED::".length);
        if (/^https?:\/\//i.test(url)) {
          setPasswordChangeUrl(url);
        } else {
          setError("Tautan ganti password tidak valid, hubungi admin.");
        }
        setPhase("login");
        setIsLoading(false);
        return;
      }
```

- [ ] **Step 3: Same fix in the new `handleAutoRelogin` branch from Step 1**

Update Step 1's new branch to match:
```typescript
      } else if (typeof json.error === "string" && json.error.startsWith("PASSWORD_CHANGE_REQUIRED::")) {
        const url = json.error.slice("PASSWORD_CHANGE_REQUIRED::".length);
        if (/^https?:\/\//i.test(url)) {
          setPasswordChangeUrl(url);
        } else {
          setError("Tautan ganti password tidak valid, hubungi admin.");
        }
      } else {
```

- [ ] **Step 4: Add a visible error on scheme-check failure, `MfaOtpStep.tsx`**

Current (`MfaOtpStep.tsx:60-66`, after Task 5):
```typescript
      const data = await res.json();
      if (data.redirectUrl) {
        setPasswordChangeUrl(/^https?:\/\//i.test(data.redirectUrl) ? data.redirectUrl : "");
      } else if (!data.success) {
        setError(data.message || "Kode OTP tidak valid.");
      } else {
        onVerified(data.mfaToken);
      }
```
Change to:
```typescript
      const data = await res.json();
      if (data.redirectUrl) {
        if (/^https?:\/\//i.test(data.redirectUrl)) {
          setPasswordChangeUrl(data.redirectUrl);
        } else {
          setError("Tautan ganti password tidak valid, hubungi admin.");
        }
      } else if (!data.success) {
        setError(data.message || "Kode OTP tidak valid.");
      } else {
        onVerified(data.mfaToken);
      }
```

- [ ] **Step 5: Verify TypeScript compiles**

```bash
cd C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish
npx tsc --noEmit
```
Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add src/components/auth/SignInForm.tsx src/components/auth/MfaOtpStep.tsx
git commit -m "fix(auth): handle password-change sentinel in auto-relogin, show error on invalid redirect URL"
```

- [ ] **Step 7: Report ke user**

Lapor: file yang diedit (path lengkap) + method/fungsi yang kena + ringkas perubahan (1-3 kalimat).

---

## Task 7: End-to-End Manual Verification

Requires both worktrees' backends/frontends running against each other:
```bash
# Backend (from the backend worktree, after Tasks 1's build):
taskkill //F //IM iisexpress.exe
"C:\Program Files\IIS Express\iisexpress.exe" /path:"C:\Users\weka\Indigo\sistropigroup\.worktrees\mfa-identik-finish\SISTROAWESOME" /port:8090 &
```
```bash
# Frontend (from the frontend worktree):
cd C:\Users\weka\Indigo\SISTROV2-next\.claude\worktrees\mfa-identik-finish
npm run dev:local
```
Needs one real non-Identik test account, and a real Identik test account — ideally one where "remember device" is currently off, so Scenario B actually exercises OTP. Scenarios C/D additionally need an Identik account Identik itself has flagged for mandatory password change; if none is available, skip C/D's live run and rely on the code trace in Verified Findings plus a manual walk of the browser DevTools network tab against a synthetic 203 response (e.g. temporarily stub `MfaService.LoginAsync`'s return in a debugger) — do not claim these scenarios verified without one or the other.

- [ ] **Scenario A: Non-Identik user**
  1. Log in with a normal local/transport account, real password.
  2. Should log straight in, no OTP step, no password-change screen. (Unaffected code path — regression check.)

- [ ] **Scenario B: Identik user, OTP required, correct code**
  1. Log in with an Identik account, device not remembered.
  2. Form switches to `MfaOtpStep`, pick a method, receive code, enter it.
  3. Should land on the dashboard. (This is the first live end-to-end pass of the recovered `/Token` fix from Task 1's Verified Findings — confirms the whole stranded-then-recovered backend chain actually works, not just that it builds.)

- [ ] **Scenario C: Identik user, mandatory password change at initial login (before OTP)**
  1. Log in with an Identik account Identik has flagged for mandatory password change.
  2. Should show the "Wajib Ganti Password" screen (Task 3) with a working "Ganti Password Sekarang" link — not a generic error, not a silent hang.

- [ ] **Scenario D: Identik user, mandatory password change surfaced only after OTP verify**
  1. Log in with an Identik account where the OTP step itself succeeds but Identik's verify response carries the password-change flag.
  2. Should show the same "Wajib Ganti Password" screen (Task 5) instead of silently completing sign-in.

- [ ] **Scenario E: Wrong OTP (regression check)**
  1. Same as Scenario B, but enter an incorrect code.
  2. Should still show "Kode OTP tidak valid." and allow retry — confirms Task 5's new `redirectUrl` branch didn't disturb the existing failure path.

- [ ] **Scenario F: OTP verified correctly, but the completing `/Token` retry independently discovers password-change-required**

Added after the final cross-task review found this is the *only* scenario that actually exercises `SignInForm.tsx`'s `setPhase("login")` reset (Task 3's fix for the Critical bug its own code review found) — Scenarios C and D don't touch this interaction at all, since C fires while `phase` is still `"login"` and D is handled entirely inside `MfaOtpStep`'s own local state, never reaching `SignInForm.doSignIn`.

**Why this is a distinct, real path (not a duplicate of C/D):** `handleMfaVerified` → `doSignIn(companycode, mfaToken)` re-runs the *entire* `/Token` → `GrantResourceOwnerCredentials` → `_mfaService.LoginAsync` chain a second time — confirmed `credentials.mfaToken` is never read anywhere in `auth.ts`'s `authorize()`, so this retry is request-identical to the first call and can independently hit Identik's login-check 203 path even though the *separate* OTP-verify call (Scenario D's path) reported success.

  1. Log in with an Identik account, device not remembered, complete OTP successfully — but the account is (or becomes, between the OTP-verify call and the retry) flagged by Identik for mandatory password change on its *login* check specifically (not its verify check).
  2. If no live Identik account naturally exhibits this split state, simulate it: temporarily stub `MfaService.LoginAsync` in a debugger so its **first** invocation (during the initial `MFA_REQUIRED` detection) returns `IsMfaRequired=true`, and its **second** invocation (the post-OTP retry) returns the 203/`RedirectUrl` case.
  3. Should show the "Wajib Ganti Password" screen (Task 3), not a frozen/idle-looking OTP screen with no error and no way forward.

- [ ] **Step: Report ke user**

Lapor: skenario mana yang lolos manual test, mana yang di-skip (dan kenapa — misalnya gak ada akun test yang lagi wajib ganti password), plus file/method yang kena di seluruh task di atas.

---

## Catatan Keamanan / Known Limitations (carried over from prior MFA plans, still true)

- `device_id` sent to Identik is still `username + "_SISTRO"` (constant, not per-browser/device) — out of scope, flagged previously.
- `sendotpmethod`/`verifyotp`'s "strip everything before the first underscore" username handling is unchanged — still a footgun only if a bare username ever contains an underscore (not the case for NIK-based Identik usernames today).
- The `IsIdentik` gate looks up `AspNetUsers` by `username1` alone, no company-code disambiguation — unchanged, still flagged for hardening if a person ever holds both an Identik-flagged row and a Transport row under the same bare username.
- This plan does not address why `feature/manager-hierarchy-mapping` and `feature/mfa-parity-sistronext` ended up stranded relative to `prod-v2` in the first place, or reconcile the four-way branch divergence (`main`/`prod`/`Prod-1`/`prod-v2`) — only the specific MFA commits were recovered. Worth a separate conversation with whoever owns branch hygiene here.
- **Deployment ordering (found by the final cross-task review, not present in the original plan text):** ship the frontend (Tasks 2-5) together with or before the backend (Task 1) — never the backend alone first. Reason: before this plan, a 203 at initial login fell through to `SignInForm.tsx`'s generic fallback showing `mfaResult.Message` (e.g. "Wajib Ganti Password.") — plain but human-readable. If Task 1 ships alone, that same 203 now produces `error_description: "PASSWORD_CHANGE_REQUIRED::<url>"`, and an old frontend that doesn't recognize the prefix shows that *raw sentinel string and the full embedded URL* verbatim in the on-screen error box — worse than before this plan, not just unchanged. The OTP-verify path (`MfaController.VerifyOtp`, already deployed prior to this plan) doesn't carry the same risk since it always supplies a separate human-readable `Message` alongside `RedirectUrl`.
- **Not fixed, out of scope — two pre-existing gaps in the auto-relogin flow (`SignInForm.tsx`'s `handleAutoRelogin`, the "Sesi Berakhir" dialog), found by Task 6's code review:** (1) if `/api/auth/relogin` returns `MFA_REQUIRED` (this call hits `/Token` directly with stored credentials, the same request shape that can trigger it on first login), the raw string `MFA_REQUIRED` is shown to the user with no route into an OTP step — this predates this entire plan (the sentinel itself is unchanged since the original 2026-07-21 MFA parity work) and isn't something Task 6 introduced or was scoped to fix. (2) the "Sesi Berakhir" `AlertDialog` overlay has no code path that closes it when `handleAutoRelogin` fails, so any error message set in that function (Task 6's new `PASSWORD_CHANGE_URL_INVALID` included) renders behind the still-open modal, effectively invisible until the user clicks "Batal". Both require redesigning the auto-relogin dialog to support a mid-modal OTP/error state — real work, not a small fix, and a different flow than the login-form password-change work this plan actually scoped. Flag for a separate plan if this becomes a real user complaint.
- **Post-Task-6 cleanup:** the `https?://` scheme check + `"Tautan ganti password tidak valid, hubungi admin."` message, inlined identically at 3 call sites across `SignInForm.tsx`/`MfaOtpStep.tsx` in Task 6, was extracted to `isHttpUrl()`/`PASSWORD_CHANGE_URL_INVALID` in `src/lib/utils.ts` immediately after Task 6's review (rule-of-three) — all 3 call sites updated, `tsc` clean, committed separately from Task 6 itself.

---

## Self-Review

**Spec coverage:** User asked to check on MFA Identik again ("belum kelar tuh implemennya") and get a dedicated worktree/branch. Covered: full git archaeology establishing the backend fix was stranded (not just "not merged" — actively on the wrong lineage relative to the real deployment branch), user-confirmed recovery onto `prod-v2` via cherry-pick (done, build-verified), and the one genuine unimplemented gap (password-change redirect, in both places it can occur) planned task-by-task with concrete code.

**Placeholder scan:** No TBD/TODO; every step has complete, runnable code matching the actual current file contents read this session (both repos, both worktrees).

**Type consistency:** The `PASSWORD_CHANGE_REQUIRED::` sentinel is produced once (Task 1, C#) and consumed once (Task 3, TSX) via `.slice()` on the exact same prefix string — verified character-for-character identical in both tasks. `data.RedirectUrl` (Task 4, reading the ASP.NET response) vs `redirectUrl` (Task 4's own re-emission to the browser, and Task 5's consumption of it) are deliberately different casings at the deliberate boundary — ASP.NET's PascalCase in, this route's own camelCase JSON contract out — not a typo.

**Addendum (post-implementation):** Tasks 1-5 were implemented and each individually passed spec-compliance + code-quality review (including two review-driven fixes not in the original plan text: `SignInForm.tsx`'s `setPhase("login")` reset and the `https?://` scheme validation in both password-change branches, the latter incorporated into Task 5 from the start once Task 3's review surfaced it). A final cross-task review then found two additional gaps invisible to any single task's File Map — `handleAutoRelogin` never checking the sentinel, and both password-change branches failing silently on a scheme-check rejection — plus a missing manual-test scenario (the `setPhase` fix had no scenario actually exercising it) and a deployment-ordering constraint. Task 6 (closing the two code gaps) and Task 7's new Scenario F were added in response; the deployment-ordering note was added to Known Limitations. This addendum exists so a reader of this plan after the fact can see it reflects what was actually built and reviewed, not just the original design.
