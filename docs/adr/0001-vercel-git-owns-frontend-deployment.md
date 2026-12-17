# ADR 0001: Vercel Git integration owns frontend deployment

- Status: Accepted
- Date: 2026-08-13

## Context

When this decision was made, Vercel's Git integration already deployed pushes to `main`. GitHub Actions also contained a second production deployment using `amondnet/vercel-action`, but the required token was not configured. The native deployment succeeded while the workflow reported failure, creating conflicting operational signals.

## Decision

Eligible pushes to production `main` trigger the only automated frontend deployment path: Vercel's Git integration.

GitHub Actions owns verification only: typecheck, quality checks, build, Phoenix tests and browser tests. It does not deploy to Vercel.

## Consequences

- The decision defines ownership, not the exact number or timing of deployments triggered by a push.
- A missing GitHub Actions Vercel token cannot mark an otherwise healthy release as failed.
- Vercel deployment status remains visible through its GitHub status and Vercel dashboard. Neither a green CI run nor a ready build proves that the public alias serves the intended SHA; follow the [release readback](../release.md#deployment-order-and-controls).
- If deployment ownership changes later, this ADR must be replaced rather than adding a second active path.
